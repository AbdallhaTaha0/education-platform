import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { DbHealthTarget as Pool } from '../../src/infra/postgres.js';
import type { PlatformCache as Redis } from '../../src/infra/cache.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import type { StorageClient } from '../../src/infra/storage.js';
import { createApp } from '../../src/app.js';
import type { ServerConfig } from '../../src/config.js';
import { computeCouponDiscount } from '../../src/modules/wallet/purchase/service.js';
import { createPlatformOpsRouter } from '../../src/modules/platform-ops/routes.js';
import { ApiError } from '../../src/modules/identity/errors.js';

const config: ServerConfig = {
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
  jwtSecret: 'test-secret-that-is-long-enough-32',
  authIssuer: 'edu-platform-test',
  authAudience: 'edu-platform-test-web',
  allowedOrigins: ['http://localhost:8080'],
  cookieSecure: false,
  argon2: { memoryKb: 8192, timeCost: 2, parallelism: 1 },
  paymentChannels: [],
};

function makeApp(prisma: PrismaClient) {
  return createApp({
    config,
    postgresPool: {} as Pool,
    redisClient: {} as Redis,
    prisma,
  });
}

function makeOpsRouterApp(prisma: PrismaClient, storage: StorageClient | null) {
  const app = express();
  app.set('identity', { redis: new InMemoryCache() });
  app.use('/api', createPlatformOpsRouter({ prisma, storage }));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR' } });
  });
  return app;
}

describe('computeCouponDiscount — boundary & math verification', () => {
  it('computes percentage discounts accurately in integer piastres', () => {
    expect(computeCouponDiscount(25000, 'PERCENT', 20)).toBe(5000);
    expect(computeCouponDiscount(19900, 'PERCENT', 15)).toBe(2985);
    expect(computeCouponDiscount(10000, 'PERCENT', 100)).toBe(10000);
  });

  it('caps percentage discounts at 100% and rejects <= 0 or non-positive prices', () => {
    expect(computeCouponDiscount(10000, 'PERCENT', 150)).toBe(10000);
    expect(computeCouponDiscount(10000, 'PERCENT', 0)).toBe(0);
    expect(computeCouponDiscount(10000, 'PERCENT', -10)).toBe(0);
    expect(computeCouponDiscount(0, 'PERCENT', 25)).toBe(0);
  });

  it('caps FIXED_PIASTRES discounts so final price never goes negative', () => {
    expect(computeCouponDiscount(25000, 'FIXED_PIASTRES', 5000)).toBe(5000);
    expect(computeCouponDiscount(5000, 'FIXED_PIASTRES', 12000)).toBe(5000);
    expect(computeCouponDiscount(5000, 'FIXED_PIASTRES', 0)).toBe(0);
    expect(computeCouponDiscount(5000, 'FIXED_PIASTRES', -500)).toBe(0);
  });
});

describe('platform-ops HTTP route security & free-preview delivery', () => {
  it('blocks unauthenticated access to all admin ops endpoints with 401', async () => {
    const app = makeApp({} as PrismaClient);
    for (const path of [
      '/admin/ops/analytics',
      '/admin/ops/audit-logs',
      '/admin/ops/coupons',
    ]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    }
  });

  it('blocks unauthenticated access to coupon preview with 401', async () => {
    const app = makeApp({} as PrismaClient);
    const res = await request(app).get('/coupons/preview?code=FAYQ20&planId=plan-1');
    expect(res.status).toBe(401);
  });

  it('blocks mutating admin ops endpoints without valid Origin/auth with 403/401', async () => {
    const app = makeApp({} as PrismaClient);
    const res = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', 'https://evil.example')
      .send({ code: 'HACK50', discountType: 'PERCENT', discountValue: 50 });
    expect([401, 403]).toContain(res.status);
  });

  it('returns 404 on /api/catalog/preview-video/:lessonId when lesson is not free preview or course unpublished', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      isFreePreview: false,
      section: { course: { status: 'PUBLISHED', deletionRequestedAt: null } },
      media: { status: 'READY', externalAssetId: 'asset-1' },
    });
    const storage = {
      presign: vi.fn().mockReturnValue('https://r2.example/signed-video'),
    } as unknown as StorageClient;
    const app = makeOpsRouterApp({ lesson: { findUnique } } as unknown as PrismaClient, storage);

    const res = await request(app).get('/api/catalog/preview-video/lesson-1');
    expect(res.status).toBe(404);
    expect(storage.presign).not.toHaveBeenCalled();
  });

  it('issues a 302 redirect to a short-lived R2 signed URL (no-store) for valid free-preview lessons', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      isFreePreview: true,
      section: { course: { status: 'PUBLISHED', deletionRequestedAt: null } },
      media: { status: 'READY', assetId: 'demo-asset-123', externalAssetId: 'ext-123' },
    });
    const storage = {
      presign: vi.fn().mockReturnValue('https://r2.example/lesson-videos/demo-asset-123?sig=ok'),
    } as unknown as StorageClient;
    const app = makeOpsRouterApp({ lesson: { findUnique } } as unknown as PrismaClient, storage);

    const res = await request(app).get('/api/catalog/preview-video/lesson-1');
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('https://r2.example/lesson-videos/demo-asset-123?sig=ok');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(storage.presign).toHaveBeenCalledWith('GET', 'lesson-videos/demo-asset-123', 1800);
  });
});
