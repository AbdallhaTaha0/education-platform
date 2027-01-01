import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { setAdminAccountStatus, updateAdminPermissions, revokeUserSession } from '../../src/modules/identity/profile/admin-lifecycle.js';
import { adminResetStudentPassword } from '../../src/modules/identity/password-recovery.js';
import { createEnrollmentRouter } from '../../src/modules/platform-ops/enrollment.js';
import { adminDeleteExam, adminReviewExamAttempt } from '../../src/modules/exams/service.js';
import { createCourse } from '../../src/modules/catalog/courses/mutations.js';
import { createSupportRouter } from '../../src/modules/support/routes.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import type { IdentityContext } from '../../src/modules/identity/service.js';

const SA1_ID = '11111111-1111-4111-8111-111111111111';
const SA2_ID = '22222222-2222-4222-8222-222222222222';
const SUB_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const COURSE_ID = '55555555-5555-4555-8555-555555555555';
const SESSION_ID = '66666666-6666-4666-8666-666666666666';

vi.mock('../../src/modules/identity/middleware.js', () => ({
  rateLimit: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireOrigin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireSessionCsrf: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { auth?: unknown }).auth = {
      userId: SA1_ID,
      role: 'ADMIN',
      isSuperAdmin: true,
      permissions: [],
      sessionId: SESSION_ID,
      user: {
        id: SA1_ID,
        email: 'sa1@example.com',
        phone: '+201000000001',
        displayName: 'Super Admin 1',
        role: 'ADMIN',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        mustChangePassword: false,
        legalConsentAt: null,
        isSuperAdmin: true,
        adminPreset: 'SUPER_ADMIN',
        adminTitle: null,
        permissions: [],
      },
    };
    next();
  },
  requireSuperAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireStudent: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireAdminPermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

function makeIdentityCtx(prisma: unknown): IdentityContext {
  return {
    prisma: prisma as PrismaClient,
    redis: new InMemoryCache(),
    auth: {
      secret: 's'.repeat(40),
      issuer: 'fayq-test',
      audience: 'fayq-test',
      allowedOrigins: ['http://localhost:8080'],
      cookieSecure: false,
      argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
    },
  };
}

describe('admin concurrency & critical-section hardening', () => {
  it('blocks stale-actor TOCTOU inside admin-lifecycle lock when actor was just frozen or demoted', async () => {
    const users = new Map<string, { id: string; role: string; isSuperAdmin: boolean; disabledAt: Date | null; adminPreset: string; adminTitle: null; adminPermissions: [] }>([
      [SA1_ID, { id: SA1_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: new Date(), adminPreset: 'SUPER_ADMIN', adminTitle: null, adminPermissions: [] }],
      [SUB_ID, { id: SUB_ID, role: 'ADMIN', isSuperAdmin: false, disabledAt: null, adminPreset: 'GRADER', adminTitle: null, adminPermissions: [] }],
    ]);
    const prisma = {
      $transaction: async (fnOrOps: unknown) => {
        if (typeof fnOrOps === 'function') return (fnOrOps as (tx: unknown) => Promise<unknown>)(prisma);
        return Promise.all(fnOrOps as Promise<unknown>[]);
      },
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null),
        count: vi.fn(async () => 2),
        update: vi.fn(),
      },
      authSession: { findUnique: vi.fn(async () => ({ id: SESSION_ID, userId: SUB_ID, revokedAt: null, absoluteExpiresAt: new Date(Date.now() + 60_000) })) },
      adminPermissionGrant: { deleteMany: vi.fn(), create: vi.fn() },
      auditEvent: { create: vi.fn() },
    };
    const ctx = makeIdentityCtx(prisma);

    await expect(setAdminAccountStatus(ctx, SA1_ID, SUB_ID, { disabled: true })).rejects.toMatchObject({
      status: 403,
      code: 'SUPER_ADMIN_REQUIRED',
    });
    await expect(revokeUserSession(ctx, SA1_ID, SUB_ID, SESSION_ID)).rejects.toMatchObject({
      status: 403,
      code: 'SUPER_ADMIN_REQUIRED',
    });
    await expect(
      updateAdminPermissions(ctx, SA1_ID, SUB_ID, {
        isSuperAdmin: false,
        adminPreset: 'GRADER',
        permissions: ['grading.review'],
      }),
    ).rejects.toMatchObject({ status: 403, code: 'SUPER_ADMIN_REQUIRED' });
  });

  it('prevents grant-access double-extension (mode: GRANT), expectedExpiresAt mismatch, and anonymized students', async () => {
    let studentDisabledReason: string | null = null;
    let activeExpiry: Date | null = new Date('2027-02-01T00:00:00.000Z');
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({ id: STUDENT_ID, role: 'STUDENT', disabledReason: studentDisabledReason })),
      },
      course: {
        findUnique: vi.fn(async () => ({
          id: COURSE_ID,
          titleAr: 'Test',
          status: 'PUBLISHED',
          historical: false,
          deletionRequestedAt: null,
        })),
      },
      subscription: {
        findFirst: vi.fn(async ({ where }: { where: { expiresAt?: unknown } }) => {
          if (where.expiresAt === null) return null;
          return activeExpiry ? { id: 'sub-1', studentId: STUDENT_ID, courseId: COURSE_ID, startsAt: new Date('2027-01-01T00:00:00.000Z'), expiresAt: activeExpiry, revokedAt: null } : null;
        }),
        update: vi.fn(async ({ data }: { data: { expiresAt: Date | null } }) => {
          activeExpiry = data.expiresAt;
          return { id: 'sub-1', courseId: COURSE_ID, startsAt: new Date('2027-01-01T00:00:00.000Z'), expiresAt: activeExpiry };
        }),
        create: vi.fn(),
      },
      auditEvent: { create: vi.fn(async () => ({})) },
    } as unknown as PrismaClient;

    const app = express();
    app.use(express.json());
    app.use(createEnrollmentRouter(prisma));
    app.use(errorHandler);

    // mode: GRANT rejects already-active subscription (prevents +30d -> +60d double-extension)
    const rGrant = await request(app)
      .post(`/admin/ops/students/${STUDENT_ID}/grant-access`)
      .send({ courseId: COURSE_ID, reason: 'Duplicate grant', days: 30, mode: 'GRANT' });
    expect(rGrant.status).toBe(409);
    expect(rGrant.body.error.code).toBe('SUBSCRIPTION_ALREADY_ACTIVE');

    // expectedExpiresAt mismatch rejects stale extension
    const rStale = await request(app)
      .post(`/admin/ops/students/${STUDENT_ID}/grant-access`)
      .send({
        courseId: COURSE_ID,
        reason: 'Stale extend',
        days: 30,
        expectedExpiresAt: '2027-01-15T00:00:00.000Z',
      });
    expect(rStale.status).toBe(409);
    expect(rStale.body.error.code).toBe('SUBSCRIPTION_CHANGED');

    // anonymized student rejected
    studentDisabledReason = 'anonymized';
    const rAnon = await request(app)
      .post(`/admin/ops/students/${STUDENT_ID}/grant-access`)
      .send({ courseId: COURSE_ID, reason: 'After anonymize', days: 30 });
    expect(rAnon.status).toBe(409);
    expect(rAnon.body.error.code).toBe('STUDENT_ALREADY_ANONYMIZED');
  });

  it('prevents concurrent exam essay grading overwrites with 409 REVIEW_CONFLICT', async () => {
    const db = {
      comprehensiveExamAttempt: {
        findFirst: vi.fn(async () => ({
          id: 'att-1',
          examId: 'exam-1',
          studentId: STUDENT_ID,
          state: 'GRADED',
          reviewedByUserId: SA2_ID,
          reviewedAt: new Date('2027-01-01T12:00:00.000Z'),
          exam: { passingScorePercent: 50 },
          version: { content: { questions: [] } },
          answers: {},
          result: null,
        })),
        update: vi.fn(),
      },
    } as unknown as PrismaClient;

    await expect(
      adminReviewExamAttempt(db, SA1_ID, 'exam-1', 'att-1', {
        reviews: [{ questionId: 'q1', earnedPoints: 5 }],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'REVIEW_CONFLICT' });

    await expect(
      adminReviewExamAttempt(db, SA2_ID, 'exam-1', 'att-1', {
        reviews: [{ questionId: 'q1', earnedPoints: 5 }],
        expectedReviewedAt: '2027-01-01T11:00:00.000Z',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'REVIEW_CONFLICT' });
  });

  it('returns 404 EXAM_NOT_FOUND when deleting an already-deleted exam concurrently', async () => {
    const db = {
      comprehensiveExam: {
        findUnique: vi.fn(async () => null),
        delete: vi.fn(),
      },
    } as unknown as PrismaClient;

    await expect(adminDeleteExam(db, SA1_ID, 'exam-1')).rejects.toMatchObject({
      status: 404,
      code: 'EXAM_NOT_FOUND',
    });
  });

  it('blocks resetting password on an anonymized student', async () => {
    const adminHash = await hashPassword('Password!123', { memoryKb: 1024, timeCost: 1, parallelism: 1 });
    const prisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === SA1_ID
            ? { id: SA1_ID, role: 'ADMIN', isSuperAdmin: true, passwordHash: adminHash }
            : { id: STUDENT_ID, role: 'STUDENT', disabledReason: 'anonymized' },
        ),
      },
    };
    const ctx = makeIdentityCtx(prisma);
    await expect(
      adminResetStudentPassword(
        ctx,
        SA1_ID,
        STUDENT_ID,
        {
          adminPassword: 'Password!123',
          reason: 'Support ticket',
        },
        '127.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 409, code: 'STUDENT_ALREADY_ANONYMIZED' });
  });

  it('maps P2002 on concurrent createCourse and PUT /support/contact (version 0) to 409', async () => {
    const p2002 = Object.assign(new Error('UNIQUE constraint failed'), { code: 'P2002' });
    const coursePrisma = {
      course: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async () => {
          throw p2002;
        }),
      },
    } as unknown as PrismaClient;

    await expect(
      createCourse(coursePrisma, SA1_ID, {
        slug: 'race-course',
        titleAr: 'دورة',
        titleEn: 'Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SLUG_TAKEN' });

    const supportPrisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(supportPrisma),
      supportContact: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async () => {
          throw p2002;
        }),
      },
    } as unknown as PrismaClient;
    const app = express();
    app.use(express.json());
    app.use('/support', createSupportRouter(supportPrisma));
    app.use(errorHandler);

    const res = await request(app).put('/support/contact').send({
      email: 'support@fayq.test',
      phone: '+201000000001',
      version: 0,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OFFER_CHANGED');
  });
});
