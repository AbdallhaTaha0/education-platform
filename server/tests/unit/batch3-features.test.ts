import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createPublicParentReportRouter, hashParentReportToken, mountParentReportShareAdminRoutes } from '../../src/modules/parent-reports/share.js';
import { scanExpiringSoon } from '../../src/modules/notifications/producers.js';
import { createAtRiskRouter } from '../../src/modules/platform-ops/at-risk.js';
import { content as parseContent, publicContent } from '../../src/modules/assessments/contracts.js';
import { gradeChoices } from '../../src/modules/assessments/availability.js';
import { createLessonNote, deleteLessonNote, MAX_NOTES_PER_LESSON, setLessonBookmark } from '../../src/modules/learning/notes/service.js';
import { studentAssessment, submitAssessment } from '../../src/modules/assessments/service.js';
import { createReferralsRouter, grantReferralRewardIfEligible, REFERRAL_REWARD_PIASTRES } from '../../src/modules/platform-ops/referrals.js';
import { createWalletAdminRouter } from '../../src/modules/wallet/routes/admin.js';

const { withEntityLocksSpy } = vi.hoisted(() => ({
  withEntityLocksSpy: vi.fn(
    async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) =>
      fn(new AbortController().signal),
  ),
}));

vi.mock('../../src/infra/locks-do.js', () => ({
  withEntityLocks: withEntityLocksSpy,
}));

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const REFERRER_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const COURSE_ID = '44444444-4444-4444-8444-444444444444';
const LESSON_ID = '55555555-5555-4555-8555-555555555555';
const LINK_ID = '66666666-6666-4666-8666-666666666666';

vi.mock('../../src/modules/identity/middleware.js', () => ({
  rateLimit: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    const asAdmin = req.headers['x-test-role'] === 'ADMIN';
    (req as express.Request & { auth?: unknown }).auth = {
      userId: asAdmin ? ADMIN_ID : STUDENT_ID,
      role: asAdmin ? 'ADMIN' : 'STUDENT',
      isSuperAdmin: asAdmin,
      permissions: [],
      sessionId: 'sess-1',
      user: {
        id: asAdmin ? ADMIN_ID : STUDENT_ID,
        role: asAdmin ? 'ADMIN' : 'STUDENT',
        isSuperAdmin: asAdmin,
        adminPreset: asAdmin ? 'SUPER_ADMIN' : null,
        adminTitle: null,
        permissions: [],
        email: asAdmin ? 'admin@example.com' : 's@example.com',
        phone: '+201000000001',
        displayName: asAdmin ? 'Admin' : 'Student',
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

function mount(router: express.Router, base = '/api') {
  const app = express();
  app.use(express.json());
  app.use(base, router);
  app.use(
    (
      err: { status?: number; code?: string; message?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.status ?? 500).json({
        error: { code: err.code ?? 'INTERNAL', message: err.message ?? 'Error' },
      });
    },
  );
  return app;
}

describe('Batch 3 high-ROI features', () => {
  beforeEach(() => {
    withEntityLocksSpy.mockClear();
  });

  it('#1 ParentReportToken: creates hashed token, serves sanitized public report, rejects revoked/expired', async () => {
    const tokens = new Map<
      string,
      { id: string; studentId: string; tokenHash: string; label: string | null; expiresAt: Date; revokedAt: Date | null }
    >();
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: STUDENT_ID, role: 'STUDENT' }),
      },
      parentReportToken: {
        create: vi.fn().mockImplementation(async ({ data }) => {
          const row = { id: LINK_ID, ...data, revokedAt: null, lastAccessedAt: null, createdAt: new Date() };
          tokens.set(row.tokenHash, row);
          return { id: row.id, label: row.label, expiresAt: row.expiresAt, createdAt: row.createdAt };
        }),
        findUnique: vi.fn().mockImplementation(async ({ where }) => {
          const row = tokens.get(where.tokenHash);
          if (!row) return null;
          return {
            ...row,
            student: {
              displayName: 'Youssef',
              studentProfile: { schoolYear: 'SECONDARY_1' },
            },
          };
        }),
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockImplementation(async ({ where, data }) => {
          let count = 0;
          for (const row of tokens.values()) {
            if (row.id === where.id && row.studentId === where.studentId && row.revokedAt === null) {
              row.revokedAt = data.revokedAt;
              count++;
            }
          }
          return { count };
        }),
      },
      subscription: { findMany: vi.fn().mockResolvedValue([]) },
      lessonProgress: { findMany: vi.fn().mockResolvedValue([]) },
      m10VideoViewSession: { findMany: vi.fn().mockResolvedValue([]) },
      assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
      assessmentSubmission: { findMany: vi.fn().mockResolvedValue([]) },
      course: { findMany: vi.fn().mockResolvedValue([]) },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    } as unknown as PrismaClient;

    const adminRouter = express.Router();
    mountParentReportShareAdminRoutes(adminRouter, prisma);
    const adminApp = mount(adminRouter, '/api/admin');
    const pubApp = mount(createPublicParentReportRouter(prisma), '/api/public');

    const createRes = await request(adminApp)
      .post(`/api/admin/students/${STUDENT_ID}/parent-report-links`)
      .set('x-test-role', 'ADMIN')
      .send({ expiresInDays: 30, label: 'Parent' });
    expect(createRes.status).toBe(201);
    const rawToken = createRes.body.data.token as string;
    expect(tokens.has(hashParentReportToken(rawToken))).toBe(true);
    expect(tokens.has(rawToken)).toBe(false);

    const readRes = await request(pubApp).get(`/api/public/parent-reports/${rawToken}`);
    expect(readRes.status).toBe(200);
    expect(readRes.headers['cache-control']).toBe('no-store');
    expect(readRes.body.data.student).toEqual({ displayName: 'Youssef', schoolYear: 'SECONDARY_1' });
    expect(readRes.body.data.student.email).toBeUndefined();
    expect(readRes.body.data.student.phone).toBeUndefined();

    const revokeRes = await request(adminApp)
      .delete(`/api/admin/students/${STUDENT_ID}/parent-report-links/${LINK_ID}`)
      .set('x-test-role', 'ADMIN');
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await request(pubApp).get(`/api/public/parent-reports/${rawToken}`);
    expect(afterRevoke.status).toBe(404);

    // Expired token -> 404
    const expiredRaw = 'expired-token-value-1234567890-abcdef1234';
    tokens.set(hashParentReportToken(expiredRaw), {
      id: 'exp-link',
      studentId: STUDENT_ID,
      tokenHash: hashParentReportToken(expiredRaw),
      label: 'Expired',
      expiresAt: new Date(Date.now() - 60_000),
      revokedAt: null,
    });
    const expiredRes = await request(pubApp).get(`/api/public/parent-reports/${expiredRaw}`);
    expect(expiredRes.status).toBe(404);
  });

  it('#2 scanExpiringSoon creates idempotent 24h and 72h events and skips renewed subs', async () => {
    const nowMs = Date.parse('2026-12-21T12:00:00.000Z');
    const events = new Set<string>();
    const createFn = vi.fn().mockImplementation(async ({ data }) => {
      events.add(data.eventKey);
      return { id: data.eventKey };
    });
    const prisma = {
      subscription: {
        findMany: vi.fn().mockResolvedValue([
          { studentId: STUDENT_ID, courseId: COURSE_ID, expiresAt: new Date(nowMs + 12 * 3_600_000) },
          { studentId: 's-72', courseId: COURSE_ID, expiresAt: new Date(nowMs + 48 * 3_600_000) },
          { studentId: 's-renewed', courseId: COURSE_ID, expiresAt: new Date(nowMs + 10 * 3_600_000) },
        ]),
        count: vi.fn().mockImplementation(async ({ where }) => (where.studentId === 's-renewed' ? 1 : 0)),
      },
      notificationEvent: {
        findUnique: vi.fn().mockImplementation(async ({ where }) => (events.has(where.eventKey) ? { id: 'x' } : null)),
        create: createFn,
      },
    } as unknown as PrismaClient;

    const first = await scanExpiringSoon(prisma, () => nowMs);
    const second = await scanExpiringSoon(prisma, () => nowMs);

    expect(first).toBe(2);
    expect(second).toBe(0);
    expect([...events].some((k) => k.startsWith(`expiring-24h:${STUDENT_ID}:`))).toBe(true);
    expect([...events].some((k) => k.startsWith('expiring-72h:s-72:'))).toBe(true);
  });

  it('#3 at-risk radar flags inactive paid students with WhatsApp link and skips active ones', async () => {
    const now = Date.now();
    const prisma = {
      subscription: {
        findMany: vi.fn().mockResolvedValue([
          {
            studentId: 'inactive-s',
            courseId: COURSE_ID,
            startsAt: new Date(now - 20 * 86_400_000),
            expiresAt: new Date(now + 10 * 86_400_000),
            student: {
              id: 'inactive-s',
              displayName: 'Omar',
              email: 'o@example.com',
              phone: null,
              studentProfile: { schoolYear: 'SECONDARY_1', parentPhone: '01012345678' },
            },
          },
          {
            studentId: 'active-s',
            courseId: COURSE_ID,
            startsAt: new Date(now - 20 * 86_400_000),
            expiresAt: new Date(now + 10 * 86_400_000),
            student: {
              id: 'active-s',
              displayName: 'Ali',
              email: 'a@example.com',
              phone: null,
              studentProfile: { schoolYear: 'SECONDARY_1', parentPhone: null },
            },
          },
        ]),
      },
      course: {
        findMany: vi.fn().mockResolvedValue([{ id: COURSE_ID, titleAr: 'فيزياء 1', titleEn: 'Physics 1' }]),
      },
      m10VideoViewSession: {
        findMany: vi.fn().mockResolvedValue([
          { studentId: 'active-s', courseId: COURSE_ID, startedAt: new Date(now - 86_400_000) },
        ]),
      },
      assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
      assessmentSubmission: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient;

    const res = await request(mount(createAtRiskRouter(prisma)))
      .get('/api/admin/ops/at-risk-students?inactiveDays=7')
      .set('x-test-role', 'ADMIN');
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].displayName).toBe('Omar');
    expect(res.body.data.items[0].whatsappUrl).toContain('https://wa.me/201012345678');
  });

  it('#4 timed exam contracts validate options, strip explanations in publicContent, and gradeChoices returns scorePercent', () => {
    const parsed = parseContent({
      titleAr: 'امتحان سريع',
      titleEn: 'Quick Exam',
      instructionsAr: 'أجب عن الأسئلة',
      instructionsEn: 'Answer all questions',
      timeLimitMinutes: 30,
      shuffleQuestions: true,
      showExplanations: true,
      questions: [
        {
          id: 'q1',
          type: 'CHOICE',
          titleAr: 'س1',
          titleEn: 'Q1',
          choices: [
            { id: 'a', textAr: 'أ', textEn: 'A' },
            { id: 'b', textAr: 'ب', textEn: 'B' },
          ],
          correctChoiceId: 'a',
          explanationAr: 'لأن أ صحيحة',
          explanationEn: 'Because A is correct',
        },
        {
          id: 'q2',
          type: 'CHOICE',
          titleAr: 'س2',
          titleEn: 'Q2',
          choices: [
            { id: 'a', textAr: 'أ', textEn: 'A' },
            { id: 'b', textAr: 'ب', textEn: 'B' },
          ],
          correctChoiceId: 'b',
        },
      ],
    });
    expect(parsed.timeLimitMinutes).toBe(30);
    const pub = publicContent(parsed);
    expect((pub.questions[0] as unknown as Record<string, unknown>)['explanationAr']).toBeUndefined();
    expect(pub.timeLimitMinutes).toBe(30);

    const graded = gradeChoices(parsed, [
      { questionId: 'q1', choiceId: 'a' },
      { questionId: 'q2', choiceId: 'a' },
    ]);
    expect(graded.correct).toBe(false);
    expect(graded.scorePercent).toBe(50);
    expect(graded.questions[0]?.explanationAr).toBe('لأن أ صحيحة');
  });

  it('#5 lesson notes enforces 50-note cap, deletes own notes, and toggles bookmarks', async () => {
    const prisma = {
      lessonNote: {
        count: vi.fn().mockResolvedValueOnce(MAX_NOTES_PER_LESSON).mockResolvedValueOnce(1),
        create: vi.fn().mockResolvedValue({
          id: 'n1',
          timestampSeconds: 90,
          body: 'Review this formula',
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      lessonBookmark: {
        upsert: vi.fn().mockResolvedValue({}),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    } as unknown as PrismaClient;

    await expect(
      createLessonNote(prisma, STUDENT_ID, LESSON_ID, { timestampSeconds: 10, body: 'too many' }),
    ).rejects.toMatchObject({ status: 409, code: 'NOTE_LIMIT_REACHED' });

    const created = await createLessonNote(prisma, STUDENT_ID, LESSON_ID, {
      timestampSeconds: 90,
      body: 'Review this formula',
    });
    expect(created.id).toBe('n1');
    expect(await deleteLessonNote(prisma, STUDENT_ID, LESSON_ID, 'n1')).toEqual({ deleted: true, id: 'n1' });
    expect(await setLessonBookmark(prisma, STUDENT_ID, LESSON_ID, true)).toEqual({ bookmarked: true });
    expect(await setLessonBookmark(prisma, STUDENT_ID, LESSON_ID, false)).toEqual({ bookmarked: false });
  });

  it('#6 referrals blocks self-referral, locks claim, maps P2002->409, and resumes credit-first reward safely', async () => {
    const ledgerEntries = new Map<string, { id: string }>();
    let failSecondEntry = true;
    const rewardState = {
      id: 'rew-1',
      referrerId: REFERRER_ID,
      status: 'PENDING',
      code: 'FAYQ-FRIEND',
    };
    const prisma = {
      referralCode: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ studentId: STUDENT_ID, code: 'FAYQ-SELF01' })
          .mockResolvedValueOnce({ studentId: REFERRER_ID, code: 'FAYQ-FRIEND' }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT', disabledAt: null }),
      },
      referralReward: {
        findUnique: vi.fn().mockImplementation(async () => ({ ...rewardState })),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockRejectedValue({ code: 'P2002' }),
        updateMany: vi.fn().mockImplementation(async ({ data }) => {
          if (rewardState.status !== 'PENDING') return { count: 0 };
          rewardState.status = data.status;
          return { count: 1 };
        }),
      },
      purchase: { count: vi.fn().mockResolvedValue(0) },
      packagePurchase: { count: vi.fn().mockResolvedValue(0) },
      wallet: {
        findUnique: vi.fn().mockImplementation(async ({ where }) => ({
          id: where.userId === REFERRER_ID ? 'w-ref' : 'w-stu',
          balancePiastres: 0,
        })),
      },
      walletLedgerEntry: {
        findUnique: vi.fn().mockImplementation(async ({ where }) => ledgerEntries.get(where.refType_refId.refId) ?? null),
        create: vi.fn().mockImplementation(async ({ data }) => {
          if (failSecondEntry && data.refId === 'rew-1:referred') {
            failSecondEntry = false;
            throw new Error('D1 transient failure');
          }
          const row = { id: `le-${ledgerEntries.size + 1}` };
          ledgerEntries.set(data.refId, row);
          return row;
        }),
        delete: vi.fn().mockResolvedValue({}),
      },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
      $executeRaw: vi.fn().mockResolvedValue(1),
      $transaction: vi.fn(),
    } as unknown as PrismaClient;
    (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
      async (fn: (tx: PrismaClient) => Promise<unknown>) => fn(prisma),
    );

    const app = mount(createReferralsRouter(prisma));
    const selfRes = await request(app).post('/api/referrals/claim').send({ code: 'FAYQ-SELF01' });
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.error.code).toBe('SELF_REFERRAL');

    // Race P2002 on claim -> 409 (and acquires referral:<studentId> lock)
    (prisma.referralReward.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const raceRes = await request(app).post('/api/referrals/claim').send({ code: 'FAYQ-FRIEND' });
    expect(raceRes.status).toBe(409);
    expect(raceRes.body.error.code).toBe('REFERRAL_ALREADY_CLAIMED');
    expect(withEntityLocksSpy).toHaveBeenCalledWith([`referral:${STUDENT_ID}`], expect.any(Function));

    // Below minimum purchase -> false
    expect(await grantReferralRewardIfEligible(prisma, STUDENT_ID, 'p-small', 1000)).toBe(false);

    // Crash-resume: first call credits referrer, fails on referred -> stays PENDING!
    await expect(grantReferralRewardIfEligible(prisma, STUDENT_ID, 'p-1', 10000)).rejects.toThrow('D1 transient failure');
    expect(rewardState.status).toBe('PENDING');
    expect(ledgerEntries.has('rew-1:referrer')).toBe(true);
    expect(ledgerEntries.has('rew-1:referred')).toBe(false);

    // Retry skips referrer, credits referred, marks REWARDED
    expect(await grantReferralRewardIfEligible(prisma, STUDENT_ID, 'p-1', 10000)).toBe(true);
    expect(rewardState.status).toBe('REWARDED');
    expect(ledgerEntries.has('rew-1:referred')).toBe(true);
    expect(prisma.walletLedgerEntry.create).toHaveBeenCalledTimes(3); // 1 ok + 1 fail + 1 retry

    // Third call is no-op
    expect(await grantReferralRewardIfEligible(prisma, STUDENT_ID, 'p-1', 10000)).toBe(false);
    expect(REFERRAL_REWARD_PIASTRES).toBe(2500);
  });

  it('#4b timed exam enforces ASSESSMENT_TIME_EXPIRED and shuffleQuestions is deterministic per student', async () => {
    const assessmentContent = {
      titleAr: 'اختبار',
      titleEn: 'Exam',
      instructionsAr: 'تعليمات',
      instructionsEn: 'Instructions',
      timeLimitMinutes: 10,
      shuffleQuestions: true,
      questions: [
        { id: 'q1', type: 'CHOICE', titleAr: '1', titleEn: '1', choices: [{ id: 'a', textAr: 'أ', textEn: 'A' }, { id: 'b', textAr: 'ب', textEn: 'B' }], correctChoiceId: 'a' },
        { id: 'q2', type: 'CHOICE', titleAr: '2', titleEn: '2', choices: [{ id: 'a', textAr: 'أ', textEn: 'A' }, { id: 'b', textAr: 'ب', textEn: 'B' }], correctChoiceId: 'a' },
        { id: 'q3', type: 'CHOICE', titleAr: '3', titleEn: '3', choices: [{ id: 'a', textAr: 'أ', textEn: 'A' }, { id: 'b', textAr: 'ب', textEn: 'B' }], correctChoiceId: 'a' },
      ],
    };
    const startedAt = new Date(Date.parse('2026-12-21T10:00:00.000Z'));
    const lateNow = startedAt.getTime() + 12 * 60_000; // 12m > 10m + 1m grace
    const db = {
      course: {
        findUnique: vi.fn().mockResolvedValue({
          id: COURSE_ID,
          slug: 'demo-course',
          titleAr: 'كورس',
          titleEn: 'Course',
          status: 'PUBLISHED',
          historical: false,
          deletionRequestedAt: null,
        }),
      },
      courseSection: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      assessment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'a-1',
          lessonId: LESSON_ID,
          kind: 'QUIZ',
          required: false,
          status: 'PUBLISHED',
          version: 1,
          lesson: { section: { courseId: COURSE_ID } },
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      subscription: {
        findFirst: vi.fn().mockResolvedValue({ id: 'sub-1', startsAt: new Date(0), expiresAt: null }),
        findMany: vi.fn().mockResolvedValue([{ courseId: COURSE_ID, startsAt: new Date(0), expiresAt: null }]),
      },
      lesson: {
        findUnique: vi.fn().mockResolvedValue({
          id: LESSON_ID,
          position: 0,
          section: { courseId: COURSE_ID, position: 0 },
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      preservedLessonUnlock: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      assessmentVersion: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'v-1', version: 1, content: assessmentContent }),
        findUnique: vi.fn().mockResolvedValue({ id: 'v-1', version: 1, content: assessmentContent }),
      },
      assessmentPass: { findUnique: vi.fn().mockResolvedValue(null) },
      assessmentDraft: {
        findUnique: vi.fn().mockResolvedValue({ startedAt, content: [], revision: 1 }),
        upsert: vi.fn().mockResolvedValue({ startedAt, content: [], revision: 1 }),
      },
      assessmentSubmission: {
        findFirst: vi.fn().mockResolvedValue(null),
        findUnique: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn(),
      },
      $transaction: vi.fn(),
    } as unknown as PrismaClient;
    (db as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
      async (fn: (tx: PrismaClient) => Promise<unknown>) => fn(db),
    );

    const view1 = await studentAssessment(db, STUDENT_ID, 'a-1', startedAt.getTime());
    const view2 = await studentAssessment(db, STUDENT_ID, 'a-1', startedAt.getTime());
    expect(view1.content.questions.map((q) => q.id)).toEqual(view2.content.questions.map((q) => q.id));

    await expect(
      submitAssessment(
        db,
        STUDENT_ID,
        'a-1',
        {
          idempotencyKey: 'submit-late-0001',
          version: 1,
          answers: [
            { questionId: 'q1', choiceId: 'a' },
            { questionId: 'q2', choiceId: 'a' },
            { questionId: 'q3', choiceId: 'a' },
          ],
        },
        lateNow,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'ASSESSMENT_TIME_EXPIRED' });
    expect(db.assessmentSubmission.create).not.toHaveBeenCalled();
  });

  it('#7 admin wallet adjust credits, replays idempotently, and rejects debit below zero with 402', async () => {
    const ledger = new Map<string, { id: string; walletId: string; entryType: string; amountPiastres: number }>();
    let balance = 1000;
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: STUDENT_ID, role: 'STUDENT' }) },
      wallet: {
        findUnique: vi.fn().mockImplementation(async () => ({ id: 'w-1', balancePiastres: balance })),
      },
      walletLedgerEntry: {
        findUnique: vi.fn().mockImplementation(async ({ where }) => ledger.get(where.refType_refId.refId) ?? null),
        create: vi.fn().mockImplementation(async ({ data }) => {
          const row = { id: `le-${ledger.size + 1}`, ...data };
          ledger.set(data.refId, row);
          return { id: row.id };
        }),
        delete: vi.fn().mockImplementation(async ({ where }) => {
          for (const [k, v] of ledger.entries()) if (v.id === where.id) ledger.delete(k);
        }),
      },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
      $executeRaw: vi.fn().mockImplementation(async (sql: { values?: unknown[] }) => {
        const delta = Number(sql.values?.[0] ?? 0);
        if (balance + delta < 0) return 0;
        balance += delta;
        return 1;
      }),
    };
    const prisma = {
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const app = mount(
      createWalletAdminRouter({
        prisma,
        config: { paymentChannels: {} } as never,
      }),
      '/api/admin',
    );

    const creditRes = await request(app)
      .post(`/api/admin/wallets/${STUDENT_ID}/adjust`)
      .set('x-test-role', 'ADMIN')
      .send({ direction: 'CREDIT', amountPiastres: 500, reason: 'Manual refund', idempotencyKey: 'adj-key-0001' });
    expect(creditRes.status).toBe(201);
    expect(creditRes.body.data.balancePiastres).toBe(1500);
    expect(creditRes.body.data.replayed).toBe(false);

    const replayRes = await request(app)
      .post(`/api/admin/wallets/${STUDENT_ID}/adjust`)
      .set('x-test-role', 'ADMIN')
      .send({ direction: 'CREDIT', amountPiastres: 500, reason: 'Manual refund', idempotencyKey: 'adj-key-0001' });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.replayed).toBe(true);
    expect(balance).toBe(1500);

    const overDebitRes = await request(app)
      .post(`/api/admin/wallets/${STUDENT_ID}/adjust`)
      .set('x-test-role', 'ADMIN')
      .send({ direction: 'DEBIT', amountPiastres: 5000, reason: 'Too large debit', idempotencyKey: 'adj-key-0002' });
    expect(overDebitRes.status).toBe(402);
    expect(balance).toBe(1500);

    const conflictRes = await request(app)
      .post(`/api/admin/wallets/${STUDENT_ID}/adjust`)
      .set('x-test-role', 'ADMIN')
      .send({ direction: 'CREDIT', amountPiastres: 999, reason: 'Wrong replay amount', idempotencyKey: 'adj-key-0001' });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(withEntityLocksSpy).toHaveBeenCalledWith([`wallet:${STUDENT_ID}`], expect.any(Function));
  });
});
