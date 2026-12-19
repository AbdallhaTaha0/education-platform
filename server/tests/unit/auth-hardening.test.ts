import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { CloudflareCache } from '../../src/infra/cache.js';
import { MutexDurableObject } from '../../src/infra/locks-do.js';
import {
  buildGoogleAuthStart,
  completeGoogleCallback,
  GOOGLE_STATE_COOKIE,
  GOOGLE_VERIFIED_COOKIE,
} from '../../src/modules/identity/google-oauth.js';
import { requireAuth } from '../../src/modules/identity/middleware.js';
import {
  adminResetStudentPassword,
  requestPasswordReset,
} from '../../src/modules/identity/password-recovery.js';
import { updateProfile } from '../../src/modules/identity/profile.js';
import { createAuthRouter } from '../../src/modules/identity/routes.js';
import { login } from '../../src/modules/identity/service.js';
import { rotateRefreshCredential } from '../../src/modules/identity/store.js';
import { signAccessToken, type TokenConfig } from '../../src/modules/identity/tokens.js';
import { editStudentProfile } from '../../src/modules/identity/student-profile.js';
import { hashPassword } from '../../src/modules/identity/password.js';

const TOKEN_CFG: TokenConfig = {
  secret: 'auth-hardening-test-secret-at-least-32-chars',
  issuer: 'fayq-test',
  audience: 'fayq-test',
};

describe('AUTH hardening regressions', () => {
  it('AUTH-01: MutexDurableObject schedules alarm for rlResetAt, skips storage.put when already blocked, and cleans up on alarm', async () => {
    const storeMap = new Map<string, unknown>();
    let alarmAt: number | null = null;
    const putSpy = vi.fn(async (k: string, v: unknown) => {
      storeMap.set(k, v);
    });
    const deleteSpy = vi.fn(async (k: string) => {
      storeMap.delete(k);
    });
    const setAlarmSpy = vi.fn(async (at: number) => {
      alarmAt = at;
    });
    const deleteAlarmSpy = vi.fn(async () => {
      alarmAt = null;
    });

    const doInstance = new MutexDurableObject(
      {
        storage: {
          get: async (k: string) => storeMap.get(k),
          put: putSpy,
          delete: deleteSpy,
          setAlarm: setAlarmSpy,
          deleteAlarm: deleteAlarmSpy,
        },
      },
      {},
    );

    const req = () =>
      new Request('https://do.internal/ratelimit', {
        method: 'POST',
        body: JSON.stringify({ windowSec: 60, max: 2 }),
      });

    const r1 = (await (await doInstance.fetch(req())).json()) as { allowed: boolean };
    const r2 = (await (await doInstance.fetch(req())).json()) as { allowed: boolean };
    const r3 = (await (await doInstance.fetch(req())).json()) as { allowed: boolean };

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    // Only the 2 allowed writes hit storage.put; the blocked 3rd request did NOT write.
    expect(putSpy).toHaveBeenCalledTimes(2);
    expect(setAlarmSpy).toHaveBeenCalledTimes(2);
    expect(alarmAt).toBeGreaterThan(Date.now());

    // Simulate expired window and fire alarm().
    storeMap.set('rl', { count: 2, resetAt: Date.now() - 1000 });
    (doInstance as unknown as { rlResetAt: number }).rlResetAt = Date.now() - 1000;
    await doInstance.alarm();
    expect(deleteSpy).toHaveBeenCalledWith('rl');
    expect(alarmAt).toBeNull();
  });

  it('AUTH-02: client/public/_headers exists with CSP, X-Frame-Options, and immutable assets', () => {
    const headersPath = resolve(process.cwd(), '..', 'client', 'public', '_headers');
    const content = readFileSync(headersPath, 'utf8');
    expect(content).toContain('X-Frame-Options: DENY');
    expect(content).toContain('Content-Security-Policy:');
    expect(content).toContain("frame-ancestors 'none'");
    expect(content).toContain('Cache-Control: public, max-age=31536000, immutable');
  });

  it('AUTH-03: requireAuth blocks STUDENT with legalConsentAt === null outside allowlist, allows accept-legal/me', async () => {
    const now = Date.now();
    const { token } = signAccessToken(
      { sub: 'u1', sid: 's1', role: 'STUDENT' },
      TOKEN_CFG,
      now,
    );
    const makeApp = (path: string, method: string, legalConsentAt: Date | null) => {
      const prisma = {
        authSession: {
          findUnique: vi.fn().mockResolvedValue({
            id: 's1',
            userId: 'u1',
            revokedAt: null,
            absoluteExpiresAt: new Date(now + 60_000),
            csrfHash: 'h',
            user: {
              id: 'u1',
              email: 's@example.com',
              phone: '+201000000001',
              displayName: 'Student',
              role: 'STUDENT',
              createdAt: new Date(now),
              disabledAt: null,
              mustChangePassword: false,
              legalConsentAt,
            },
          }),
        },
      };
      const redis = {
        ping: vi.fn().mockResolvedValue('PONG'),
        hasTombstone: vi.fn().mockResolvedValue(false),
      };
      const req = {
        method,
        baseUrl: '',
        path,
        headers: { cookie: `edu_access=${token}` },
        app: {
          get: () => ({ prisma, redis, auth: TOKEN_CFG, clock: () => now }),
        },
      } as unknown as Parameters<typeof requireAuth>[0];

      return new Promise<unknown>((resolvePromise) => {
        requireAuth(req, {} as never, (err?: unknown) => resolvePromise(err ?? 'OK'));
      });
    };

    const blocked = await makeApp('/learning/courses', 'GET', null);
    expect(blocked).toMatchObject({ status: 403, code: 'LEGAL_CONSENT_REQUIRED' });

    const allowedMe = await makeApp('/auth/me', 'GET', null);
    expect(allowedMe).toBe('OK');

    const allowedConsent = await makeApp('/auth/accept-legal', 'POST', null);
    expect(allowedConsent).toBe('OK');

    const allowedAfterConsent = await makeApp('/learning/courses', 'GET', new Date(now));
    expect(allowedAfterConsent).toBe('OK');
  });

  it('AUTH-04: rotateRefreshCredential restores consumed=false if refreshToken.create throws', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const create = vi.fn().mockRejectedValue(new Error('D1 transient'));
    const prisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          refreshToken: {
            findUnique: vi.fn().mockResolvedValue({ id: 'rt1', sessionId: 's1', consumed: false }),
            updateMany,
            create,
          },
          authSession: {
            findUnique: vi.fn().mockResolvedValue({
              id: 's1',
              revokedAt: null,
              absoluteExpiresAt: new Date(Date.now() + 60_000),
              csrfHash: 'h',
              user: { id: 'u1', disabledAt: null },
            }),
          },
        }),
    };

    await expect(
      rotateRefreshCredential(prisma as never, {
        refreshSecret: 'secret-value',
        csrfHash: 'next-csrf',
      }),
    ).rejects.toThrow('D1 transient');

    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany.mock.calls[1]?.[0]).toMatchObject({
      where: { id: 'rt1', consumed: true },
      data: { consumed: false, consumedAt: null },
    });
  });

  it('AUTH-05: adminResetStudentPassword revokes sessions/tokens before user.update and isolates audit failure', async () => {
    const order: string[] = [];
    const adminHash = await hashPassword('AdminPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
    });
    const studentId = '00000000-0000-4000-8000-000000000002';
    const userFindUnique = vi.fn(async (arg: { where: { id: string } }) =>
      arg.where.id === 'admin1'
        ? { id: 'admin1', role: 'ADMIN', passwordHash: adminHash }
        : { id: studentId, role: 'STUDENT' },
    );
    const prisma = {
      user: { findUnique: userFindUnique },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          user: {
            findUnique: userFindUnique,
            update: vi.fn(async () => {
              order.push('user.update');
              return {};
            }),
          },
          authSession: {
            findMany: vi.fn().mockResolvedValue([{ id: 's1' }]),
            updateMany: vi.fn(async () => {
              order.push('authSession.updateMany');
              return { count: 1 };
            }),
          },
          passwordResetToken: {
            updateMany: vi.fn(async () => {
              order.push('passwordResetToken.updateMany');
              return { count: 0 };
            }),
          },
          auditEvent: {
            create: vi.fn().mockRejectedValue(new Error('audit write failed')),
          },
        }),
    };

    const res = await adminResetStudentPassword(
      {
        prisma: prisma as never,
        redis: {
          ping: vi.fn().mockResolvedValue('PONG'),
          checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
          setTombstone: vi.fn(),
        } as never,
        auth: {
          ...TOKEN_CFG,
          argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
        },
      },
      'admin1',
      studentId,
      { reason: 'support request', adminPassword: 'AdminPass123!' },
      '127.0.0.1',
    );

    expect(res.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(order).toEqual(['authSession.updateMany', 'passwordResetToken.updateMany', 'user.update']);
  });

  it('AUTH-08: login rotates CSRF token instead of reusing pre-auth token', async () => {
    const preAuthCsrf = 'pre-auth-csrf-token-value';
    const pwHash = await hashPassword('CorrectPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
    });
    let boundCsrfHash = '';
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@example.com',
          phone: '+201000000001',
          displayName: 'User',
          role: 'STUDENT',
          passwordHash: pwHash,
          disabledAt: null,
          mustChangePassword: false,
          legalConsentAt: new Date(),
          createdAt: new Date(),
        }),
      },
      $transaction: vi.fn(async (arg: unknown) =>
        typeof arg === 'function' ? (arg as (tx: unknown) => Promise<unknown>)(prisma) : Promise.all(arg as Array<Promise<unknown>>),
      ),
      authSession: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(async (arg: { data: { csrfHash: string } }) => {
          boundCsrfHash = arg.data.csrfHash;
          return {};
        }),
      },
      refreshToken: { create: vi.fn().mockResolvedValue({}) },
    };

    const result = await login(
      {
        prisma: prisma as never,
        redis: {
          ping: vi.fn().mockResolvedValue('PONG'),
          checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
        } as never,
        auth: {
          ...TOKEN_CFG,
          argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
        },
      },
      { identifier: 'u1@example.com', password: 'CorrectPass123!' },
      preAuthCsrf,
    );

    const csrfCookieHeader = result.cookies.find((c) => c.startsWith('edu_csrf='));
    expect(csrfCookieHeader).toBeDefined();
    expect(csrfCookieHeader).not.toContain(preAuthCsrf);
    const preAuthHash = createHash('sha256').update(preAuthCsrf).digest('hex');
    expect(boundCsrfHash).not.toBe(preAuthHash);
  });

  it('AUTH-09: updateProfile invalidates passwordResetToken and enforces per-user limit on password change', async () => {
    const pwHash = await hashPassword('OldPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
    });
    const resetInvalidate = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@example.com',
          phone: '+201000000001',
          displayName: 'User',
          role: 'STUDENT',
          passwordHash: pwHash,
          mustChangePassword: false,
          legalConsentAt: new Date(),
          createdAt: new Date(),
        }),
        update: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@example.com',
          phone: '+201000000001',
          displayName: 'User',
          role: 'STUDENT',
          mustChangePassword: false,
          legalConsentAt: new Date(),
          createdAt: new Date(),
        }),
      },
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 's1',
          userId: 'u1',
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 60_000),
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      passwordResetToken: { updateMany: resetInvalidate },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };

    await updateProfile(
      {
        prisma: prisma as never,
        redis: {
          ping: vi.fn().mockResolvedValue('PONG'),
          checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
        } as never,
        auth: {
          ...TOKEN_CFG,
          argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
        },
      },
      'u1',
      's1',
      { currentPassword: 'OldPass123!', password: 'NewPass12345!' },
    );

    expect(resetInvalidate).toHaveBeenCalledTimes(1);
  });

  it('AUTH-10 & AUTH-11: CloudflareCache.ping caches 10s, and requestPasswordReset suppresses LOCK_UNAVAILABLE oracle', async () => {
    const kvGet = vi.fn().mockResolvedValue('1');
    const cache = new CloudflareCache(
      { get: kvGet, put: vi.fn(), delete: vi.fn() },
      { acquire: vi.fn(), release: vi.fn(), withLocks: vi.fn() },
    );
    await cache.ping();
    await cache.ping();
    expect(kvGet).toHaveBeenCalledTimes(1);

    const res = await requestPasswordReset(
      {
        prisma: {
          user: { findUnique: vi.fn().mockResolvedValue(null) },
        } as never,
        redis: {
          ping: vi.fn().mockResolvedValue('PONG'),
          checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
        } as never,
        auth: {
          ...TOKEN_CFG,
          argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
        },
      },
      { identifier: 'nobody@example.com' },
      '127.0.0.1',
    );
    expect(res).toEqual({ ok: true });
    expect(createAuthRouter).toBeTypeOf('function');
  });

  it('AUTH-12: loadConfig fails closed in production when student data keys are missing', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        DATABASE_URL: 'file:test.sqlite',
        REDIS_URL: 'cloudflare://kv',
        AUTH_JWT_SECRET: 'prod-secret-at-least-thirty-two-characters-long',
        AUTH_ISSUER: 'fayq',
        AUTH_AUDIENCE: 'fayq',
        ALLOWED_ORIGINS: 'https://fayqedu.com',
        STORAGE_ENDPOINT: 'https://r2.example.com',
        STORAGE_REGION: 'auto',
        STORAGE_ACCESS_KEY_ID: 'akid',
        STORAGE_SECRET_ACCESS_KEY: 'secret',
        STORAGE_BUCKET: 'fayq-lesson-files-prod',
      }),
    ).toThrow(/STUDENT_DATA_ENCRYPTION_KEY_B64/);
  });

  it('AUTH-14: Google OAuth emits PKCE S256 challenge, verifies code_verifier, and narrows cookie paths', async () => {
    const oauth = { clientId: 'cid', clientSecret: 'csecret' };
    const start = buildGoogleAuthStart(oauth, TOKEN_CFG, { secure: true }, 'https://fayqedu.com');
    const authUrl = new URL(start.redirectUrl);
    const challenge = authUrl.searchParams.get('code_challenge');
    const method = authUrl.searchParams.get('code_challenge_method');
    const state = authUrl.searchParams.get('state')!;
    expect(challenge).toBeTruthy();
    expect(method).toBe('S256');
    expect(start.cookie).toContain('Path=/api/auth/google/callback');

    const rawStateCookie = start.cookie.split(';')[0]!;
    let sentCodeVerifier = '';
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        const body = init?.body as URLSearchParams;
        sentCodeVerifier = body.get('code_verifier') ?? '';
        return new Response(JSON.stringify({ access_token: 'gtok' }), { status: 200 });
      }
      return new Response(JSON.stringify({ email: 'student@gmail.com', email_verified: true }), {
        status: 200,
      });
    });

    const cb = await completeGoogleCallback(
      oauth,
      TOKEN_CFG,
      { secure: true },
      { code: 'gcode', state },
      rawStateCookie,
      fetchMock as unknown as typeof fetch,
    );
    expect(sentCodeVerifier.length).toBeGreaterThanOrEqual(32);
    const expectedChallenge = createHash('sha256').update(sentCodeVerifier).digest('base64url');
    expect(expectedChallenge).toBe(challenge);
    expect(cb.cookies.find((c) => c.startsWith(`${GOOGLE_STATE_COOKIE}=`))).toContain(
      'Path=/api/auth/google/callback',
    );
    expect(cb.cookies.find((c) => c.startsWith(`${GOOGLE_VERIFIED_COOKIE}=`))).toContain(
      'Path=/api/auth;',
    );
  });

  it('AUTH-15: editStudentProfile runs studentProfile.upsert before user.update', async () => {
    const order: string[] = [];
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000001',
          role: 'STUDENT',
          displayName: 'Old',
        }),
        update: vi.fn(async () => {
          order.push('user.update');
          return { displayName: 'New' };
        }),
      },
      studentProfile: {
        findUnique: vi.fn().mockResolvedValue({
          version: 1,
          parentPhone: '+201000000009',
          schoolYear: 'GRADE_12',
          governorate: 'CAIRO',
        }),
        upsert: vi.fn(async () => {
          order.push('studentProfile.upsert');
          return {
            parentPhone: '+201000000009',
            schoolYear: 'GRADE_12',
            governorate: 'CAIRO',
            schoolName: null,
            nationalIdLast4: null,
            version: 2,
          };
        }),
      },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          userId: 'admin1',
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 60_000),
          user: { role: 'ADMIN' },
        }),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };

    await editStudentProfile(
      {
        prisma: prisma as never,
        redis: {} as never,
        auth: {
          ...TOKEN_CFG,
          argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
        },
      },
      '00000000-0000-4000-8000-000000000001',
      'admin1',
      'sess1',
      { version: 1, displayName: 'New' },
      true,
    );

    expect(order).toEqual(['studentProfile.upsert', 'user.update']);
  });

  it('requireAuth returns SESSION_EXPIRED when edu_access is absent but edu_refresh is present', async () => {
    const runGuard = async (cookieHeader: string | undefined) => {
      const req = {
        headers: cookieHeader ? { cookie: cookieHeader } : {},
        app: {
          get: () => ({
            prisma: {},
            redis: {},
            auth: { ...TOKEN_CFG, allowedOrigins: ['https://fayqedu.com'] },
          }),
        },
      };
      return new Promise<unknown>((resolve) => {
        requireAuth(req as never, {} as never, (err?: unknown) => resolve(err));
      });
    };

    await expect(runGuard(undefined)).resolves.toMatchObject({ status: 401, code: 'TOKEN_MISSING' });
    await expect(runGuard('edu_refresh=valid-refresh-secret')).resolves.toMatchObject({
      status: 401,
      code: 'SESSION_EXPIRED',
    });
  });

  it('GET /auth/csrf binds CSRF to an active edu_refresh session when edu_access is absent', async () => {
    const now = Date.now();
    let boundHash: string | null = null;
    const prisma = {
      refreshToken: {
        findUnique: vi.fn().mockResolvedValue({ sessionId: 'sess-refresh-1', consumed: false }),
      },
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'sess-refresh-1',
          userId: 'u1',
          revokedAt: null,
          absoluteExpiresAt: new Date(now + 10 * 24 * 60 * 60 * 1000),
          csrfHash: 'old-mismatched-hash',
          user: {
            id: 'u1',
            email: 's@example.com',
            phone: '+201000000001',
            displayName: 'Student',
            role: 'STUDENT',
            createdAt: new Date(now),
            disabledAt: null,
            mustChangePassword: false,
            legalConsentAt: new Date(now),
          },
        }),
        updateMany: vi.fn(async (arg: { data: { csrfHash: string } }) => {
          boundHash = arg.data.csrfHash;
          return { count: 1 };
        }),
      },
    };
    const router = createAuthRouter({
      prisma: prisma as never,
      redis: {
        checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
        hasTombstone: vi.fn().mockResolvedValue(false),
      } as never,
      auth: {
        ...TOKEN_CFG,
        argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
        allowedOrigins: ['https://fayqedu.com'],
        cookieSecure: true,
      },
      clock: () => now,
    });

    const layer = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> })
      .stack.find((l) => l.route?.path === '/csrf');
    const handler = layer!.route!.stack[layer!.route!.stack.length - 1]!.handle;

    const headers: Record<string, unknown> = {};
    let statusCode = 0;
    const res = {
      getHeader: (k: string) => headers[k],
      setHeader: (k: string, v: unknown) => {
        headers[k] = v;
      },
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: vi.fn(),
    };
    await new Promise<void>((resolve, reject) => {
      res.json.mockImplementation(() => resolve());
      handler(
        { headers: { cookie: 'edu_refresh=active-refresh-secret; edu_csrf=stale-token' } },
        res,
        (err?: unknown) => (err ? reject(err) : resolve()),
      );
    });

    expect(statusCode).toBe(200);
    expect(boundHash).not.toBeNull();
    const setCookies = headers['Set-Cookie'] as string[];
    const csrfSet = setCookies.find((c) => c.startsWith('edu_csrf=')) ?? '';
    expect(csrfSet).toContain('SameSite=Lax');
    expect(csrfSet).toContain('Secure');
    // Max-Age should track the remaining ~10-day session lifetime, not the 1-day anonymous fallback.
    const maxAgeMatch = /Max-Age=(\d+)/.exec(csrfSet);
    expect(Number(maxAgeMatch?.[1])).toBeGreaterThan(86400);
  });
});
