import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashPassword } from '../../src/modules/identity/password.js';
import { login } from '../../src/modules/identity/service.js';
import type { IdentityContext } from '../../src/modules/identity/service.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { setLessonBookmark } from '../../src/modules/learning/notes/service.js';
import { renewPlaybackToken } from '../../src/modules/learning/playback/service.js';
import { purchaseComprehensiveExam } from '../../src/modules/exams/purchase.js';
import { deterministicPurchaseId } from '../../src/modules/wallet/purchase/service.js';
import { startExamAttempt, submitExamAttempt } from '../../src/modules/exams/service.js';
import { submitRecharge } from '../../src/modules/wallet/recharge/service.js';

const mockWithEntityLocks = vi.hoisted(() =>
  vi.fn(async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) => {
    const controller = new AbortController();
    return fn(controller.signal);
  }),
);

vi.mock('../../src/infra/locks-do.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/infra/locks-do.js')>();
  return {
    ...actual,
    withEntityLocks: mockWithEntityLocks,
  };
});

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const EXAM_ID = '22222222-2222-4222-8222-222222222222';
const LESSON_ID = '33333333-3333-4333-8333-333333333333';
const WALLET_ID = '44444444-4444-4444-8444-444444444444';
const ATTEMPT_1_ID = '55555555-5555-4555-8555-555555555555';
const ATTEMPT_2_ID = '66666666-6666-4666-8666-666666666666';
const VERSION_ID = '77777777-7777-4777-8777-777777777777';

describe('user / student concurrency & critical-section hardening', () => {
  beforeEach(() => {
    mockWithEntityLocks.mockImplementation(
      async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) => {
        const controller = new AbortController();
        return fn(controller.signal);
      },
    );
  });

  it('startExamAttempt finalizes an expired IN_PROGRESS attempt without re-entrant lock deadlock and creates attempt #2', async () => {
    const activeLocks = new Set<string>();
    mockWithEntityLocks.mockImplementation(
      async (keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) => {
        for (const k of keys) {
          if (activeLocks.has(k)) {
            throw new Error(`REENTRANT_DEADLOCK:${k}`);
          }
          activeLocks.add(k);
        }
        try {
          return await fn(new AbortController().signal);
        } finally {
          for (const k of keys) activeLocks.delete(k);
        }
      },
    );

    const nowMs = Date.UTC(2027, 0, 10, 12, 0, 0);
    const exam = {
      id: EXAM_ID,
      status: 'PUBLISHED',
      startsAt: new Date(nowMs - 3600_000),
      endsAt: new Date(nowMs + 3600_000),
      durationMinutes: 30,
      maxAttempts: 2,
      passingScorePercent: 50,
      accessMode: 'PUBLIC_FREE',
      resultsReleaseMode: 'IMMEDIATE',
      resultsReleaseAt: null,
      showCorrectAnswers: false,
      showExplanations: false,
      version: 1,
      pricePiastres: 0,
      shuffleQuestions: false,
      shuffleChoices: false,
      courseLinks: [],
      packageLinks: [],
      titleAr: 'اختبار',
      titleEn: 'Exam',
      descriptionAr: null,
      descriptionEn: null,
    };
    const version = {
      id: VERSION_ID,
      examId: EXAM_ID,
      version: 1,
      totalPoints: 10,
      content: {
        questions: [
          {
            id: 'q1',
            type: 'SINGLE_CHOICE',
            points: 10,
            promptAr: 'سؤال',
            promptEn: 'Question',
            choices: [
              { id: 'c1', textAr: 'أ', textEn: 'A' },
              { id: 'c2', textAr: 'ب', textEn: 'B' },
            ],
            correctChoiceId: 'c1',
          },
        ],
      },
    };
    const attempts = new Map<string, Record<string, unknown>>([
      [
        ATTEMPT_1_ID,
        {
          id: ATTEMPT_1_ID,
          examId: EXAM_ID,
          studentId: STUDENT_ID,
          versionId: VERSION_ID,
          attemptNumber: 1,
          state: 'IN_PROGRESS',
          startedAt: new Date(nowMs - 4000_000),
          effectiveDeadlineAt: new Date(nowMs - 120_000), // expired past grace
          answers: [],
          result: null,
          totalPoints: 10,
          earnedPoints: null,
          scorePercent: null,
          passed: null,
          autoSubmitted: false,
          tabSwitchCount: 0,
          exam,
          version,
        },
      ],
    ]);

    const db = {
      user: { findUnique: vi.fn(async () => ({ role: 'STUDENT', disabledAt: null })) },
      comprehensiveExam: { findUnique: vi.fn(async () => exam) },
      comprehensiveExamVersion: { findUnique: vi.fn(async () => version) },
      comprehensiveExamAttempt: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          for (const a of attempts.values()) {
            if (where.id && a.id !== where.id) continue;
            if (a.examId !== where.examId || a.studentId !== where.studentId) continue;
            if (where.state && a.state !== where.state) continue;
            return a;
          }
          return null;
        }),
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => attempts.get(where.id) ?? null),
        count: vi.fn(async () => attempts.size),
        updateMany: vi.fn(async ({ where, data }: { where: { id: string; state: string }; data: Record<string, unknown> }) => {
          const a = attempts.get(where.id);
          if (!a || a.state !== where.state) return { count: 0 };
          Object.assign(a, data);
          return { count: 1 };
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const created = {
            ...data,
            id: ATTEMPT_2_ID,
            result: null,
            earnedPoints: null,
            scorePercent: null,
            passed: null,
            autoSubmitted: false,
            tabSwitchCount: 0,
            exam,
            version,
          };
          attempts.set(ATTEMPT_2_ID, created);
          return created;
        }),
      },
      comprehensiveExamEntitlement: {
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => null),
      },
      subscription: { findFirst: vi.fn(async () => null) },
    };

    const result = await startExamAttempt(db as unknown as PrismaClient, STUDENT_ID, EXAM_ID, nowMs);
    expect(attempts.get(ATTEMPT_1_ID)?.state).toBe('GRADED');
    expect(attempts.get(ATTEMPT_1_ID)?.autoSubmitted).toBe(true);
    expect(result.id).toBe(ATTEMPT_2_ID);
    expect(result.attemptNumber).toBe(2);
  });

  it('submitExamAttempt returns duplicate:true on conditional updateMany count=0 and throws 503 when signal is aborted', async () => {
    const nowMs = Date.UTC(2027, 0, 10, 12, 0, 0);
    const exam = {
      id: EXAM_ID,
      status: 'PUBLISHED',
      startsAt: new Date(nowMs - 3600_000),
      endsAt: new Date(nowMs + 3600_000),
      durationMinutes: 30,
      passingScorePercent: 50,
      resultsReleaseMode: 'IMMEDIATE',
      resultsReleaseAt: null,
      showCorrectAnswers: false,
      showExplanations: false,
    };
    const version = {
      id: VERSION_ID,
      totalPoints: 10,
      content: {
        questions: [
          {
            id: 'q1',
            type: 'SINGLE_CHOICE',
            points: 10,
            promptAr: 'سؤال',
            promptEn: 'Question',
            choices: [
              { id: 'c1', textAr: 'أ', textEn: 'A' },
              { id: 'c2', textAr: 'ب', textEn: 'B' },
            ],
            correctChoiceId: 'c1',
          },
        ],
      },
    };
    const attemptInProgress = {
      id: ATTEMPT_1_ID,
      examId: EXAM_ID,
      studentId: STUDENT_ID,
      state: 'IN_PROGRESS',
      startedAt: new Date(nowMs - 60_000),
      effectiveDeadlineAt: new Date(nowMs + 600_000),
      answers: [{ questionId: 'q1', selectedChoiceId: 'c1' }],
      result: null,
      totalPoints: 10,
      earnedPoints: null,
      scorePercent: null,
      passed: null,
      autoSubmitted: false,
      tabSwitchCount: 0,
      exam,
      version,
    };
    const attemptFinalized = {
      ...attemptInProgress,
      state: 'GRADED',
      autoSubmitted: true,
      earnedPoints: 10,
      scorePercent: 100,
      passed: true,
      result: { earnedPoints: 10, totalPoints: 10, scorePercent: 100, passed: true, hasPendingEssay: false, items: [] },
    };

    const db = {
      comprehensiveExamAttempt: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(attemptInProgress)
          .mockResolvedValueOnce(attemptFinalized),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
    };

    const res = await submitExamAttempt(
      db as unknown as PrismaClient,
      STUDENT_ID,
      EXAM_ID,
      ATTEMPT_1_ID,
      { answers: [{ questionId: 'q1', selectedChoiceId: 'c1' }] },
      nowMs,
    );
    expect(res.duplicate).toBe(true);
    expect(res.state).toBe('GRADED');
    expect(res.autoSubmitted).toBe(true);

    // Aborted signal check before DB update
    mockWithEntityLocks.mockImplementationOnce(
      async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) => {
        const controller = new AbortController();
        controller.abort();
        return fn(controller.signal);
      },
    );
    const dbAbort = {
      comprehensiveExamAttempt: {
        findFirst: vi.fn(async () => attemptInProgress),
        updateMany: vi.fn(),
      },
    };
    await expect(
      submitExamAttempt(
        dbAbort as unknown as PrismaClient,
        STUDENT_ID,
        EXAM_ID,
        ATTEMPT_1_ID,
        { answers: [{ questionId: 'q1', selectedChoiceId: 'c1' }] },
        nowMs,
      ),
    ).rejects.toMatchObject({ status: 503, code: 'LOCK_UNAVAILABLE' });
    expect(dbAbort.comprehensiveExamAttempt.updateMany).not.toHaveBeenCalled();
  });

  it('purchaseComprehensiveExam resumes after prior debit without double-debiting, skips refund if entitlement survived, and rejects WALLET_CREDIT_PIASTRES', async () => {
    const idempotencyKey = 'exam-key-0001';
    const purchaseId = deterministicPurchaseId('exam-purchase', STUDENT_ID, idempotencyKey);
    const nowMs = Date.UTC(2027, 0, 10, 12, 0, 0);
    const baseExam = {
      id: EXAM_ID,
      status: 'PUBLISHED',
      startsAt: new Date(nowMs - 3600_000),
      endsAt: new Date(nowMs + 3600_000),
      pricingMode: 'PAID',
      pricePiastres: 5000,
      accessMode: 'HYBRID',
      courseLinks: [],
      packageLinks: [],
    };

    // (a) Crash-resume: ledger entry already exists -> no second postEntry
    const prismaResume = {
      user: { findUnique: vi.fn(async () => ({ role: 'STUDENT', disabledAt: null })) },
      comprehensiveExamEntitlement: {
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...data,
          createdAt: new Date(nowMs),
        })),
        deleteMany: vi.fn(),
      },
      comprehensiveExam: { findUnique: vi.fn(async () => baseExam) },
      walletLedgerEntry: {
        findUnique: vi.fn(async () => ({ id: 'led-1', amountPiastres: -5000 })),
        create: vi.fn(),
      },
      wallet: {
        upsert: vi.fn(async () => ({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 1000 })),
        findUnique: vi.fn(async () => ({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 1000 })),
      },
      auditEvent: { create: vi.fn(async () => ({})) },
      $executeRaw: vi.fn(async () => 1),
    };
    const resumed = await purchaseComprehensiveExam(
      prismaResume as unknown as PrismaClient,
      STUDENT_ID,
      EXAM_ID,
      { idempotencyKey },
      nowMs,
    );
    expect(resumed.duplicate).toBe(false);
    expect(resumed.entitlement.id).toBe(purchaseId);
    expect(prismaResume.walletLedgerEntry.create).not.toHaveBeenCalled();

    // (b) Rejects WALLET_CREDIT_PIASTRES coupon
    const prismaCoupon = {
      user: { findUnique: vi.fn(async () => ({ role: 'STUDENT', disabledAt: null })) },
      comprehensiveExamEntitlement: {
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => null),
      },
      comprehensiveExam: { findUnique: vi.fn(async () => baseExam) },
      coupon: {
        findUnique: vi.fn(async () => ({
          id: 'c-1',
          code: 'WALLET100',
          active: true,
          expiresAt: null,
          discountType: 'WALLET_CREDIT_PIASTRES',
          discountValue: 1000,
          courseId: null,
          maxRedemptions: 10,
          redeemedCount: 0,
        })),
      },
    };
    await expect(
      purchaseComprehensiveExam(
        prismaCoupon as unknown as PrismaClient,
        STUDENT_ID,
        EXAM_ID,
        { idempotencyKey: 'exam-key-0002', couponCode: 'WALLET100' },
        nowMs,
      ),
    ).rejects.toMatchObject({ status: 400, code: 'COUPON_INVALID' });

    // (c) If entitlement survives a failed deleteMany, do NOT refund wallet or decrement coupon
    const prismaSurvive = {
      user: { findUnique: vi.fn(async () => ({ role: 'STUDENT', disabledAt: null })) },
      comprehensiveExamEntitlement: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null) // initial idempotency
          .mockResolvedValueOnce({ id: purchaseId }), // surviving check in catch
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...data,
          createdAt: new Date(nowMs),
        })),
        deleteMany: vi.fn(async () => {
          throw new Error('transient delete error');
        }),
      },
      comprehensiveExam: { findUnique: vi.fn(async () => baseExam) },
      coupon: {
        findUnique: vi.fn(async () => ({
          id: 'c-2',
          code: 'SAVE10',
          active: true,
          expiresAt: null,
          discountType: 'PERCENT',
          discountValue: 10,
          courseId: null,
          maxRedemptions: 10,
          redeemedCount: 0,
        })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      couponRedemption: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async () => {
          throw new Error('transient redemption failure');
        }),
      },
      walletLedgerEntry: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'led-new', walletId: WALLET_ID, amountPiastres: -4500 }),
        create: vi.fn(async () => ({ id: 'led-new' })),
        deleteMany: vi.fn(),
      },
      wallet: {
        upsert: vi.fn(async () => ({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 10_000 })),
        findUnique: vi.fn(async () => ({ id: WALLET_ID, studentId: STUDENT_ID, balancePiastres: 10_000 })),
      },
      $executeRaw: vi.fn(async () => 1),
    };
    await expect(
      purchaseComprehensiveExam(
        prismaSurvive as unknown as PrismaClient,
        STUDENT_ID,
        EXAM_ID,
        { idempotencyKey: 'exam-key-0003', couponCode: 'SAVE10' },
        nowMs,
      ),
    ).rejects.toThrow('transient redemption failure');
    expect(prismaSurvive.walletLedgerEntry.findUnique).toHaveBeenCalledTimes(1);
    expect(prismaSurvive.walletLedgerEntry.deleteMany).not.toHaveBeenCalled();
    expect(prismaSurvive.coupon.updateMany).toHaveBeenCalledTimes(1); // claim only, no decrement
  });

  it('renewPlaybackToken returns SESSION_GONE and skips storage.presign when updateMany count is 0 (NO_DRM and DRM)', async () => {
    const nowMs = Date.UTC(2027, 0, 10, 12, 0, 0);
    const presign = vi.fn(() => 'https://r2.example/signed');
    const prismaNoDrm = {
      playbackReference: {
        findFirst: vi.fn(async () => ({
          id: 'ref-1',
          studentId: STUDENT_ID,
          lessonId: LESSON_ID,
          courseId: 'course-1',
          provider: 'NO_DRM',
          status: 'ACTIVE',
          externalAssetId: 'ext-asset-1',
          externalSessionId: 'ext-sess-1',
          sessionExpiresAt: new Date(nowMs + 60_000),
          tokenExpiresAt: new Date(nowMs + 30_000),
        })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      mediaMapping: {
        findUnique: vi.fn(async () => ({ assetId: 'asset-1', status: 'READY', retiredAt: null })),
      },
      course: {
        findUnique: vi.fn(async () => ({ status: 'PUBLISHED', deletionRequestedAt: null })),
      },
      subscription: {
        findFirst: vi.fn(async () => ({ id: 'sub-1' })),
        findMany: vi.fn(async () => [
          {
            id: 'sub-1',
            courseId: 'course-1',
            startsAt: new Date(nowMs - 60_000),
            expiresAt: new Date(nowMs + 3600_000),
            revokedAt: null,
          },
        ]),
      },
      lesson: {
        findUnique: vi.fn(async () => ({
          id: LESSON_ID,
          isFreePreview: true,
          status: 'PUBLISHED',
          order: 1,
          section: {
            id: 'sec-1',
            courseId: 'course-1',
            order: 1,
            course: { id: 'course-1', status: 'PUBLISHED', deletedAt: null },
          },
        })),
      },
      preservedLessonUnlock: {
        findUnique: vi.fn(async () => ({ id: 'unlock-1' })),
      },
    };
    const noDrmRes = await renewPlaybackToken(
      {
        prisma: prismaNoDrm as unknown as PrismaClient,
        drm: null,
        storage: { presign } as unknown as NonNullable<Parameters<typeof renewPlaybackToken>[0]['storage']>,
        assertion: {
          algorithm: 'HS256',
          signingKey: 'a'.repeat(40),
          issuer: 'fayq-test',
          audience: 'fayq-test',
          maxLifetimeSec: 120,
          applicationId: 'app-test',
        },
        drmPublicBaseUrl: undefined,
      },
      { studentId: STUDENT_ID, referenceId: 'ref-1', nowMs },
    );
    expect(noDrmRes).toEqual({ renewed: false, reason: 'SESSION_GONE' });
    expect(presign).not.toHaveBeenCalled();

    const prismaDrm = {
      ...prismaNoDrm,
      playbackReference: {
        findFirst: vi.fn(async () => ({
          id: 'ref-2',
          studentId: STUDENT_ID,
          lessonId: LESSON_ID,
          courseId: 'course-1',
          provider: 'DRM',
          status: 'ACTIVE',
          externalAssetId: 'ext-asset-2',
          externalSessionId: 'ext-sess-2',
          sessionExpiresAt: new Date(nowMs + 60_000),
          tokenExpiresAt: new Date(nowMs + 30_000),
        })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
    };
    const drmRes = await renewPlaybackToken(
      {
        prisma: prismaDrm as unknown as PrismaClient,
        drm: {
          renewPlaybackSession: vi.fn(async () => ({
            renewed: true,
            playbackToken: 'tok-12345678',
            tokenExpiresAt: new Date(nowMs + 60_000).toISOString(),
            sessionExpiresAt: new Date(nowMs + 120_000).toISOString(),
          })),
        } as unknown as Parameters<typeof renewPlaybackToken>[0]['drm'],
        assertion: {
          algorithm: 'HS256',
          signingKey: 'a'.repeat(40),
          issuer: 'fayq-test',
          audience: 'fayq-test',
          maxLifetimeSec: 120,
          applicationId: 'app-test',
        },
        drmPublicBaseUrl: 'https://drm.example',
      },
      { studentId: STUDENT_ID, referenceId: 'ref-2', nowMs },
    );
    expect(drmRes).toEqual({ renewed: false, reason: 'SESSION_GONE' });
  });

  it('submitRecharge converges idempotently inside the lock when a concurrent request wins first', async () => {
    const { createHash } = await import('node:crypto');
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const storageKey = `recharge-proofs/${STUDENT_ID}/11111111-1111-4111-8111-111111111112.png`;
    const proofHash = createHash('sha256').update(storageKey).digest('hex');
    const existingRow = {
      id: 'req-winner',
      studentId: STUDENT_ID,
      amountPiastres: 10_000,
      channel: 'MOBILE_WALLET',
      referenceNorm: '1234567890',
      senderName: 'Ali Student',
      senderPhone: '01001234567',
      transferDate: new Date('2026-12-25T00:00:00.000Z'),
      proofFilename: 'proof.png',
      proofMime: 'image/png',
      proofSize: pngBytes.length,
      proofHash,
      status: 'PENDING',
      rejectionReason: null,
      idempotencyKey: 'recharge-idem-0001',
      createdAt: new Date('2027-01-05T10:00:00.000Z'),
      reviewedAt: null,
    };
    const prisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
      materialObject: {
        findUnique: vi.fn(async () => ({
          storageKey,
          state: 'PENDING',
        })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      rechargeRequest: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null) // pre-lock miss
          .mockResolvedValueOnce(existingRow), // post-lock hit
        count: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
      rechargeProof: {
        findUnique: vi.fn(async () => null),
      },
      wallet: {
        findUnique: vi.fn(),
      },
    };
    const res = await submitRecharge(
      prisma as unknown as PrismaClient,
      [
        {
          channel: 'MOBILE_WALLET',
          accountLabel: '01000000000',
          instructionsAr: 'تحويل',
          instructionsEn: 'Send transfer',
        },
      ],
      STUDENT_ID,
      {
        amountPiastres: 10_000,
        channel: 'MOBILE_WALLET',
        reference: '1234567890',
        senderName: 'Ali Student',
        senderPhone: '01001234567',
        transferDate: '2026-12-25',
        idempotencyKey: 'recharge-idem-0001',
        proofStorageKey: storageKey,
        proofFilename: 'proof.png',
        proofMime: 'image/png',
      },
      {
        headObject: vi.fn(async () => ({ contentLength: pngBytes.length, contentType: 'image/png' })),
        getObjectBytes: vi.fn(async () => pngBytes),
        deleteObject: vi.fn(async () => undefined),
      } as unknown as Parameters<typeof submitRecharge>[4],
    );
    expect(res.id).toBe('req-winner');
    expect(prisma.materialObject.updateMany).not.toHaveBeenCalled();
    expect(prisma.rechargeRequest.create).not.toHaveBeenCalled();
  });

  it('setLessonBookmark swallows P2002 and UNIQUE constraint failed errors on concurrent double-click', async () => {
    const prismaP2002 = {
      lessonBookmark: {
        upsert: vi.fn(async () => {
          const err = new Error('Unique constraint') as Error & { code?: string };
          err.code = 'P2002';
          throw err;
        }),
      },
    };
    await expect(
      setLessonBookmark(prismaP2002 as unknown as PrismaClient, STUDENT_ID, LESSON_ID, true),
    ).resolves.toEqual({ bookmarked: true });

    const prismaSqliteMsg = {
      lessonBookmark: {
        upsert: vi.fn(async () => {
          throw new Error('UNIQUE constraint failed: LessonBookmark.studentId, LessonBookmark.lessonId');
        }),
      },
    };
    await expect(
      setLessonBookmark(prismaSqliteMsg as unknown as PrismaClient, STUDENT_ID, LESSON_ID, true),
    ).resolves.toEqual({ bookmarked: true });

    const prismaDbError = {
      lessonBookmark: {
        upsert: vi.fn(async () => {
          throw new Error('D1 connection lost');
        }),
      },
    };
    await expect(
      setLessonBookmark(prismaDbError as unknown as PrismaClient, STUDENT_ID, LESSON_ID, true),
    ).rejects.toThrow('D1 connection lost');
  });

  it('login succeeds when a concurrent login wins Argon2 rehash (rehashed.count=0) and still rejects real password changes', async () => {
    const password = 'StrongPassword123!';
    const oldParams = { memoryKb: 1024, timeCost: 1, parallelism: 1, iterations: 1000 };
    const newParams = { memoryKb: 2048, timeCost: 1, parallelism: 1, iterations: 2000 };
    const oldHash = await hashPassword(password, oldParams);
    const winningNewHash = await hashPassword(password, newParams);
    const differentPasswordHash = await hashPassword('DifferentPassword456!', newParams);

    const makeCtx = (latestPasswordHash: string): IdentityContext => {
      const userRow = {
        id: STUDENT_ID,
        email: 'student@example.com',
        phone: '+201000000009',
        displayName: 'Student',
        role: 'STUDENT' as const,
        passwordHash: oldHash,
        disabledAt: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        mustChangePassword: false,
        legalConsentAt: null,
        isSuperAdmin: false,
        adminPreset: null,
        adminTitle: null,
        adminPermissions: [],
      };
      const prisma = {
        $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
        user: {
          findFirst: vi.fn(async () => userRow),
          updateMany: vi.fn(async () => ({ count: 0 })), // concurrent request won rehash
          findUnique: vi
            .fn()
            .mockResolvedValueOnce(userRow) // initial login lookup by email
            .mockResolvedValueOnce({ passwordHash: latestPasswordHash, disabledAt: null }) // post-rehash re-read
            .mockResolvedValue({ passwordHash: latestPasswordHash, disabledAt: null }), // createSessionFamily check
        },
        authSession: {
          create: vi.fn(async () => ({})),
          findMany: vi.fn(async () => []),
          updateMany: vi.fn(async () => ({ count: 0 })),
        },
        refreshToken: {
          create: vi.fn(async () => ({})),
        },
      };
      return {
        prisma: prisma as unknown as PrismaClient,
        redis: new InMemoryCache(),
        auth: {
          secret: 's'.repeat(40),
          issuer: 'fayq-test',
          audience: 'fayq-test',
          allowedOrigins: ['http://localhost:8080'],
          cookieSecure: false,
          argon2: newParams,
        },
      };
    };

    const okResult = await login(
      makeCtx(winningNewHash),
      { identifier: 'student@example.com', password },
      'csrf-token-test',
    );
    expect(okResult.cookies.length).toBeGreaterThan(0);

    await expect(
      login(
        makeCtx(differentPasswordHash),
        { identifier: 'student@example.com', password },
        'csrf-token-test',
      ),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });
});
