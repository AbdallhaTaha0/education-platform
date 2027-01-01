import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { ServerConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createCatalogPublicRouter } from '../../src/modules/catalog/routes/public.js';
import { createWalletStudentRouter } from '../../src/modules/wallet/routes/student.js';
import { createPlatformOpsRouter } from '../../src/modules/platform-ops/routes.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import { codingIdeEnabled, requireCodingIde, setCodingIdeEnv } from '../../src/modules/assessments/availability.js';
import { parseListPage } from '../../src/list-pagination.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STUDENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CSRF = issueCsrfToken();
const CSRF_HASH = csrfDigest(CSRF);
const SECRET = 's'.repeat(40);
const ORIGIN = 'http://localhost:8080';

const testConfig = {
  nodeEnv: 'test',
  port: 3000,
  databaseUrl: 'file:test.sqlite',
  redisUrl: 'memory://test',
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
  jwtSecret: SECRET,
  authIssuer: 'fayq-test',
  authAudience: 'fayq-test',
  allowedOrigins: [ORIGIN],
  cookieSecure: false,
  argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
  paymentChannels: [],
} as ServerConfig;

function makeCatalogApp(prisma: PrismaClient) {
  const app = express();
  app.use(express.json());
  app.use(
    '/catalog',
    createCatalogPublicRouter({
      prisma,
      redis: new InMemoryCache(),
      config: testConfig,
      drmFactory: () => null,
    }),
  );
  app.use(errorHandler);
  return app;
}

function makeWalletApp(prisma: PrismaClient) {
  const app = express();
  app.use(express.json());
  const auth = {
    secret: SECRET,
    issuer: 'fayq-test',
    audience: 'fayq-test',
    allowedOrigins: [ORIGIN],
  };
  app.set('identity', { prisma, redis: new InMemoryCache(), auth });
  app.use('/wallet', createWalletStudentRouter({ prisma, config: testConfig }));
  app.use(errorHandler);
  const { token } = signAccessToken({ sub: STUDENT_ID, role: 'STUDENT', sid: SESSION_ID }, auth);
  const headers = {
    cookie: `edu_access=${token}; edu_csrf=${CSRF}`,
  };
  return { app, headers };
}

function makeAdminOpsApp(prisma: PrismaClient) {
  const app = express();
  app.use(express.json());
  const auth = {
    secret: SECRET,
    issuer: 'fayq-test',
    audience: 'fayq-test',
    allowedOrigins: [ORIGIN],
  };
  app.set('identity', { prisma, redis: new InMemoryCache(), auth });
  app.use(createPlatformOpsRouter({ prisma, storage: null }));
  app.use(errorHandler);
  const { token } = signAccessToken({ sub: ADMIN_ID, role: 'ADMIN', sid: SESSION_ID }, auth);
  const headers = {
    origin: ORIGIN,
    'x-csrf-token': CSRF,
    cookie: `edu_access=${token}; edu_csrf=${CSRF}`,
  };
  return { app, headers };
}

function makeCourseFixture(idx: number) {
  return {
    id: `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    slug: `course-${idx}`,
    titleAr: `دورة ${idx}`,
    titleEn: `Course ${idx}`,
    descriptionAr: `وصف ${idx}`,
    descriptionEn: `Description ${idx}`,
    coverId: null,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    grade: 'FIRST_SECONDARY',
    academicYear: '2026/2027',
    term: 1,
    courseKind: 'MONTHLY_EXPLANATION',
    teachingMonth: '2026-09',
    subject: { id: 'sub-1', slug: 'cs', nameAr: 'حاسب', nameEn: 'CS' },
    teacher: {
      id: 'tch-1',
      slug: 't1',
      nameAr: 'أحمد',
      nameEn: 'Ahmed',
      bioAr: null,
      bioEn: null,
    },
    plans: [
      {
        id: PLAN_ID,
        currentPricePiastres: 15000,
        previousPricePiastres: 20000,
        durationDays: 30,
        accessMode: 'DURATION' as const,
        accessEndsAt: null,
      },
    ],
  };
}

function makePackageFixture(idx: number) {
  return {
    id: `30000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    titleAr: `باقة ${idx}`,
    titleEn: `Package ${idx}`,
    descriptionAr: `وصف باقة ${idx}`,
    descriptionEn: `Package desc ${idx}`,
    status: 'PUBLISHED',
    pricePiastres: 30000,
    endsAt: new Date('2027-01-01T00:00:00.000Z'),
    version: 1,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    members: [],
  };
}

describe('WP-P2-4: GET /catalog/plans/:planId', () => {
  it('returns 200 with PublicPlan DTO and public course summary for PUBLISHED active course', async () => {
    const findUnique = vi.fn(async () => ({
      id: PLAN_ID,
      currentPricePiastres: 15000,
      previousPricePiastres: 20000,
      durationDays: 30,
      accessMode: 'DURATION',
      accessEndsAt: null,
      course: {
        id: COURSE_ID,
        slug: 'intro-python',
        titleAr: 'مقدمة بايثون',
        titleEn: 'Intro to Python',
        status: 'PUBLISHED',
        historical: false,
        deletionRequestedAt: null,
        subject: { id: 'sub-1', slug: 'cs', nameAr: 'حاسب', nameEn: 'CS' },
        teacher: { id: 'tch-1', slug: 'ahmed', nameAr: 'أحمد', nameEn: 'Ahmed' },
      },
    }));
    const app = makeCatalogApp({
      subscriptionPlan: { findUnique },
    } as unknown as PrismaClient);

    const res = await request(app).get(`/catalog/plans/${PLAN_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        plan: {
          id: PLAN_ID,
          currentPricePiastres: 15000,
          previousPricePiastres: 20000,
          durationDays: 30,
          accessMode: 'DURATION',
          accessEndsAt: null,
        },
        course: {
          id: COURSE_ID,
          slug: 'intro-python',
          titleAr: 'مقدمة بايثون',
          titleEn: 'Intro to Python',
          subject: { id: 'sub-1', slug: 'cs', nameAr: 'حاسب', nameEn: 'CS' },
          teacher: { id: 'tch-1', slug: 'ahmed', nameAr: 'أحمد', nameEn: 'Ahmed' },
        },
      },
    });
    expect(res.body.data.course).not.toHaveProperty('status');
    expect(res.body.data.course).not.toHaveProperty('historical');
    expect(res.body.data.course).not.toHaveProperty('deletionRequestedAt');
  });

  it('returns 404 NOT_FOUND for DRAFT, historical, deletion-requested, missing, and invalid UUID', async () => {
    const invalidApp = makeCatalogApp({
      subscriptionPlan: { findUnique: vi.fn() },
    } as unknown as PrismaClient);
    const invalidRes = await request(invalidApp).get('/catalog/plans/not-a-uuid');
    expect(invalidRes.status).toBe(404);
    expect(invalidRes.body.error.code).toBe('NOT_FOUND');

    const missingApp = makeCatalogApp({
      subscriptionPlan: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient);
    const missingRes = await request(missingApp).get(`/catalog/plans/${PLAN_ID}`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const blockedCourses = [
      { status: 'DRAFT', historical: false, deletionRequestedAt: null },
      { status: 'PUBLISHED', historical: true, deletionRequestedAt: null },
      { status: 'PUBLISHED', historical: false, deletionRequestedAt: new Date() },
    ];
    for (const flags of blockedCourses) {
      const app = makeCatalogApp({
        subscriptionPlan: {
          findUnique: vi.fn(async () => ({
            id: PLAN_ID,
            currentPricePiastres: 10000,
            previousPricePiastres: null,
            durationDays: 30,
            accessMode: 'DURATION',
            accessEndsAt: null,
            course: {
              id: COURSE_ID,
              slug: 'blocked-course',
              titleAr: 'دورة',
              titleEn: 'Course',
              ...flags,
              subject: null,
              teacher: null,
            },
          })),
        },
      } as unknown as PrismaClient);
      const res = await request(app).get(`/catalog/plans/${PLAN_ID}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('WP-P2-4: additive pagination meta', () => {
  it('returns pagination metadata for GET /catalog/courses when page/pageSize provided and omits take when unpaginated', async () => {
    const courseFindMany = vi.fn(async () => [makeCourseFixture(3), makeCourseFixture(4)]);
    const courseCount = vi.fn(async () => 5);
    const app = makeCatalogApp({
      course: { findMany: courseFindMany, count: courseCount },
    } as unknown as PrismaClient);

    const paged = await request(app).get('/catalog/courses?page=2&pageSize=2');
    expect(paged.status).toBe(200);
    expect(paged.body.data.pagination).toEqual({ page: 2, pageSize: 2, total: 5 });
    expect(paged.body.data.courses).toHaveLength(2);
    expect(courseFindMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 2, take: 2 }));

    courseFindMany.mockClear();
    const defaultRes = await request(app).get('/catalog/courses');
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.data).not.toHaveProperty('pagination');
    expect(courseFindMany).toHaveBeenCalledTimes(1);
    const defaultCall = (courseFindMany.mock.calls as unknown[][])[0]?.[0];
    expect(defaultCall).not.toHaveProperty('take');
    expect(defaultCall).not.toHaveProperty('skip');
  });

  it('allows pageSize up to 100 in parseListPage and rejects 101', () => {
    expect(parseListPage({ pageSize: '100' })).toEqual({ page: 1, pageSize: 100 });
    expect(() => parseListPage({ pageSize: '101' })).toThrow();
  });

  it('returns pagination metadata for GET /catalog/packages when page/pageSize provided', async () => {
    const pkgFindMany = vi.fn(async () => [makePackageFixture(1), makePackageFixture(2)]);
    const pkgCount = vi.fn(async () => 7);
    const app = makeCatalogApp({
      coursePackage: { findMany: pkgFindMany, count: pkgCount },
    } as unknown as PrismaClient);

    const paged = await request(app).get('/catalog/packages?page=1&pageSize=2');
    expect(paged.status).toBe(200);
    expect(paged.body.data.pagination).toEqual({ page: 1, pageSize: 2, total: 7 });
    expect(paged.body.data.packages).toHaveLength(2);
    expect(pkgFindMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 2 }));

    pkgFindMany.mockClear();
    const defaultRes = await request(app).get('/catalog/packages');
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.data).not.toHaveProperty('pagination');
    expect(pkgFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });

  it('returns pagination metadata for GET /wallet/subscriptions when page/pageSize provided', async () => {
    const subFindMany = vi.fn(async () => [
      {
        id: 'sub-3',
        courseId: COURSE_ID,
        purchaseId: 'p-3',
        packagePurchaseId: null,
        startsAt: new Date('2026-01-01T00:00:00.000Z'),
        expiresAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    ]);
    const subCount = vi.fn(async () => 3);
    const { app, headers } = makeWalletApp({
      authSession: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          userId: STUDENT_ID,
          csrfHash: CSRF_HASH,
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 86_400_000),
          user: {
            id: STUDENT_ID,
            role: 'STUDENT',
            disabledAt: null,
            mustChangePassword: false,
            legalConsentAt: new Date(),
          },
        })),
      },
      subscription: { findMany: subFindMany, count: subCount },
    } as unknown as PrismaClient);

    const paged = await request(app).get('/wallet/subscriptions?page=2&pageSize=2').set(headers);
    expect(paged.status).toBe(200);
    expect(paged.body.data.pagination).toEqual({ page: 2, pageSize: 2, total: 3 });
    expect(paged.body.data.subscriptions).toHaveLength(1);
    expect(subFindMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 2, take: 2 }));

    subFindMany.mockClear();
    const defaultRes = await request(app).get('/wallet/subscriptions').set(headers);
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.data).not.toHaveProperty('pagination');
    expect(subFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100, skip: 0 }));
  });
});

describe('WP-P2-4: announcements always queued as PENDING without sync materialization', () => {
  it('queues small (<=40) audience as PENDING with no notification/live-signal fan-out in request', async () => {
    const userFindMany = vi.fn(async () => [{ id: 'stu-1' }, { id: 'stu-2' }, { id: 'stu-3' }]);
    const eventCreate = vi.fn(async () => ({ id: 'evt-small-1' }));
    const eventUpdate = vi.fn();
    const audienceCreateMany = vi.fn(async () => ({ count: 3 }));
    const notificationCreateMany = vi.fn();
    const auditCreate = vi.fn(async () => ({ id: 'audit-1' }));

    const prisma = {
      authSession: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          userId: ADMIN_ID,
          csrfHash: CSRF_HASH,
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 86_400_000),
          user: { id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null, mustChangePassword: false },
        })),
      },
      user: { findMany: userFindMany },
      notificationEvent: { create: eventCreate, update: eventUpdate },
      notificationAudience: { createMany: audienceCreateMany },
      notification: { createMany: notificationCreateMany },
      auditEvent: { create: auditCreate },
    } as unknown as PrismaClient;

    const { app, headers } = makeAdminOpsApp(prisma);
    const res = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({
        audience: 'ALL',
        titleAr: 'إعلان',
        bodyAr: 'نص الإعلان',
        titleEn: 'Announcement',
        bodyEn: 'Announcement body',
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      data: { sentCount: 3, eventId: 'evt-small-1', queued: true },
    });
    expect(userFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 200 }));
    expect(eventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ deliveryStatus: 'PENDING' }),
      }),
    );
    expect(audienceCreateMany).toHaveBeenCalledTimes(1);
    expect(eventUpdate).not.toHaveBeenCalled();
    expect(notificationCreateMany).not.toHaveBeenCalled();
  });

  it('paginates recipient fetches across multiple take: 200 batches', async () => {
    const firstBatch = Array.from({ length: 200 }, (_, i) => ({
      id: `u-${String(i + 1).padStart(4, '0')}`,
    }));
    const secondBatch = [{ id: 'u-0201' }, { id: 'u-0202' }];
    const userFindMany = vi
      .fn()
      .mockResolvedValueOnce(firstBatch)
      .mockResolvedValueOnce(secondBatch);
    const eventCreate = vi.fn(async () => ({ id: 'evt-batch-1' }));
    const audienceCreateMany = vi.fn(async () => ({ count: 0 }));

    const prisma = {
      authSession: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          userId: ADMIN_ID,
          csrfHash: CSRF_HASH,
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 86_400_000),
          user: { id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null, mustChangePassword: false },
        })),
      },
      user: { findMany: userFindMany },
      notificationEvent: { create: eventCreate },
      notificationAudience: { createMany: audienceCreateMany },
      auditEvent: { create: vi.fn(async () => ({ id: 'audit-2' })) },
    } as unknown as PrismaClient;

    const { app, headers } = makeAdminOpsApp(prisma);
    const res = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({
        audience: 'ALL',
        titleAr: 'إعلان',
        bodyAr: 'نص الإعلان',
        titleEn: 'Announcement',
        bodyEn: 'Announcement body',
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ sentCount: 202, eventId: 'evt-batch-1', queued: true });
    expect(userFindMany).toHaveBeenCalledTimes(2);
    expect(userFindMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        take: 200,
        skip: 1,
        cursor: { id: 'u-0200' },
      }),
    );
  });
});

describe('WP-P2-4: explicit env parameter on codingIdeEnabled', () => {
  it('reads from the passed env without mutating process.env', () => {
    expect(codingIdeEnabled({ CODING_IDE_ENABLED: 'true' })).toBe(true);
    expect(codingIdeEnabled({ CODING_IDE_ENABLED: 'false' })).toBe(false);
    expect(codingIdeEnabled({})).toBe(false);
  });

  it('uses injected env from setCodingIdeEnv over process.env for default callers', () => {
    const original = process.env['CODING_IDE_ENABLED'];
    process.env['CODING_IDE_ENABLED'] = 'false';
    try {
      setCodingIdeEnv({ CODING_IDE_ENABLED: 'true' });
      expect(codingIdeEnabled()).toBe(true);
      expect(() => requireCodingIde()).not.toThrow();

      setCodingIdeEnv({ CODING_IDE_ENABLED: 'false' });
      expect(codingIdeEnabled()).toBe(false);
      expect(() => requireCodingIde()).toThrow();

      setCodingIdeEnv(undefined);
      expect(codingIdeEnabled()).toBe(false);
    } finally {
      setCodingIdeEnv(undefined);
      if (original === undefined) delete process.env['CODING_IDE_ENABLED'];
      else process.env['CODING_IDE_ENABLED'] = original;
    }
  });
});
