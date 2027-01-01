import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { CloudflareCache, InMemoryCache, type KVNamespaceLike } from '../../src/infra/cache.js';
import {
  DurableObjectLockProvider,
  MutexDurableObject,
  type DurableObjectNamespaceLike,
} from '../../src/infra/locks-do.js';
import { ApiError } from '../../src/modules/identity/errors.js';
import { csrfDigest, CSRF_HEADER, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import {
  hashPassword,
  PBKDF2_PRODUCTION_ITERATIONS,
  PRODUCTION_ARGON2,
  verifyPassword,
} from '../../src/modules/identity/password.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../../src/modules/identity/cookies.js';
import {
  createPlatformOpsRouter,
  mapAnnouncementSchoolYear,
} from '../../src/modules/platform-ops/routes.js';
import { createWalletAdminRouter } from '../../src/modules/wallet/routes/admin.js';
import { MAX_RECHARGE_PIASTRES } from '../../src/modules/wallet/errors.js';
import type { ServerConfig } from '../../src/config.js';

const TOKEN_CFG = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-platform-test',
  audience: 'edu-platform-test-web',
};

const TEST_CONFIG: ServerConfig = {
  nodeEnv: 'test',
  port: 3000,
  databaseUrl: 'postgresql://postgres:postgres@postgres:5432/education_platform',
  redisUrl: 'redis://redis:6379',
  logLevel: 'silent',
  serviceName: 'education-platform-server',
  serviceVersion: '0.4.0-test',
  readyTimeoutMs: 1000,
  drmRequestTimeoutMs: 1000,
  drmMaxRetries: 2,
  storageRequestTimeoutMs: 1000,
  storageMaxRetries: 2,
  drmAssertionMaxLifetimeSec: 120,
  isProduction: false,
  jwtSecret: TOKEN_CFG.secret,
  authIssuer: TOKEN_CFG.issuer,
  authAudience: TOKEN_CFG.audience,
  allowedOrigins: ['http://localhost:8080'],
  cookieSecure: false,
  argon2: { memoryKb: 8192, timeCost: 2, parallelism: 1 },
  paymentChannels: [],
};

function makeAuthedApp(
  role: 'ADMIN' | 'STUDENT',
  prismaOverrides: Record<string, unknown>,
  router: express.Router,
) {
  const userId = role === 'ADMIN' ? 'admin-1' : 'student-1';
  const sessionId = 'sess-1';
  const csrfToken = issueCsrfToken();
  const { token: accessToken } = signAccessToken(
    { sub: userId, role, sid: sessionId },
    TOKEN_CFG,
  );
  const now = new Date();
  const future = new Date(now.getTime() + 3_600_000);
  const authSessionMock = {
    findUnique: vi.fn().mockResolvedValue({
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: future,
      absoluteExpiresAt: future,
      csrfHash: csrfDigest(csrfToken),
      user: {
        id: userId,
        email: `${role.toLowerCase()}@example.com`,
        phone: '+201000000001',
        displayName: role,
        role,
        isSuperAdmin: role === 'ADMIN',
        createdAt: now,
        mustChangePassword: false,
      },
    }),
  };
  const prisma = {
    authSession: authSessionMock,
    ...prismaOverrides,
  } as unknown as PrismaClient;

  const redis = new InMemoryCache();
  const app = express();
  app.use(express.json());
  app.set('identity', {
    prisma,
    redis,
    auth: { ...TOKEN_CFG, allowedOrigins: TEST_CONFIG.allowedOrigins },
  });
  app.use(router);
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof ApiError) {
        res.status(err.status).json({ error: { code: err.code, message: err.message } });
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL_ERROR' } });
    },
  );
  const cookieHeader = `${ACCESS_COOKIE}=${encodeURIComponent(accessToken)}; ${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}`;
  return { app, cookieHeader, csrfToken };
}

describe('Grade-targeted admin announcements enum mapping', () => {
  it('maps FIRST_SECONDARY/SECOND_SECONDARY and accepts SECONDARY_1/SECONDARY_2 directly', () => {
    expect(mapAnnouncementSchoolYear('FIRST_SECONDARY')).toBe('SECONDARY_1');
    expect(mapAnnouncementSchoolYear('SECOND_SECONDARY')).toBe('SECONDARY_2');
    expect(mapAnnouncementSchoolYear('SECONDARY_1')).toBe('SECONDARY_1');
    expect(mapAnnouncementSchoolYear('SECONDARY_2')).toBe('SECONDARY_2');
    expect(mapAnnouncementSchoolYear('ALL')).toBeNull();
    expect(mapAnnouncementSchoolYear('COURSE')).toBeNull();
  });
});

describe('Coupon creation validation & coupon rate limits', () => {
  it('rejects unknown discountType with 400 and bounds discountValue by MAX_RECHARGE_PIASTRES', async () => {
    const prisma = { coupon: { create: vi.fn() } } as unknown as PrismaClient;
    const { app, cookieHeader, csrfToken } = makeAuthedApp(
      'ADMIN',
      prisma as unknown as Record<string, unknown>,
      createPlatformOpsRouter({ prisma }),
    );

    const badType = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', 'http://localhost:8080')
      .set('Cookie', cookieHeader)
      .set(CSRF_HEADER, csrfToken)
      .send({ code: 'BADTYPE', discountType: 'FREE_MONEY', discountValue: 500 });
    expect(badType.status).toBe(400);
    expect(badType.body.error.code).toBe('VALIDATION_ERROR');

    const tooLarge = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', 'http://localhost:8080')
      .set('Cookie', cookieHeader)
      .set(CSRF_HEADER, csrfToken)
      .send({
        code: 'TOOBIG',
        discountType: 'WALLET_CREDIT_PIASTRES',
        discountValue: MAX_RECHARGE_PIASTRES + 1,
      });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rate-limits GET /coupons/preview after 15 requests per minute', async () => {
    const prisma = {
      coupon: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaClient;
    const { app, cookieHeader } = makeAuthedApp(
      'STUDENT',
      prisma as unknown as Record<string, unknown>,
      createPlatformOpsRouter({ prisma }),
    );

    for (let i = 0; i < 15; i += 1) {
      const res = await request(app)
        .get('/coupons/preview?code=TEST1&planId=plan-1')
        .set('Cookie', cookieHeader);
      expect(res.status).toBe(400);
    }
    const blocked = await request(app)
      .get('/coupons/preview?code=TEST1&planId=plan-1')
      .set('Cookie', cookieHeader);
    expect(blocked.status).toBe(429);
  });

  it('rate-limits POST /coupons/redeem-wallet after 5 requests per 10 minutes', async () => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT' }) },
    } as unknown as PrismaClient;
    const { app, cookieHeader, csrfToken } = makeAuthedApp(
      'STUDENT',
      prisma as unknown as Record<string, unknown>,
      createPlatformOpsRouter({ prisma }),
    );

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/coupons/redeem-wallet')
        .set('Origin', 'http://localhost:8080')
        .set('Cookie', cookieHeader)
        .set(CSRF_HEADER, csrfToken)
        .send({ code: 'X' });
      expect(res.status).toBe(400);
    }
    const blocked = await request(app)
      .post('/coupons/redeem-wallet')
      .set('Origin', 'http://localhost:8080')
      .set('Cookie', cookieHeader)
      .set(CSRF_HEADER, csrfToken)
      .send({ code: 'X' });
    expect(blocked.status).toBe(429);
  });
});

describe('Durable Object lock hardening & CloudflareCache', () => {
  it('persists lock state in DO storage across restart and supports /renew', async () => {
    const bag = new Map<string, unknown>();
    const state = {
      storage: {
        get: async <T,>(k: string) => bag.get(k) as T | undefined,
        put: async (k: string, v: unknown) => {
          bag.set(k, v);
        },
      },
    };

    const do1 = new MutexDurableObject(state, {});
    const acq = await do1.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        body: JSON.stringify({ ttlMs: 10_000 }),
      }),
    );
    expect(acq.status).toBe(200);
    const { token } = (await acq.json()) as { token: string };

    // Simulate DO hibernation/restart with the same persisted storage
    const do2 = new MutexDurableObject(state, {});
    const secondAcq = await do2.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        body: JSON.stringify({ ttlMs: 10_000 }),
      }),
    );
    expect(secondAcq.status).toBe(423);

    const wrongRenew = await do2.fetch(
      new Request('https://mutex.internal/renew', {
        method: 'POST',
        body: JSON.stringify({ token: 'wrong-token', ttlMs: 15_000 }),
      }),
    );
    expect(wrongRenew.status).toBe(409);

    const okRenew = await do2.fetch(
      new Request('https://mutex.internal/renew', {
        method: 'POST',
        body: JSON.stringify({ token, ttlMs: 15_000 }),
      }),
    );
    expect(okRenew.status).toBe(200);
    expect(await okRenew.json()).toEqual({ renewed: true });

    const rel = await do2.fetch(
      new Request('https://mutex.internal/release', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    );
    expect(rel.status).toBe(200);
  });

  it('fails closed with 503 LOCK_UNAVAILABLE when Durable Object throws', async () => {
    const brokenNamespace: DurableObjectNamespaceLike = {
      idFromName: (name) => name,
      get: () => ({
        fetch: async () => {
          throw new Error('DO network error');
        },
      }),
    };
    const provider = new DurableObjectLockProvider(brokenNamespace);
    await expect(provider.acquire('wallet:student-1', 5000)).rejects.toMatchObject({
      status: 503,
      code: 'LOCK_UNAVAILABLE',
    });
  });

  it('wires CloudflareCache.renewLease to DO /renew and sweeps expired localTombstones', async () => {
    const bag = new Map<string, unknown>();
    const mutex = new MutexDurableObject(
      {
        storage: {
          get: async <T,>(k: string) => bag.get(k) as T | undefined,
          put: async (k: string, v: unknown) => {
            bag.set(k, v);
          },
        },
      },
      {},
    );
    const ns: DurableObjectNamespaceLike = {
      idFromName: (name) => name,
      get: () => ({ fetch: (input, init) => mutex.fetch(new Request(input, init)) }),
    };
    const kv: KVNamespaceLike = {
      get: async () => null,
      put: async () => undefined,
      delete: async () => undefined,
    };
    const cache = new CloudflareCache(kv, new DurableObjectLockProvider(ns));

    expect(await cache.acquireLease('job-1', 'owner-a', 10_000)).toBe(true);
    expect(await cache.renewLease('job-1', 'owner-a', 20_000)).toBe(true);
    await cache.releaseLease('job-1', 'owner-a');
    expect(await cache.renewLease('job-1', 'owner-a', 20_000)).toBe(false);

    // Populate >2000 expired tombstones and verify sweep keeps map bounded
    for (let i = 0; i < 2005; i += 1) {
      await cache.setTombstone(`expired-${i}`, -1);
    }
    expect(await cache.hasTombstone('expired-0')).toBe(false);
  });
});

describe('PBKDF2 100k production iterations + legacy 10k compatibility', () => {
  it('uses 100_000 iterations for production params and still verifies legacy i=10000 hashes', async () => {
    expect(PBKDF2_PRODUCTION_ITERATIONS).toBe(100_000);
    const freshHash = await hashPassword('S3curePass!2026', PRODUCTION_ARGON2);
    expect(freshHash.startsWith('$pbkdf2-sha256$i=100000$')).toBe(true);
    expect(await verifyPassword(freshHash, 'S3curePass!2026')).toBe(true);
    expect(await verifyPassword(freshHash, 'WrongPass!2026')).toBe(false);

    // Construct a legacy 10,000-iteration PBKDF2-SHA256 hash envelope and verify it cleanly
    const salt = new Uint8Array(16).fill(7);
    const keyMaterial = await globalThis.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode('LegacyPass!2025'),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 10_000 },
      keyMaterial,
      256,
    );
    const legacyHash = `$pbkdf2-sha256$i=10000$${Buffer.from(salt).toString('base64url')}$${Buffer.from(bits).toString('base64url')}`;
    expect(await verifyPassword(legacyHash, 'LegacyPass!2025')).toBe(true);
    expect(await verifyPassword(legacyHash, 'Nope!2025')).toBe(false);
  });
});

describe('Admin recharge proof sandbox CSP', () => {
  it('sets Content-Security-Policy: default-src \'none\'; sandbox on GET /recharge-requests/:id/proof', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const prisma = {
      rechargeProof: {
        findUnique: vi.fn().mockResolvedValue({
          requestId: 'req-1',
          bytes: pngBytes,
          storageKey: null,
          mime: 'image/png',
          size: pngBytes.length,
        }),
      },
    } as unknown as PrismaClient;
    const { app, cookieHeader } = makeAuthedApp(
      'ADMIN',
      prisma as unknown as Record<string, unknown>,
      createWalletAdminRouter({ prisma, config: TEST_CONFIG }),
    );

    const res = await request(app)
      .get('/recharge-requests/req-1/proof')
      .set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
