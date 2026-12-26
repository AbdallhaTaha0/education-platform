import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { loadConfig, type ServerConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { evaluateAndAlertSessionAnomaly } from '../../src/modules/platform-ops/session-anomaly-alert.js';

const ORIGIN = 'http://localhost:8080';

function parseSetCookies(header: string | string[] | undefined): Record<string, string> {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const out: Record<string, string> = {};
  for (const item of list) {
    const pair = item.split(';')[0] ?? '';
    const idx = pair.indexOf('=');
    if (idx > 0) {
      out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return out;
}

describe('Session Anomaly Radar + Admin Alerts (D1 Integration)', () => {
  let tempDir: string;
  let prisma: PrismaClient;
  let cache: InMemoryCache;
  let config: ServerConfig;
  let app: ReturnType<typeof createApp>;

  let adminId: string;
  let studentId: string;
  let adminCookieHeader: string;
  let adminCsrf: string;
  let studentCookieHeader: string;

  beforeAll(async () => {
    setLockProvider(new LocalAsyncMutex());
    tempDir = mkdtempSync(join(tmpdir(), 'fayq-anomaly-d1-'));
    const dbPath = join(tempDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    process.env['DATABASE_URL'] = dbUrl;

    const migrationsDir = resolve(process.cwd(), 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const prismaCli = resolve(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    for (const file of migrationFiles) {
      const migrationSql = resolve(migrationsDir, file);
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', migrationSql, '--schema', 'prisma/schema.prisma'],
        { stdio: 'pipe', env: { ...process.env, DATABASE_URL: dbUrl } },
      );
    }

    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();
    cache = new InMemoryCache();
    config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: dbUrl,
      REDIS_URL: 'redis://127.0.0.1:6379',
      AUTH_JWT_SECRET: 'test-secret-key-at-least-32-chars-long-0001',
      AUTH_ISSUER: 'fayq-test',
      AUTH_AUDIENCE: 'fayq-test',
      ALLOWED_ORIGINS: ORIGIN,
      COOKIE_SECURE: 'false',
    });
    app = createApp({ config, redisClient: cache, prisma });

    adminId = randomUUID();
    studentId = randomUUID();
    const passHash = await hashPassword('StrongPass!123', config.argon2);

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          email: 'admin-anomaly@fayq.test',
          phone: '+201000000901',
          displayName: 'Admin One',
          passwordHash: passHash,
          role: 'ADMIN',
        },
        {
          id: studentId,
          email: 'student-anomaly@fayq.test',
          phone: '+201000000902',
          displayName: 'Ahmed Sharing',
          passwordHash: passHash,
          role: 'STUDENT',
        },
      ],
    });
    await prisma.studentProfile.create({
      data: { userId: studentId, schoolYear: 'SECONDARY_1' },
    });

    // Helper login
    const doLogin = async (identifier: string) => {
      const csrfRes = await request(app).get('/auth/csrf').set('Origin', ORIGIN);
      const csrfCookies = parseSetCookies(csrfRes.headers['set-cookie']);
      const csrfToken = csrfCookies['edu_csrf'] ?? '';
      const loginRes = await request(app)
        .post('/auth/login')
        .set('Origin', ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .set('Cookie', `edu_csrf=${csrfToken}`)
        .set('User-Agent', 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36')
        .set('x-fayq-cf-asn', '36935')
        .set('x-fayq-cf-country', 'EG')
        .set('x-fayq-cf-city', 'Cairo')
        .send({ identifier, password: 'StrongPass!123' });
      expect(loginRes.status).toBe(200);
      const c = parseSetCookies(loginRes.headers['set-cookie']);
      return {
        cookieHeader: Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; '),
        csrf: c['edu_csrf'] ?? '',
      };
    };

    const a = await doLogin('admin-anomaly@fayq.test');
    adminCookieHeader = a.cookieHeader;
    adminCsrf = a.csrf;
    const s = await doLogin('student-anomaly@fayq.test');
    studentCookieHeader = s.cookieHeader;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('persists session metadata on login and blocks students from admin radar routes', async () => {
    const saved = await prisma.authSession.findFirst({
      where: { userId: studentId },
      orderBy: { createdAt: 'desc' },
    });
    expect(saved?.deviceClass).toBe('mobile');
    expect(saved?.deviceSignature).toBe('android:chrome:mobile');
    expect(saved?.cfAsn).toBe(36935);
    expect(saved?.cfCountry).toBe('EG');
    expect(saved?.cfCity).toBe('Cairo');

    const forbidden = await request(app)
      .get('/admin/ops/session-anomalies')
      .set('Cookie', studentCookieHeader);
    expect(forbidden.status).toBe(403);
  });

  it('detects HIGH sharing pattern, sends 1 admin alert (with 24h cooldown), and supports warn/dismiss', async () => {
    const now = new Date();
    const devices = [
      'android:chrome:mobile',
      'ios:safari:mobile',
      'windows:edge:desktop',
      'macos:safari:desktop',
    ];
    const asns = [8452, 36935, 37069, 24835];
    for (let i = 0; i < 10; i += 1) {
      const createdAt = new Date(now.getTime() - (10 - i) * 3_600_000);
      const revokedAt = new Date(createdAt.getTime() + 50 * 60_000);
      await prisma.authSession.create({
        data: {
          id: randomUUID(),
          userId: studentId,
          absoluteExpiresAt: new Date(now.getTime() + 86_400_000),
          createdAt,
          revokedAt,
          revokeReason: 'new-login',
          deviceClass: i < 2 ? 'mobile' : 'desktop',
          deviceSignature: devices[i % devices.length]!,
          cfAsn: asns[i % asns.length]!,
          cfCountry: 'EG',
          cfCity: 'Cairo',
        },
      });
    }

    // First alert fires
    const alert1 = await evaluateAndAlertSessionAnomaly(prisma, studentId, 'Ahmed Sharing', now);
    expect(alert1.alerted).toBe(true);
    expect(alert1.score).toBeGreaterThanOrEqual(65);

    const adminNotifs = await prisma.notification.findMany({
      where: { recipientId: adminId },
      include: { audience: { include: { event: true } } },
    });
    expect(adminNotifs.some((n) => n.audience.event.type === 'SESSION_ANOMALY_DETECTED')).toBe(true);

    // Cooldown suppresses duplicate alert within 24h
    const alert2 = await evaluateAndAlertSessionAnomaly(prisma, studentId, 'Ahmed Sharing', now);
    expect(alert2.alerted).toBe(false);

    // Admin radar lists the flagged student
    const radarRes = await request(app)
      .get('/admin/ops/session-anomalies?windowDays=7&minScore=40')
      .set('Cookie', adminCookieHeader);
    expect(radarRes.status).toBe(200);
    expect(radarRes.body.data.summary.highCount).toBe(1);
    expect(radarRes.body.data.items[0].studentId).toBe(studentId);

    // Timeline endpoint works
    const tlRes = await request(app)
      .get(`/admin/ops/session-anomalies/${studentId}/timeline?windowDays=7`)
      .set('Cookie', adminCookieHeader);
    expect(tlRes.status).toBe(200);
    expect(tlRes.body.data.timeline.length).toBeGreaterThanOrEqual(8);

    // Warn endpoint sends student notification
    const warnRes = await request(app)
      .post(`/admin/ops/session-anomalies/${studentId}/warn`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .set('Cookie', adminCookieHeader);
    expect(warnRes.status).toBe(200);
    expect(warnRes.body.data.warned).toBe(true);

    const studentNotifs = await prisma.notification.findMany({
      where: { recipientId: studentId },
    });
    expect(studentNotifs.length).toBeGreaterThanOrEqual(1);

    // Dismiss hides student from default radar
    const dismissRes = await request(app)
      .post(`/admin/ops/session-anomalies/${studentId}/dismiss`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .set('Cookie', adminCookieHeader)
      .send({ days: 30, note: 'Verified family tablet' });
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.data.dismissed).toBe(true);

    const radarAfterDismiss = await request(app)
      .get('/admin/ops/session-anomalies?windowDays=7&minScore=40')
      .set('Cookie', adminCookieHeader);
    expect(radarAfterDismiss.status).toBe(200);
    expect(radarAfterDismiss.body.data.items.length).toBe(0);

    // includeDismissed=true shows student again
    const radarInclude = await request(app)
      .get('/admin/ops/session-anomalies?windowDays=7&minScore=40&includeDismissed=true')
      .set('Cookie', adminCookieHeader);
    expect(radarInclude.body.data.items.length).toBe(1);

    // Dismissed student suppresses automatic admin alert
    const suppressedAlert = await evaluateAndAlertSessionAnomaly(
      prisma,
      studentId,
      'Ahmed Sharing',
      new Date(now.getTime() + 48 * 3_600_000),
    );
    expect(suppressedAlert.alerted).toBe(false);

    // Invalid days value returns 400 VALIDATION_ERROR instead of silently coercing
    const badDismiss = await request(app)
      .post(`/admin/ops/session-anomalies/${studentId}/dismiss`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .set('Cookie', adminCookieHeader)
      .send({ days: 999 });
    expect(badDismiss.status).toBe(400);

    // Frozen student cannot be warned (409 ACCOUNT_DISABLED)
    await prisma.user.update({
      where: { id: studentId },
      data: { disabledAt: new Date(), disabledReason: 'manual-freeze' },
    });
    const frozenWarn = await request(app)
      .post(`/admin/ops/session-anomalies/${studentId}/warn`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .set('Cookie', adminCookieHeader);
    expect(frozenWarn.status).toBe(409);
    expect(frozenWarn.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});
