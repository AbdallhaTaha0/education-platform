import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { reviewEssaySubmission } from '../../src/modules/assessments/service.js';
import { createCouponsRouter } from '../../src/modules/platform-ops/coupons.js';
import { createAnnouncementsRouter } from '../../src/modules/platform-ops/announcements.js';
import { createPreviewRouter } from '../../src/modules/platform-ops/preview.js';
import { createContentRouter } from '../../src/modules/platform-ops/content.js';
import { createEnrollmentRouter } from '../../src/modules/platform-ops/enrollment.js';
import { cleanupUnusedCover } from '../../src/modules/catalog/courses/cover.js';

const { withEntityLocksSpy } = vi.hoisted(() => ({
  withEntityLocksSpy: vi.fn(
    async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) =>
      fn(new AbortController().signal),
  ),
}));

vi.mock('../../src/infra/locks-do.js', () => ({
  withEntityLocks: withEntityLocksSpy,
}));

vi.mock('../../src/modules/identity/middleware.js', () => ({
  rateLimit: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { auth?: unknown }).auth = {
      userId: '11111111-1111-4111-8111-111111111111',
      role: 'STUDENT',
      isSuperAdmin: false,
      permissions: [],
      sessionId: 'sess-1',
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        role: 'STUDENT',
        isSuperAdmin: false,
        adminPreset: null,
        adminTitle: null,
        permissions: [],
        email: 's@example.com',
        phone: '+201000000001',
        displayName: 'Test Student',
        mustChangePassword: false,
        legalConsentAt: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
    next();
  },
  requireAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireSuperAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireAdminPermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireStudent: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireOrigin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireSessionCsrf: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const WALLET_ID = '33333333-3333-4333-8333-333333333333';
const COUPON_ID = '44444444-4444-4444-8444-444444444444';
const ASSESSMENT_ID = '55555555-5555-4555-8555-555555555555';
const SUBMISSION_ID = '66666666-6666-4666-8666-666666666666';
const COURSE_ID = '77777777-7777-4777-8777-777777777777';
const LESSON_ID = '88888888-8888-4888-8888-888888888888';

function mount(router: express.Router) {
  const app = express();
  app.use(express.json());
  app.use('/api', router);
  app.use((err: { status?: number; code?: string; message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err.status ?? 500).json({ error: { code: err.code ?? 'INTERNAL', message: err.message ?? 'Error' } });
  });
  return app;
}

describe('Batch 1 backend hardening', () => {
  beforeEach(() => {
    withEntityLocksSpy.mockClear();
  });

  it('resumes single-use wallet voucher credit even when redeemedCount === maxRedemptions === 1', async () => {
    const ledgerCreate = vi.fn().mockResolvedValue({ id: 'ledger-1' });
    const tx = {
      coupon: {
        findUnique: vi.fn().mockResolvedValue({
          id: COUPON_ID,
          code: 'ONCE100',
          active: false,
          expiresAt: new Date('2020-01-01T00:00:00.000Z'),
          discountType: 'WALLET_CREDIT_PIASTRES',
          discountValue: 10000,
          maxRedemptions: 1,
          redeemedCount: 1,
        }),
      },
      couponRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'red-1',
          couponId: COUPON_ID,
          studentId: STUDENT_ID,
          discountPiastres: 10000,
        }),
      },
      walletLedgerEntry: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: ledgerCreate,
      },
      wallet: {
        findUnique: vi.fn().mockResolvedValue({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 5000 }),
        upsert: vi.fn().mockResolvedValue({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 5000 }),
        update: vi.fn().mockResolvedValue({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 15000 }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      auditEvent: {
        create: vi.fn().mockResolvedValue({}),
      },
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT', disabledAt: null }) },
      ...tx,
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const res = await request(mount(createCouponsRouter(prisma)))
      .post('/api/coupons/redeem-wallet')
      .send({ code: 'ONCE100' });

    expect(res.status).toBe(200);
    expect(res.body.data.creditedPiastres).toBe(10000);
    expect(ledgerCreate).toHaveBeenCalledTimes(1);
  });

  it('rejects non-resumed expired or exhausted wallet voucher and does not double-credit already-credited retry', async () => {
    const ledgerCreate = vi.fn().mockResolvedValue({ id: 'ledger-1' });
    const makePrisma = (opts: {
      coupon: Record<string, unknown>;
      redemption: Record<string, unknown> | null;
      existingCredit: Record<string, unknown> | null;
    }) => {
      const tx = {
        coupon: { findUnique: vi.fn().mockResolvedValue(opts.coupon) },
        couponRedemption: { findUnique: vi.fn().mockResolvedValue(opts.redemption) },
        walletLedgerEntry: {
          findUnique: vi.fn().mockResolvedValue(opts.existingCredit),
          create: ledgerCreate,
        },
        wallet: {
          findUnique: vi.fn().mockResolvedValue({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 15000 }),
        },
        auditEvent: { create: vi.fn().mockResolvedValue({}) },
        $executeRaw: vi.fn().mockResolvedValue(1),
      };
      return {
        user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT', disabledAt: null }) },
        ...tx,
        $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaClient;
    };

    const expiredRes = await request(
      mount(
        createCouponsRouter(
          makePrisma({
            coupon: {
              id: COUPON_ID,
              code: 'EXP100',
              active: true,
              expiresAt: new Date('2020-01-01T00:00:00.000Z'),
              discountType: 'WALLET_CREDIT_PIASTRES',
              discountValue: 10000,
              maxRedemptions: 10,
              redeemedCount: 0,
            },
            redemption: null,
            existingCredit: null,
          }),
        ),
      ),
    )
      .post('/api/coupons/redeem-wallet')
      .send({ code: 'EXP100' });
    expect([400, 409]).toContain(expiredRes.status);

    const exhaustedRes = await request(
      mount(
        createCouponsRouter(
          makePrisma({
            coupon: {
              id: COUPON_ID,
              code: 'MAX100',
              active: true,
              expiresAt: new Date('2099-01-01T00:00:00.000Z'),
              discountType: 'WALLET_CREDIT_PIASTRES',
              discountValue: 10000,
              maxRedemptions: 1,
              redeemedCount: 1,
            },
            redemption: null,
            existingCredit: null,
          }),
        ),
      ),
    )
      .post('/api/coupons/redeem-wallet')
      .send({ code: 'MAX100' });
    expect([400, 409]).toContain(exhaustedRes.status);
    expect(ledgerCreate).not.toHaveBeenCalled();

    const retryRes = await request(
      mount(
        createCouponsRouter(
          makePrisma({
            coupon: {
              id: COUPON_ID,
              code: 'DONE100',
              active: false,
              expiresAt: new Date('2020-01-01T00:00:00.000Z'),
              discountType: 'WALLET_CREDIT_PIASTRES',
              discountValue: 10000,
              maxRedemptions: 1,
              redeemedCount: 1,
            },
            redemption: { id: 'red-1', couponId: COUPON_ID, studentId: STUDENT_ID, discountPiastres: 10000 },
            existingCredit: { id: 'ledger-existing', amountPiastres: 10000 },
          }),
        ),
      ),
    )
      .post('/api/coupons/redeem-wallet')
      .send({ code: 'DONE100' });
    expect(retryRes.status).toBe(409);
    expect(retryRes.body.error.code).toBe('COUPON_ALREADY_USED');
    expect(ledgerCreate).not.toHaveBeenCalled();
  });

  it('reviewEssaySubmission executes CAS updateMany FIRST and skips pass/audit on conflict', async () => {
    const passUpsert = vi.fn();
    const passDeleteMany = vi.fn();
    const auditCreate = vi.fn();
    const tx = {
      assessmentSubmission: {
        findFirst: vi.fn().mockResolvedValue({
          id: SUBMISSION_ID,
          studentId: STUDENT_ID,
          assessmentId: ASSESSMENT_ID,
          reviewVersion: 2,
          state: 'PENDING_REVIEW',
          result: {},
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          version: { version: 1 },
          student: { displayName: 'Student', email: 's@example.com' },
          reviewClaimedBy: null,
          assessment: { lesson: { section: { courseId: 'c1' } } },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ displayName: 'Admin' }) },
      assessmentPass: { upsert: passUpsert, deleteMany: passDeleteMany },
      auditEvent: { create: auditCreate },
    };
    const prisma = {
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    await expect(
      reviewEssaySubmission(prisma, ADMIN_ID, ASSESSMENT_ID, SUBMISSION_ID, {
        decision: 'CORRECT',
        expectedVersion: 2,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'REVIEW_CONFLICT' });

    expect(passUpsert).not.toHaveBeenCalled();
    expect(passDeleteMany).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('reviewEssaySubmission happy path executes CAS updateMany before pass upsert and audit', async () => {
    const order: string[] = [];
    const tx = {
      assessmentSubmission: {
        findFirst: vi.fn().mockResolvedValue({
          id: SUBMISSION_ID,
          studentId: STUDENT_ID,
          assessmentId: ASSESSMENT_ID,
          reviewVersion: 2,
          state: 'PENDING_REVIEW',
          result: {},
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          version: { version: 1 },
          student: { displayName: 'Student', email: 's@example.com' },
          reviewClaimedBy: null,
          assessment: { lesson: { section: { courseId: COURSE_ID } } },
        }),
        updateMany: vi.fn().mockImplementation(async () => {
          order.push('submission.updateMany');
          return { count: 1 };
        }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: SUBMISSION_ID,
          studentId: STUDENT_ID,
          state: 'CORRECT',
          reviewVersion: 3,
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          reviewClaimedBy: null,
          answers: {},
          result: {},
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          student: { displayName: 'Student', email: 's@example.com' },
          version: { version: 1 },
        }),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ displayName: 'Admin' }) },
      assessmentPass: {
        upsert: vi.fn().mockImplementation(async () => {
          order.push('pass.upsert');
          return {};
        }),
        deleteMany: vi.fn(),
      },
      auditEvent: {
        create: vi.fn().mockImplementation(async () => {
          order.push('audit.create');
          return {};
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    await reviewEssaySubmission(prisma, ADMIN_ID, ASSESSMENT_ID, SUBMISSION_ID, {
      decision: 'CORRECT',
      expectedVersion: 2,
    });

    expect(order).toEqual(['submission.updateMany', 'pass.upsert', 'audit.create']);
  });

  it('announcements rejects invalid or non-string audience and missing courseId with 400; omitted audience defaults to ALL', async () => {
    const userFindMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      user: { findMany: userFindMany },
      course: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaClient;
    const app = mount(createAnnouncementsRouter(prisma));

    const badAudience = await request(app).post('/api/admin/ops/announcements').send({
      titleAr: 'عنوان',
      titleEn: 'Title',
      bodyAr: 'رسالة',
      bodyEn: 'Body',
      audience: 'TYPO_GRADE',
    });
    expect(badAudience.status).toBe(400);

    const numAudience = await request(app).post('/api/admin/ops/announcements').send({
      titleAr: 'عنوان',
      titleEn: 'Title',
      bodyAr: 'رسالة',
      bodyEn: 'Body',
      audience: 123,
    });
    expect(numAudience.status).toBe(400);

    const nullAudience = await request(app).post('/api/admin/ops/announcements').send({
      titleAr: 'عنوان',
      titleEn: 'Title',
      bodyAr: 'رسالة',
      bodyEn: 'Body',
      audience: null,
    });
    expect(nullAudience.status).toBe(400);

    const missingCourse = await request(app).post('/api/admin/ops/announcements').send({
      titleAr: 'عنوان',
      titleEn: 'Title',
      bodyAr: 'رسالة',
      bodyEn: 'Body',
      audience: 'COURSE',
    });
    expect(missingCourse.status).toBe(400);
    expect(userFindMany).not.toHaveBeenCalled();

    const omittedAudience = await request(app).post('/api/admin/ops/announcements').send({
      titleAr: 'عنوان',
      titleEn: 'Title',
      bodyAr: 'رسالة',
      bodyEn: 'Body',
    });
    expect(omittedAudience.status).toBe(200);
    expect(userFindMany).toHaveBeenCalledTimes(1);
  });

  it('free-preview routes exclude retired media and historical courses and filter historical: false', async () => {
    const courseFindFirst = vi.fn().mockResolvedValue({
      id: 'c1',
      sections: [
        {
          lessons: [
            {
              id: 'l-retired',
              titleAr: 'درس قديم',
              titleEn: 'Old lesson',
              media: { status: 'READY', durationSeconds: 60, assetId: 'vid-1', retiredAt: new Date() },
            },
            {
              id: 'l-ok',
              titleAr: 'درس متاح',
              titleEn: 'Live lesson',
              media: { status: 'READY', durationSeconds: 60, assetId: 'vid-2', retiredAt: null },
            },
          ],
        },
      ],
    });
    const lessonFindUnique = vi
      .fn()
      .mockResolvedValueOnce({
        isFreePreview: true,
        section: { course: { status: 'PUBLISHED', deletionRequestedAt: null, historical: false } },
        media: { status: 'READY', assetId: 'vid-1', retiredAt: new Date() },
      })
      .mockResolvedValueOnce({
        isFreePreview: true,
        section: { course: { status: 'PUBLISHED', deletionRequestedAt: null, historical: true } },
        media: { status: 'READY', assetId: 'vid-2', retiredAt: null },
      });
    const prisma = {
      course: { findFirst: courseFindFirst },
      lesson: { findUnique: lessonFindUnique },
    } as unknown as PrismaClient;

    const app = mount(createPreviewRouter(prisma, { presign: () => 'https://signed.example/video' } as never));

    const listRes = await request(app).get('/api/catalog/courses/demo/preview');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.previews).toHaveLength(1);
    expect(listRes.body.data.previews[0].lessonId).toBe('l-ok');
    expect(courseFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ historical: false }),
      }),
    );

    const retiredRes = await request(app).get('/api/catalog/preview-video/l-retired');
    expect(retiredRes.status).toBe(404);

    const historicalRes = await request(app).get('/api/catalog/preview-video/l-historical');
    expect(historicalRes.status).toBe(404);
  });

  it('content routes enforce lock, deletion guard, ensureMutable, and historical rejection', async () => {
    const lessonUpdate = vi.fn();
    const assessmentCreate = vi.fn();
    const prisma = {
      lesson: {
        findUnique: vi.fn().mockResolvedValue({
          id: LESSON_ID,
          section: { courseId: COURSE_ID, course: { historical: false, deletionRequestedAt: null } },
        }),
        update: lessonUpdate,
      },
      course: {
        findUnique: (() => {
          const queue = [
            {
              id: COURSE_ID,
              status: 'PUBLISHED',
              historical: false,
              deletionRequestedAt: new Date(),
            },
            {
              id: COURSE_ID,
              status: 'ARCHIVED',
              historical: false,
              deletionRequestedAt: null,
            },
            {
              id: COURSE_ID,
              status: 'ARCHIVED',
              historical: true,
              deletionRequestedAt: null,
            },
          ];
          return vi.fn(async (args?: { select?: { revisionOwnerId?: boolean } }) =>
            args?.select?.revisionOwnerId ? { revisionOwnerId: null } : (queue.shift() ?? null),
          );
        })(),
      },
      assessment: {
        findUnique: vi.fn().mockResolvedValue({
          id: ASSESSMENT_ID,
          lessonId: LESSON_ID,
          kind: 'QUIZ',
          required: false,
          content: {},
          lesson: { section: { courseId: COURSE_ID } },
        }),
        create: assessmentCreate,
      },
      auditEvent: { create: vi.fn() },
    } as unknown as PrismaClient;

    const app = mount(createContentRouter(prisma));

    const deletionPendingRes = await request(app)
      .patch(`/api/admin/ops/lessons/${LESSON_ID}/preview`)
      .send({ isFreePreview: true });
    expect(deletionPendingRes.status).toBe(409);
    expect(deletionPendingRes.body.error.code).toBe('DELETION_PENDING');

    const archivedRes = await request(app)
      .patch(`/api/admin/ops/lessons/${LESSON_ID}/preview`)
      .send({ isFreePreview: true });
    expect(archivedRes.status).toBe(409);

    const historicalCloneRes = await request(app)
      .post(`/api/admin/ops/assessments/${ASSESSMENT_ID}/clone`)
      .send({});
    expect(historicalCloneRes.status).toBe(404);

    expect(lessonUpdate).not.toHaveBeenCalled();
    expect(assessmentCreate).not.toHaveBeenCalled();
    expect(withEntityLocksSpy).toHaveBeenCalledWith([`course:${COURSE_ID}`], expect.any(Function));
  });

  it('enrollment grant-access locks sub:${studentId}:${courseId} and rechecks course status inside lock', async () => {
    const subCreate = vi.fn();
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: STUDENT_ID, role: 'STUDENT' }) },
      course: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            id: COURSE_ID,
            titleAr: 'كورس',
            status: 'PUBLISHED',
            historical: false,
            deletionRequestedAt: null,
          })
          .mockResolvedValueOnce({
            id: COURSE_ID,
            titleAr: 'كورس',
            status: 'ARCHIVED',
            historical: false,
            deletionRequestedAt: null,
          }),
      },
      subscription: { findFirst: vi.fn(), create: subCreate },
      auditEvent: { create: vi.fn() },
    } as unknown as PrismaClient;

    const app = mount(createEnrollmentRouter(prisma));

    const res = await request(app)
      .post(`/api/admin/ops/students/${STUDENT_ID}/grant-access`)
      .send({ courseId: COURSE_ID, reason: 'Manual grant', days: 30 });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COURSE_NOT_GRANTABLE');
    expect(withEntityLocksSpy).toHaveBeenCalledWith(
      [`user:${STUDENT_ID}`, `wallet:${STUDENT_ID}`, `course:${COURSE_ID}`, `sub:${STUDENT_ID}:${COURSE_ID}`],
      expect.any(Function),
    );
    expect(subCreate).not.toHaveBeenCalled();
  });

  it('cleanupUnusedCover skips referenced covers, deletes unreferenced covers, and returns false on delete error', async () => {
    const deleteManyRef = vi.fn();
    const refPrisma = {
      course: { count: vi.fn().mockResolvedValue(1) },
      coursePackage: { count: vi.fn().mockResolvedValue(0) },
      courseCover: { findUnique: vi.fn(), deleteMany: deleteManyRef },
    } as unknown as PrismaClient;
    expect(await cleanupUnusedCover(refPrisma, 'cov-1')).toBe(false);
    expect(deleteManyRef).not.toHaveBeenCalled();

    const pkgRefPrisma = {
      course: { count: vi.fn().mockResolvedValue(0) },
      coursePackage: { count: vi.fn().mockResolvedValue(1) },
      courseCover: { findUnique: vi.fn(), deleteMany: deleteManyRef },
    } as unknown as PrismaClient;
    expect(await cleanupUnusedCover(pkgRefPrisma, 'cov-2')).toBe(false);
    expect(deleteManyRef).not.toHaveBeenCalled();

    const deleteManyOk = vi.fn().mockResolvedValue({ count: 1 });
    const okPrisma = {
      course: { count: vi.fn().mockResolvedValue(0) },
      coursePackage: { count: vi.fn().mockResolvedValue(0) },
      courseCover: { findUnique: vi.fn().mockResolvedValue({ storageKey: null }), deleteMany: deleteManyOk },
    } as unknown as PrismaClient;
    expect(await cleanupUnusedCover(okPrisma, 'cov-3')).toBe(true);
    expect(deleteManyOk).toHaveBeenCalledWith({ where: { id: 'cov-3' } });

    const errPrisma = {
      course: { count: vi.fn().mockResolvedValue(0) },
      coursePackage: { count: vi.fn().mockResolvedValue(0) },
      courseCover: {
        findUnique: vi.fn().mockResolvedValue({ storageKey: null }),
        deleteMany: vi.fn().mockRejectedValue(new Error('DB failure')),
      },
    } as unknown as PrismaClient;
    expect(await cleanupUnusedCover(errPrisma, 'cov-4')).toBe(false);
  });
});
