import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createPlatformOpsRouter } from '../../src/modules/platform-ops/routes.js';
import { createSupportRouter } from '../../src/modules/support/routes.js';
import { createNotificationRouter } from '../../src/modules/notifications/index.js';
import { assessmentRouters } from '../../src/modules/assessments/routes.js';
import { createLearningModule } from '../../src/modules/learning/index.js';
import { createAdmin, type IdentityContext } from '../../src/modules/identity/service.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { loadConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STUDENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COURSE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SECTION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CSRF = issueCsrfToken();
const CSRF_HASH = csrfDigest(CSRF);
const SECRET = 's'.repeat(40);
const ORIGIN = 'http://localhost:8080';

function makeAuthConfig() {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'file:test.sqlite',
    REDIS_URL: 'memory://test',
    AUTH_JWT_SECRET: SECRET,
    AUTH_ISSUER: 'fayq-test',
    AUTH_AUDIENCE: 'fayq-test',
    ALLOWED_ORIGINS: ORIGIN,
    COOKIE_SECURE: 'false',
    ARGON2_MEMORY_KB: '1024',
    ARGON2_TIME_COST: '1',
    ARGON2_PARALLELISM: '1',
  });
}

function makeTestApp(prisma: PrismaClient, role: 'ADMIN' | 'STUDENT', denyRateLimit = false) {
  const app = express();
  app.use(express.json());
  const config = makeAuthConfig();
  const cache = new InMemoryCache();
  if (denyRateLimit) {
    cache.checkRateLimit = vi.fn(async () => ({ allowed: false, retryAfterSec: 42 }));
  }
  const userId = role === 'ADMIN' ? ADMIN_ID : STUDENT_ID;
  const auth = {
    secret: SECRET,
    issuer: 'fayq-test',
    audience: 'fayq-test',
    allowedOrigins: [ORIGIN],
  };
  app.set('identity', { prisma, redis: cache, auth });
  app.use('/support', createSupportRouter(prisma));
  app.use('/notifications', createNotificationRouter({ prisma }));
  app.use(createPlatformOpsRouter({ prisma, storage: null }));
  const assessments = assessmentRouters(prisma, () => Date.now(), null);
  app.use('/assessments', assessments.studentRouter);
  app.use('/admin/assessments', assessments.adminRouter);
  const learning = createLearningModule({
    prisma,
    redis: cache,
    config,
    drmFactory: () => null,
  });
  app.set('learning', learning.context);
  app.use('/learning', learning.router);
  app.use(errorHandler);

  const { token } = signAccessToken({ sub: userId, role, sid: SESSION_ID }, auth);
  const headers = {
    origin: ORIGIN,
    'x-csrf-token': CSRF,
    cookie: `edu_access=${token}; edu_csrf=${CSRF}`,
  };
  return { app, headers };
}

function makeSessionPrisma(overrides: Record<string, unknown> = {}) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const baseUser = {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      role: where.id === ADMIN_ID ? 'ADMIN' : 'STUDENT',
      disabledAt: null,
    })),
  };
  const overrideUser = (overrides.user as Record<string, unknown> | undefined) ?? {};
  const base = {
    user: { ...baseUser, ...overrideUser },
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
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return { id: 'audit-1', ...data };
      }),
    },
    ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== 'user')),
  };
  return { prisma: base as unknown as PrismaClient, auditEvents };
}

describe('WP-P1-3 write rate limits, audit logs, grant guards & bilingual announcements', () => {
  it('returns 429 RATE_LIMITED on newly protected endpoints across all routers', async () => {
    const { prisma } = makeSessionPrisma({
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
    });
    const adminApp = makeTestApp(prisma, 'ADMIN', true);

    expect((await request(adminApp.app).get('/support/contact')).status).toBe(429);
    expect(
      (await request(adminApp.app).put('/support/contact').set(adminApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(adminApp.app).post('/admin/ops/announcements').set(adminApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(adminApp.app).post(`/admin/ops/courses/${COURSE_ID}/reorder`).set(adminApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(adminApp.app).get('/catalog/courses/demo/preview')).status,
    ).toBe(429);
    expect(
      (await request(adminApp.app).post('/notifications/read-all').set(adminApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(adminApp.app).post(`/admin/assessments/${COURSE_ID}/publish`).set(adminApp.headers).send({})).status,
    ).toBe(429);

    const { prisma: studentPrisma } = makeSessionPrisma({
      authSession: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          userId: STUDENT_ID,
          csrfHash: CSRF_HASH,
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 86_400_000),
          user: { id: STUDENT_ID, role: 'STUDENT', disabledAt: null, mustChangePassword: false, legalConsentAt: new Date() },
        })),
      },
    });
    const studentApp = makeTestApp(studentPrisma, 'STUDENT', true);
    expect(
      (await request(studentApp.app).put(`/assessments/${COURSE_ID}/draft`).set(studentApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(studentApp.app).post(`/assessments/${COURSE_ID}/submit`).set(studentApp.headers).send({})).status,
    ).toBe(429);
    expect(
      (await request(studentApp.app).post(`/learning/playback/${COURSE_ID}/end`).set(studentApp.headers).send({})).status,
    ).toBe(429);
  });

  it('audits createAdmin with creating actorUserId', async () => {
    const actorHash = await hashPassword('ActorPassword!123', { memoryKb: 1024, timeCost: 1, parallelism: 1 });
    const { prisma, auditEvents } = makeSessionPrisma({
      $transaction: vi.fn(async (fn: (tx: PrismaClient) => Promise<unknown>) => fn(prisma)),
      user: {
        findUnique: vi.fn(async () => ({
          role: 'ADMIN',
          isSuperAdmin: true,
          disabledAt: null,
          passwordHash: actorHash,
        })),
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'new-admin-id',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
      },
    });
    const ctx: IdentityContext = {
      prisma,
      redis: new InMemoryCache(),
      auth: {
        secret: SECRET,
        issuer: 'fayq-test',
        audience: 'fayq-test',
        allowedOrigins: [ORIGIN],
        cookieSecure: false,
        argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
      },
    };
    const created = await createAdmin(
      ctx,
      {
        displayName: 'New Admin',
        email: 'new-admin@fayq.example',
        phone: '+201001234567',
        password: 'StrongPassword!123',
        currentPassword: 'ActorPassword!123',
      },
      ADMIN_ID,
    );
    expect(created.role).toBe('ADMIN');
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]).toMatchObject({
      actorUserId: ADMIN_ID,
      action: 'ADMIN_USER_CREATED',
      entityType: 'User',
      entityId: created.id,
    });
  });

  it('audits PUT /support/contact with updated field names only', async () => {
    const supportRow = {
      email: 'support@fayq.example',
      phone: '+201001234567',
      addressAr: 'القاهرة',
      addressEn: 'Cairo',
      version: 2,
    };
    const prismaObj = makeSessionPrisma({
      supportContact: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: vi.fn(async () => supportRow),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaObj.prisma)),
    });
    const { app, headers } = makeTestApp(prismaObj.prisma, 'ADMIN');
    const res = await request(app)
      .put('/support/contact')
      .set(headers)
      .send({ email: 'support@fayq.example', phone: '+201001234567', addressAr: 'القاهرة', version: 1 });
    expect(res.status).toBe(200);
    expect(prismaObj.auditEvents).toHaveLength(1);
    expect(prismaObj.auditEvents[0]).toMatchObject({
      actorUserId: ADMIN_ID,
      action: 'SUPPORT_CONTACT_UPDATED',
      entityType: 'SupportContact',
      entityId: '1',
      metadata: { version: 2, updatedFields: ['email', 'phone', 'addressAr'] },
    });
  });

  it('audits POST /admin/ops/courses/:courseId/reorder', async () => {
    const { prisma, auditEvents } = makeSessionPrisma({
      courseSection: {
        findMany: vi.fn(async () => [
          { id: SECTION_ID, position: 1 },
        ]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      $executeRaw: vi.fn(async () => 1),
    });
    const { app, headers } = makeTestApp(prisma, 'ADMIN');
    const res = await request(app)
      .post(`/admin/ops/courses/${COURSE_ID}/reorder`)
      .set(headers)
      .send({ sectionIds: [SECTION_ID] });
    expect(res.status).toBe(200);
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]).toMatchObject({
      actorUserId: ADMIN_ID,
      action: 'COURSE_CONTENT_REORDERED',
      entityType: 'Course',
      entityId: COURSE_ID,
      metadata: { kind: 'sections', sectionIds: [SECTION_ID] },
    });
  });

  it('rejects grant-access for DRAFT, ARCHIVED, historical, and deletion-requested courses with 409', async () => {
    const blockedCases = [
      { status: 'DRAFT', historical: false, deletionRequestedAt: null },
      { status: 'ARCHIVED', historical: false, deletionRequestedAt: null },
      { status: 'PUBLISHED', historical: true, deletionRequestedAt: null },
      { status: 'PUBLISHED', historical: false, deletionRequestedAt: new Date() },
    ];
    for (const courseCase of blockedCases) {
      const { prisma } = makeSessionPrisma({
        user: {
          findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            role: where.id === ADMIN_ID ? 'ADMIN' : 'STUDENT',
            disabledAt: null,
          })),
        },
        course: { findUnique: vi.fn(async () => ({ id: COURSE_ID, titleAr: 'دورة', ...courseCase })) },
      });
      const { app, headers } = makeTestApp(prisma, 'ADMIN');
      const res = await request(app)
        .post(`/admin/ops/students/${STUDENT_ID}/grant-access`)
        .set(headers)
        .send({ courseId: COURSE_ID, reason: 'Manual support grant', days: 30 });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('COURSE_NOT_GRANTABLE');
    }

    // Active PUBLISHED course succeeds (201)
    const { prisma } = makeSessionPrisma({
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          role: where.id === ADMIN_ID ? 'ADMIN' : 'STUDENT',
          disabledAt: null,
        })),
      },
      course: {
        findUnique: vi.fn(async () => ({
          id: COURSE_ID,
          titleAr: 'دورة',
          status: 'PUBLISHED',
          historical: false,
          deletionRequestedAt: null,
        })),
      },
      subscription: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({
          id: 'sub-1',
          courseId: COURSE_ID,
          startsAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
        })),
      },
    });
    const { app, headers } = makeTestApp(prisma, 'ADMIN');
    const okRes = await request(app)
      .post(`/admin/ops/students/${STUDENT_ID}/grant-access`)
      .set(headers)
      .send({ courseId: COURSE_ID, reason: 'Manual support grant', days: 30 });
    expect(okRes.status).toBe(201);
  });

  it('requires genuine English copy and excludes disabled students across all 3 announcement audiences', async () => {
    const userFindMany = vi.fn(async () => []);
    const profileFindMany = vi.fn(async () => []);
    const subFindMany = vi.fn(async () => []);
    const { prisma } = makeSessionPrisma({
      user: { findMany: userFindMany },
      course: { findUnique: vi.fn(async () => ({ id: COURSE_ID })) },
      studentProfile: { findMany: profileFindMany },
      subscription: { findMany: subFindMany },
    });
    const { app, headers } = makeTestApp(prisma, 'ADMIN');

    // Missing English title/body -> 400
    const missingEn = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({ audience: 'ALL', titleAr: 'عنوان', bodyAr: 'نص', titleEn: '', bodyEn: '' });
    expect(missingEn.status).toBe(400);
    expect(missingEn.body.error.code).toBe('VALIDATION_ERROR');

    // ALL audience filters disabledAt: null
    const allRes = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({ audience: 'ALL', titleAr: 'عنوان', bodyAr: 'نص', titleEn: 'Title', bodyEn: 'Body' });
    expect(allRes.status).toBe(200);
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role: 'STUDENT', disabledAt: null } }),
    );

    // Grade audience enforces role: 'STUDENT' + disabledAt: null
    const gradeRes = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({ audience: 'FIRST_SECONDARY', titleAr: 'عنوان', bodyAr: 'نص', titleEn: 'Title', bodyEn: 'Body' });
    expect(gradeRes.status).toBe(200);
    expect(profileFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { schoolYear: 'SECONDARY_1', user: { role: 'STUDENT', disabledAt: null } },
      }),
    );

    // Course audience filters student role + disabledAt: null
    const courseRes = await request(app)
      .post('/admin/ops/announcements')
      .set(headers)
      .send({
        audience: 'COURSE',
        courseId: COURSE_ID,
        titleAr: 'عنوان',
        bodyAr: 'نص',
        titleEn: 'Title',
        bodyEn: 'Body',
      });
    expect(courseRes.status).toBe(200);
    expect(subFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          courseId: COURSE_ID,
          student: { role: 'STUDENT', disabledAt: null },
        }),
      }),
    );
  });
});
