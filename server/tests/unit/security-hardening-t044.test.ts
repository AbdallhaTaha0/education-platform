import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../src/infra/storage.js';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import { escapeCsvCell } from '../../src/modules/platform-ops/exports.js';
import { parseCreateCouponBody } from '../../src/modules/platform-ops/coupons/validation.js';
import { isValidDirectProofKey } from '../../src/modules/wallet/recharge/service.js';
import { parseExamJsonImport } from '../../src/modules/exams/json-import.js';
import {
  adminSaveExam,
  assertCanReadExamQuestionImage,
  formatAttemptsCsv,
  submitExamAttempt,
  uploadExamEssayImage,
} from '../../src/modules/exams/service.js';

describe('T-044 site-wide security & edge-case hardening regressions', () => {
  it('blocks question-image reads for unpublished/upcoming/unentitled students and allows ADMIN', async () => {
    const nowMs = Date.parse('2026-12-31T10:00:00.000Z');
    const mockDb = {
      comprehensiveExam: {
        findUnique: vi.fn(),
      },
      comprehensiveExamAttempt: {
        findFirst: vi.fn(async () => null),
      },
      comprehensiveExamEntitlement: {
        findFirst: vi.fn(async () => null),
      },
      subscription: {
        findMany: vi.fn(async () => []),
      },
      user: {
        findUnique: vi.fn(async () => ({ studentProfile: { schoolYear: 'FIRST_SECONDARY' } })),
      },
    } as unknown as PrismaClient;

    // ADMIN bypasses student gate
    await expect(
      assertCanReadExamQuestionImage(mockDb, { userId: 'admin-1', role: 'ADMIN', isSuperAdmin: true }, 'exam-1', nowMs),
    ).resolves.toBeUndefined();

    // Unpublished exam -> 404
    (mockDb.comprehensiveExam.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 'exam-1',
      status: 'DRAFT',
      startsAt: new Date(nowMs - 60_000),
      endsAt: new Date(nowMs + 60_000),
      courseLinks: [],
      packageLinks: [],
    });
    await expect(
      assertCanReadExamQuestionImage(mockDb, { userId: 'stu-1', role: 'STUDENT' }, 'exam-1', nowMs),
    ).rejects.toMatchObject({ status: 404, code: 'EXAM_NOT_FOUND' });

    // Upcoming exam -> 403 EXAM_NOT_STARTED
    (mockDb.comprehensiveExam.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 'exam-1',
      status: 'PUBLISHED',
      startsAt: new Date(nowMs + 3_600_000),
      endsAt: new Date(nowMs + 7_200_000),
      accessMode: 'OPEN_FOR_GRADE',
      pricingMode: 'FREE',
      pricePiastres: 0,
      grade: 'FIRST_SECONDARY',
      courseLinks: [],
      packageLinks: [],
    });
    await expect(
      assertCanReadExamQuestionImage(mockDb, { userId: 'stu-1', role: 'STUDENT' }, 'exam-1', nowMs),
    ).rejects.toMatchObject({ status: 403, code: 'EXAM_NOT_STARTED' });

    // Live PAID exam with no attempt/entitlement -> 403 EXAM_ACCESS_DENIED
    (mockDb.comprehensiveExam.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 'exam-1',
      status: 'PUBLISHED',
      startsAt: new Date(nowMs - 60_000),
      endsAt: new Date(nowMs + 3_600_000),
      accessMode: 'PAID_ONLY',
      pricingMode: 'PAID',
      pricePiastres: 5000,
      grade: 'FIRST_SECONDARY',
      courseLinks: [],
      packageLinks: [],
    });
    await expect(
      assertCanReadExamQuestionImage(mockDb, { userId: 'stu-1', role: 'STUDENT' }, 'exam-1', nowMs),
    ).rejects.toMatchObject({ status: 403, code: 'EXAM_ACCESS_DENIED' });
  });

  it('rejects uploadExamEssayImage when student has no IN_PROGRESS attempt', async () => {
    const mockDb = {
      comprehensiveExamAttempt: { findFirst: vi.fn(async () => null) },
      materialObject: { create: vi.fn() },
    } as unknown as PrismaClient;
    const mockStorage = { putObject: vi.fn() } as unknown as StorageClient;

    await expect(
      uploadExamEssayImage(mockDb, mockStorage, 'stu-1', 'exam-1', {
        filename: 'a.png',
        mime: 'image/png',
        base64: 'AAAA',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'ATTEMPT_NOT_IN_PROGRESS' });
    expect(mockStorage.putObject).not.toHaveBeenCalled();
  });

  it('rejects submitExamAttempt when referenced MaterialObject row is missing (400 IMAGE_EXPIRED)', async () => {
    setLockProvider(new LocalAsyncMutex());
    const nowMs = Date.now();
    const stuId = '11111111-1111-4111-8111-111111111111';
    const examId = '22222222-2222-4222-8222-222222222222';
    const fakeKey = `exam-essays/${examId}/${stuId}/33333333-3333-4333-8333-333333333333.png`;
    const mockDb = {
      comprehensiveExamAttempt: {
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => ({
          id: 'att-1',
          examId,
          studentId: stuId,
          state: 'IN_PROGRESS',
          startedAt: new Date(nowMs - 60_000),
          effectiveDeadlineAt: new Date(nowMs + 600_000),
          tabSwitchCount: 0,
          exam: { durationMinutes: 60, passingScorePercent: 50, resultReleaseMode: 'IMMEDIATE', endsAt: new Date(nowMs + 600_000), resultsReleaseAt: null },
          version: {
            content: JSON.stringify({
              questions: [
                {
                  id: 'q1',
                  type: 'ESSAY',
                  titleAr: 'سؤال',
                  titleEn: 'Q',
                  points: 5,
                  allowPhoto: true,
                },
              ],
            }),
          },
        })),
      },
      materialObject: {
        findMany: vi.fn(async () => []),
      },
    } as unknown as PrismaClient;

    await expect(
      submitExamAttempt(mockDb, stuId, examId, 'att-1', {
        answers: [
          {
            questionId: 'q1',
            image: { storageKey: fakeKey, filename: 'a.png', mime: 'image/png', size: 100 },
          },
        ],
      }, nowMs, null),
    ).rejects.toMatchObject({ status: 400, code: 'IMAGE_EXPIRED' });
  });

  it('rejects null/empty/boolean coercion in adminSaveExam and coupon validation', async () => {
    const mockDb = {
      comprehensiveExam: { update: vi.fn(), findUnique: vi.fn() },
    } as unknown as PrismaClient;

    for (const badPrice of [null, '', false, 0]) {
      await expect(
        adminSaveExam(mockDb, 'admin-1', null, {
          slug: 'paid-exam',
          titleAr: 'اختبار',
          titleEn: 'Exam',
          startsAt: '2026-12-30T10:00:00Z',
          endsAt: '2026-12-30T12:00:00Z',
          durationMinutes: 60,
          pricingMode: 'PAID',
          pricePiastres: badPrice,
        }),
      ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    }

    expect(() =>
      parseCreateCouponBody({
        code: 'BOOL1',
        discountType: 'PERCENT',
        discountValue: true,
      }),
    ).toThrow();
  });

  it('supports root-array JSON imports in parseExamJsonImport', () => {
    const imported = parseExamJsonImport([
      { type: 'TRUE_FALSE', titleAr: 'سؤال', correctBool: true },
    ]);
    expect(imported.questions).toHaveLength(1);
  });

  it('neutralizes leading-whitespace and newline CSV formula injection', () => {
    expect(escapeCsvCell(' =1+1')).toBe('"\' =1+1"');
    expect(escapeCsvCell('\n=CMD|calc')).toBe('"\'\n=CMD|calc"');
    const csv = formatAttemptsCsv([
      {
        id: 'att-1',
        attemptNumber: 1,
        state: 'GRADED',
        startedAt: '2026-12-30T10:00:00Z',
        submittedAt: '2026-12-30T10:30:00Z',
        autoSubmitted: false,
        timeSpentSeconds: 1800,
        tabSwitchCount: 0,
        earnedPoints: 10,
        totalPoints: 10,
        scorePercent: 100,
        passed: true,
        reviewedAt: null,
        student: {
          id: 'stu-1',
          displayName: ' =SUM(A1)',
          email: 's@example.com',
          governorate: null,
          schoolYear: null,
        },
      },
    ]);
    expect(csv).toContain('"\' =SUM(A1)"');
  });

  it('validates direct proof keys without regex metacharacter injection', () => {
    const stuId = '11111111-1111-4111-8111-111111111111';
    const good = `recharge-proofs/${stuId}/22222222-2222-4222-8222-222222222222.png`;
    expect(isValidDirectProofKey(stuId, good)).toBe(true);
    expect(isValidDirectProofKey('.*', good)).toBe(false);
  });
});
