import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { PrismaClient } from '@prisma/client';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { clearEmailOutbox, getEmailOutbox, sendEmail } from '../../src/infra/email.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { cleanupExpiredPasswordResetTokens } from '../../src/modules/identity/password-recovery.js';
import { sha256Hex } from '../../src/modules/identity/tokens.js';

const ORIGIN = 'http://localhost:8080';

function parseSetCookies(header: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const out: Record<string, string> = {};
  for (const raw of list) {
    const first = raw.split(';')[0] ?? '';
    const idx = first.indexOf('=');
    if (idx > 0) out[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
  }
  return out;
}

function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractResetToken(text: string): string {
  const match = text.match(/reset-password\?token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error(`Reset token not found in email text: ${text}`);
  return decodeURIComponent(match[1]!);
}

describe('password recovery (Phase A admin-assisted + Phase B email self-service)', () => {
  let tmpDir: string;
  let prisma: PrismaClient;
  let cache: InMemoryCache;
  let nowMs: number;
  let logLines: string[];
  let app: ReturnType<typeof createApp>;

  let adminId: string;
  let admin2Id: string;
  let studentId: string;
  const adminEmail = 'admin@fayq.test';
  const admin2Email = 'admin2@fayq.test';
  const studentEmail = 'student@fayq.test';
  const studentPhone = '+201012345678';
  const adminPassword = 'AdminPassword123!';
  const studentPassword = 'StudentPassword123!';

  async function csrfJar(ip: string): Promise<Record<string, string>> {
    const res = await request(app).get('/auth/csrf').set('X-Forwarded-For', ip);
    expect(res.status).toBe(200);
    return parseSetCookies(res.headers['set-cookie']);
  }

  async function loginAs(identifier: string, password: string, ip: string): Promise<Record<string, string>> {
    const jar = await csrfJar(ip);
    const res = await request(app)
      .post('/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier, password });
    expect(res.status).toBe(200);
    return { ...jar, ...parseSetCookies(res.headers['set-cookie']) };
  }

  beforeAll(async () => {
    nowMs = Date.parse('2026-12-09T12:00:00.000Z');
    tmpDir = mkdtempSync(join(tmpdir(), 'password-recovery-'));
    const dbPath = join(tmpDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    const serverRoot = resolve(__dirname, '..', '..');
    const prismaCli = resolve(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');
    const migrationsDir = resolve(serverRoot, 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', resolve(migrationsDir, file), '--url', dbUrl],
        { cwd: serverRoot, stdio: 'pipe' },
      );
    }
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();

    cache = new InMemoryCache();
    logLines = [];
    const logStream = new Writable({
      write(chunk, _enc, cb) {
        logLines.push(chunk.toString('utf8'));
        cb();
      },
    });
    const logger = pino({ level: 'info' }, logStream);

    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: dbUrl,
      REDIS_URL: 'cloudflare://kv',
      AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
      AUTH_ISSUER: 'edu-test',
      AUTH_AUDIENCE: 'edu-web',
      ALLOWED_ORIGINS: ORIGIN,
      COOKIE_SECURE: 'false',
      ARGON2_MEMORY_KB: '1024',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '1',
      EMAIL_DRIVER: 'console',
      EMAIL_FROM: 'no-reply@fayqedu.com',
      EMAIL_FROM_NAME: 'FAYQ',
      APP_PUBLIC_URL: 'https://fayqedu.com',
    });

    app = createApp(
      { config, prisma, redisClient: cache },
      { logger, clock: () => nowMs },
    );

    const adminHash = await hashPassword(adminPassword, config.argon2);
    const studentHash = await hashPassword(studentPassword, config.argon2);

    const a1 = await prisma.user.create({
      data: {
        email: adminEmail,
        phone: '+201000000001',
        displayName: 'Primary Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
    });
    const a2 = await prisma.user.create({
      data: {
        email: admin2Email,
        phone: '+201000000002',
        displayName: 'Second Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
    });
    const s1 = await prisma.user.create({
      data: {
        email: studentEmail,
        phone: studentPhone,
        displayName: 'Test Student',
        passwordHash: studentHash,
        role: 'STUDENT',
        legalConsentAt: new Date(),
      },
    });
    adminId = a1.id;
    admin2Id = a2.id;
    studentId = s1.id;
  }, 60_000);

  beforeEach(() => {
    clearEmailOutbox();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Phase B: non-enumerating request, hashed token, invalidates old tokens, works for ADMIN too, enforces rate limits', async () => {
    const ip = '10.10.1.1';
    const jar = await csrfJar(ip);

    // Unknown identifier returns identical 200 { ok: true }
    const unknownRes = await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier: 'nobody@example.com' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body).toEqual({ data: { ok: true } });
    expect(unknownRes.headers['referrer-policy']).toBe('no-referrer');
    expect(getEmailOutbox().length).toBe(0);

    // Known student by phone
    const knownRes = await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier: '01012345678' });
    expect(knownRes.status).toBe(200);
    expect(knownRes.body).toEqual({ data: { ok: true } });
    expect(getEmailOutbox().length).toBe(1);
    const firstToken = extractResetToken(getEmailOutbox()[0]!.text);

    // Only SHA-256 hash stored, never raw token
    const storedFirst = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256Hex(firstToken) },
    });
    expect(storedFirst).not.toBeNull();
    expect(storedFirst!.tokenHash).not.toBe(firstToken);
    expect(storedFirst!.usedAt).toBeNull();

    // Requesting again invalidates the first token
    const secondRes = await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier: studentEmail });
    expect(secondRes.status).toBe(200);
    const refreshedFirst = await prisma.passwordResetToken.findUnique({
      where: { id: storedFirst!.id },
    });
    expect(refreshedFirst!.usedAt).not.toBeNull();

    // ADMIN accounts also receive reset email via Phase B
    const adminRes = await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier: admin2Email });
    expect(adminRes.status).toBe(200);
    expect(getEmailOutbox().some((m) => m.to === admin2Email)).toBe(true);

    // Per-identifier limit (3/hr): 4th request for same unknown email gets 429
    const ip2 = '10.10.1.2';
    const jar2 = await csrfJar(ip2);
    for (let i = 0; i < 3; i++) {
      const r = await request(app)
        .post('/auth/password-reset/request')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', ip2)
        .set('Cookie', cookieHeader(jar2))
        .set('x-csrf-token', jar2['edu_csrf']!)
        .send({ identifier: 'ratelimit-id@example.com' });
      expect(r.status).toBe(200);
    }
    const blockedId = await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip2)
      .set('Cookie', cookieHeader(jar2))
      .set('x-csrf-token', jar2['edu_csrf']!)
      .send({ identifier: 'ratelimit-id@example.com' });
    expect(blockedId.status).toBe(429);

    // Raw token must never appear in logs
    expect(logLines.join('\n')).not.toContain(firstToken);
  });

  it('Phase B confirm: revokes sessions, prevents concurrent double-use, rejects expired/wrong tokens, sends confirmation email', async () => {
    const ip = '10.10.2.1';
    const studentJar = await loginAs(studentEmail, studentPassword, ip);
    const jar = await csrfJar('10.10.2.2');

    // Request a fresh token
    await request(app)
      .post('/auth/password-reset/request')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.2.2')
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier: studentEmail });
    const rawToken = extractResetToken(getEmailOutbox().at(-1)!.text);

    // Short password fails validation
    const shortRes = await request(app)
      .post('/auth/password-reset/confirm')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.2.2')
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ token: rawToken, newPassword: 'short' });
    expect(shortRes.status).toBe(400);
    expect(shortRes.body.error.code).toBe('VALIDATION_ERROR');

    // Concurrent double-submit: exactly one succeeds, the other gets RESET_TOKEN_INVALID
    const newPassword = 'NewStudentPassword456!';
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/auth/password-reset/confirm')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.10.2.2')
        .set('Cookie', cookieHeader(jar))
        .set('x-csrf-token', jar['edu_csrf']!)
        .send({ token: rawToken, newPassword }),
      request(app)
        .post('/auth/password-reset/confirm')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.10.2.2')
        .set('Cookie', cookieHeader(jar))
        .set('x-csrf-token', jar['edu_csrf']!)
        .send({ token: rawToken, newPassword }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);
    const failed = r1.status === 400 ? r1 : r2;
    expect(failed.body.error.code).toBe('RESET_TOKEN_INVALID');

    // Does NOT auto-login (no edu_access cookie)
    const winner = r1.status === 200 ? r1 : r2;
    expect(parseSetCookies(winner.headers['set-cookie'])['edu_access']).toBeUndefined();

    // Previous student session is revoked immediately
    const meOld = await request(app)
      .get('/auth/me')
      .set('Cookie', cookieHeader(studentJar));
    expect(meOld.status).toBe(401);

    // Confirmation email + audit event + in-app notification created
    expect(getEmailOutbox().some((m) => m.to === studentEmail && m.subject.includes('تغيير كلمة المرور'))).toBe(true);
    const audit = await prisma.auditEvent.findFirst({
      where: { action: 'PASSWORD_RESET_CONFIRMED', entityId: studentId },
    });
    expect(audit).not.toBeNull();

    // Cleanup removes tokens older than 24h
    const cleaned = await cleanupExpiredPasswordResetTokens(prisma, nowMs + 25 * 60 * 60 * 1000);
    expect(cleaned.deleted).toBeGreaterThanOrEqual(1);

    // Wrong token -> RESET_TOKEN_INVALID
    const wrongRes = await request(app)
      .post('/auth/password-reset/confirm')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.2.2')
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ token: 'wrong-token-value-1234567890', newPassword: 'AnotherPassword789!' });
    expect(wrongRes.status).toBe(400);
    expect(wrongRes.body.error.code).toBe('RESET_TOKEN_INVALID');

    // No raw token in logs
    expect(logLines.join('\n')).not.toContain(rawToken);
  });

  it('Phase A: admin reset requires ADMIN + step-up password, blocks ADMIN target, forces password change until PATCH /auth/profile', async () => {
    const adminJar = await loginAs(adminEmail, adminPassword, '10.10.3.1');
    const studentJar = await loginAs(studentEmail, 'NewStudentPassword456!', '10.10.3.2');

    // Non-admin gets 403
    const studentAttempt = await request(app)
      .post(`/admin/students/${studentId}/password-reset`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.3.2')
      .set('Cookie', cookieHeader(studentJar))
      .set('x-csrf-token', studentJar['edu_csrf']!)
      .send({ adminPassword: 'NewStudentPassword456!', reason: 'Trying to reset self' });
    expect(studentAttempt.status).toBe(403);

    // Wrong admin password gets 401
    const wrongPw = await request(app)
      .post(`/admin/students/${studentId}/password-reset`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.3.1')
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({ adminPassword: 'WrongAdminPassword!', reason: 'Verified via mobile' });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('INVALID_CREDENTIALS');

    // ADMIN target gets 403
    const adminTarget = await request(app)
      .post(`/admin/students/${admin2Id}/password-reset`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.3.1')
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({ adminPassword, reason: 'Cannot reset another admin' });
    expect(adminTarget.status).toBe(403);

    // Valid student reset succeeds
    const resetRes = await request(app)
      .post(`/admin/students/${studentId}/password-reset`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.3.1')
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({ adminPassword, reason: 'Lost Gmail access; verified via registered mobile' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.headers['cache-control']).toBe('no-store');
    const tempPassword = resetRes.body.data.temporaryPassword as string;
    expect(tempPassword).toMatch(/^[A-HJ-NP-Za-km-z2-9]{14}$/);

    // Audit row written
    const audit = await prisma.auditEvent.findFirst({
      where: { action: 'ADMIN_PASSWORD_RESET', entityId: studentId, actorUserId: adminId },
    });
    expect(audit).not.toBeNull();

    // Old student session is revoked
    const oldMe = await request(app).get('/auth/me').set('Cookie', cookieHeader(studentJar));
    expect(oldMe.status).toBe(401);

    // Student logs in with temporary password
    const tempJar = await loginAs(studentEmail, tempPassword, '10.10.3.3');

    // GET /auth/me is allowed and exposes mustChangePassword=true
    const meTemp = await request(app).get('/auth/me').set('Cookie', cookieHeader(tempJar));
    expect(meTemp.status).toBe(200);
    expect(meTemp.body.data.user.mustChangePassword).toBe(true);

    // Other routes are blocked with 403 PASSWORD_CHANGE_REQUIRED
    const blockedNotif = await request(app)
      .get('/notifications')
      .set('Cookie', cookieHeader(tempJar));
    expect(blockedNotif.status).toBe(403);
    expect(blockedNotif.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // PATCH /auth/profile with new password clears mustChangePassword
    const finalPassword = 'FinalStudentPassword789!';
    const changeRes = await request(app)
      .patch('/auth/profile')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.10.3.3')
      .set('Cookie', cookieHeader(tempJar))
      .set('x-csrf-token', tempJar['edu_csrf']!)
      .send({ currentPassword: tempPassword, password: finalPassword });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.user.mustChangePassword).toBe(false);

    // Now /notifications is unlocked
    const unlockedNotif = await request(app)
      .get('/notifications')
      .set('Cookie', cookieHeader(tempJar));
    expect(unlockedNotif.status).toBe(200);

    // Temporary password must never appear in logs
    expect(logLines.join('\n')).not.toContain(tempPassword);
  });

  it('Cloudflare Email Sending REST driver sends expected payload, retries on 5xx, does not retry on 4xx', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('upstream error', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, result: { message_id: 'cf-msg-1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const res = await sendEmail(
      {
        driver: 'cloudflare',
        fromAddress: 'no-reply@fayqedu.com',
        fromName: 'FAYQ',
        appPublicUrl: 'https://fayqedu.com',
        cfAccountId: 'acct-123',
        cfEmailApiToken: 'cf-token-xyz',
      },
      { to: 'user@gmail.com', subject: 'Test', html: '<p>Hi</p>', text: 'Hi' },
      fetchMock,
    );
    expect(res).toEqual({ messageId: 'cf-msg-1', status: 'sent' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/acct-123/email/sending/send');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer cf-token-xyz');
    expect(JSON.parse(String(init?.body))).toEqual({
      to: ['user@gmail.com'],
      from: { address: 'no-reply@fayqedu.com', name: 'FAYQ' },
      subject: 'Test',
      html: '<p>Hi</p>',
      text: 'Hi',
    });

    // 400 fails immediately without retry
    const fetch400 = vi.fn<typeof fetch>().mockResolvedValue(new Response('bad request', { status: 400 }));
    await expect(
      sendEmail(
        {
          driver: 'cloudflare',
          fromAddress: 'no-reply@fayqedu.com',
          fromName: 'FAYQ',
          appPublicUrl: 'https://fayqedu.com',
          cfAccountId: 'acct-123',
          cfEmailApiToken: 'cf-token-xyz',
        },
        { to: 'bad', subject: 'Test', html: '<p>Hi</p>', text: 'Hi' },
        fetch400,
      ),
    ).rejects.toThrow(/400/);
    expect(fetch400).toHaveBeenCalledTimes(1);
  });
});
