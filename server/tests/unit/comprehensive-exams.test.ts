import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import {
  adminExportExamAttempts,
  adminSaveExam,
  adminToggleLeaderboard,
  saveExamDraft,
} from '../../src/modules/exams/service.js';
import {
  computeExamTotalPoints,
  matchingRightToken,
  publicExamContent,
  validateExamAnswers,
  validateExamContent,
} from '../../src/modules/exams/contracts.js';
import {
  applyEssayReviews,
  gradeExamAttempt,
  normalizeAnswerText,
  redactResultForStudent,
} from '../../src/modules/exams/grading.js';
import { parseExamJsonImport } from '../../src/modules/exams/json-import.js';
import { examPhase, isResultReleased } from '../../src/modules/exams/access.js';

const ALL_7_CONTENT = validateExamContent({
  questions: [
    {
      id: 'q1',
      type: 'SINGLE_CHOICE',
      titleAr: 'ما ناتج الكود؟',
      titleEn: 'What is the output?',
      points: 2,
      codeSnippet: { language: 'javascript', code: 'let x = 5;\nconsole.log(x * 2);' },
      choices: [
        { id: 'a', textAr: '5', textEn: '5' },
        { id: 'b', textAr: '10', textEn: '10' },
      ],
      correctChoiceId: 'b',
      explanationAr: '5 * 2 = 10',
    },
    {
      id: 'q2',
      type: 'TRUE_FALSE',
      titleAr: '=== تقارن القيمة والنوع',
      titleEn: '=== compares value and type',
      points: 1,
      correctBool: true,
    },
    {
      id: 'q3',
      type: 'MULTI_SELECT',
      titleAr: 'اختر الأعداد الزوجية',
      titleEn: 'Select even numbers',
      points: 2,
      choices: [
        { id: 'a', textAr: '2', textEn: '2' },
        { id: 'b', textAr: '3', textEn: '3' },
        { id: 'c', textAr: '4', textEn: '4' },
      ],
      correctChoiceIds: ['a', 'c'],
      partialCredit: true,
    },
    {
      id: 'q4',
      type: 'SHORT_ANSWER',
      titleAr: 'اكتب ناتج 10 + 5',
      titleEn: 'Sum of 10 + 5',
      points: 2,
      acceptedAnswers: ['15'],
      normalizeArabicDigits: true,
    },
    {
      id: 'q5',
      type: 'ORDERING',
      titleAr: 'رتب خطوات الكود',
      titleEn: 'Order the code steps',
      points: 2,
      items: [
        { id: 'i1', textAr: 'let x = 1;', textEn: 'let x = 1;', isCode: true },
        { id: 'i2', textAr: 'x = x + 1;', textEn: 'x = x + 1;', isCode: true },
        { id: 'i3', textAr: 'console.log(x);', textEn: 'console.log(x);', isCode: true },
      ],
      correctOrder: ['i1', 'i2', 'i3'],
      partialCredit: true,
    },
    {
      id: 'q6',
      type: 'MATCHING',
      titleAr: 'وصّل كل رمز بمعناه',
      titleEn: 'Match each operator',
      points: 2,
      pairs: [
        { id: 'p1', leftAr: '=', leftEn: '=', rightAr: 'تخصيص', rightEn: 'assignment' },
        { id: 'p2', leftAr: '==', leftEn: '==', rightAr: 'مقارنة', rightEn: 'equality' },
      ],
      partialCredit: true,
    },
    {
      id: 'q7',
      type: 'ESSAY',
      titleAr: 'اشرح الجملة الشرطية',
      titleEn: 'Explain if statements',
      points: 3,
      modelAnswer: 'تُستخدم لاتخاذ قرار برمجي',
    },
  ],
});

describe('comprehensive exams — contracts, grading & anti-leakage', () => {
  it('computes total points across all 7 question types', () => {
    expect(computeExamTotalPoints(ALL_7_CONTENT)).toBe(14);
  });

  it('strips ALL private answer keys & hashes matching right-side IDs in publicExamContent', () => {
    const seed = 'exam-1:student-1:attempt-1';
    const pub = publicExamContent(ALL_7_CONTENT, seed, false, false);
    const json = JSON.stringify(pub);

    expect(json).not.toContain('correctChoiceId');
    expect(json).not.toContain('correctChoiceIds');
    expect(json).not.toContain('correctBool');
    expect(json).not.toContain('acceptedAnswers');
    expect(json).not.toContain('correctOrder');
    expect(json).not.toContain('modelAnswer');
    expect(json).not.toContain('explanationAr');

    const matching = pub.questions.find((q) => q.type === 'MATCHING');
    expect(matching?.type).toBe('MATCHING');
    if (matching?.type === 'MATCHING') {
      const leftIds = new Set(matching.leftItems.map((l) => l.id));
      for (const r of matching.rightItems) {
        expect(leftIds.has(r.id)).toBe(false);
      }
    }
  });

  it('grades all 7 question types accurately including Arabic digits and partial credit', () => {
    const seed = 'exam-1:student-1:attempt-1';
    const p1Tok = matchingRightToken(seed, 'q6', 'p1');
    const p2Tok = matchingRightToken(seed, 'q6', 'p2');

    expect(normalizeAnswerText('  ١٥  ')).toBe('15');

    const answers = validateExamAnswers(
      [
        { questionId: 'q1', choiceId: 'b' }, // 2/2
        { questionId: 'q2', boolValue: true }, // 1/1
        { questionId: 'q3', choiceIds: ['a'] }, // partial 1/2
        { questionId: 'q4', text: '١٥' }, // Arabic-Indic digit normalized -> 2/2
        { questionId: 'q5', orderedIds: ['i1', 'i3', 'i2'] }, // 1/3 matches -> 0.67/2
        { questionId: 'q6', matches: { p1: p1Tok, p2: p2Tok } }, // 2/2
        { questionId: 'q7', text: 'شرط يتحقق لينفذ الكود' }, // pending essay
      ],
      ALL_7_CONTENT,
      false,
      undefined,
      seed,
    );

    const graded = gradeExamAttempt(ALL_7_CONTENT, answers, seed, 60);
    expect(graded.hasPendingEssay).toBe(true);
    expect(graded.totalPoints).toBe(14);
    expect(graded.questions.find((q) => q.questionId === 'q1')?.earnedPoints).toBe(2);
    expect(graded.questions.find((q) => q.questionId === 'q2')?.earnedPoints).toBe(1);
    expect(graded.questions.find((q) => q.questionId === 'q3')?.earnedPoints).toBe(1);
    expect(graded.questions.find((q) => q.questionId === 'q4')?.earnedPoints).toBe(2);
    expect(graded.questions.find((q) => q.questionId === 'q5')?.earnedPoints).toBe(0.67);
    expect(graded.questions.find((q) => q.questionId === 'q6')?.earnedPoints).toBe(2);
    expect(graded.questions.find((q) => q.questionId === 'q7')?.pendingReview).toBe(true);

    const afterReview = applyEssayReviews(graded, ALL_7_CONTENT, 60, [
      { questionId: 'q7', earnedPoints: 2.5, feedbackAr: 'إجابة ممتازة' },
    ]);
    expect(afterReview.hasPendingEssay).toBe(false);
    expect(afterReview.earnedPoints).toBe(11.17);
    expect(afterReview.scorePercent).toBe(80);
    expect(afterReview.passed).toBe(true);

    // Delayed result redaction
    expect(
      redactResultForStudent(afterReview, {
        released: false,
        showCorrectAnswers: true,
        showExplanations: true,
      }),
    ).toBeNull();

    const redactedNoAnswers = redactResultForStudent(afterReview, {
      released: true,
      showCorrectAnswers: false,
      showExplanations: false,
    });
    expect(redactedNoAnswers?.questions[0]?.correctAnswer).toBeUndefined();
    expect(redactedNoAnswers?.questions[0]?.explanationAr).toBeUndefined();
  });

  it('imports JSON covering all question types and rejects invalid JSON', () => {
    const imported = parseExamJsonImport({
      questions: [
        {
          type: 'SINGLE_CHOICE',
          titleAr: 'سؤال كود',
          codeSnippet: { language: 'python', code: 'print(2 + 3)' },
          options: ['4', '5'],
          correctAnswer: 1,
        },
        {
          type: 'TRUE_FALSE',
          titleAr: 'سؤال صح وخطأ',
          correctBool: false,
        },
        {
          type: 'ORDERING',
          titleAr: 'رتّب',
          items: ['first', 'second'],
        },
      ],
    });
    expect(imported.questions).toHaveLength(3);
    expect(imported.questions[0]?.codeSnippet?.language).toBe('python');
    expect(() => parseExamJsonImport({ questions: [] })).toThrow();
  });

  it('computes exam phase and result release accurately', () => {
    const startsAt = new Date('2026-12-30T10:00:00Z');
    const endsAt = new Date('2026-12-30T12:00:00Z');
    expect(examPhase({ startsAt, endsAt }, Date.parse('2026-12-30T09:59:59Z'))).toBe('UPCOMING');
    expect(examPhase({ startsAt, endsAt }, Date.parse('2026-12-30T10:00:00Z'))).toBe('LIVE');
    expect(examPhase({ startsAt, endsAt }, Date.parse('2026-12-30T12:00:00Z'))).toBe('ENDED');

    expect(
      isResultReleased({ endsAt, resultReleaseMode: 'IMMEDIATE', resultsReleaseAt: null }, Date.parse('2026-12-30T10:30:00Z')),
    ).toBe(true);
    expect(
      isResultReleased({ endsAt, resultReleaseMode: 'AFTER_END', resultsReleaseAt: null }, Date.parse('2026-12-30T11:30:00Z')),
    ).toBe(false);
    expect(
      isResultReleased({ endsAt, resultReleaseMode: 'AFTER_END', resultsReleaseAt: null }, Date.parse('2026-12-30T12:00:00Z')),
    ).toBe(true);
  });

  it('saveExamDraft rejects with 409 ATTEMPT_CLOSED when attempt closes concurrently', async () => {
    setLockProvider(new LocalAsyncMutex());
    const nowMs = Date.now();
    const mockDb = {
      comprehensiveExamAttempt: {
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => ({
          id: 'att-1',
          examId: 'exam-1',
          studentId: 'stu-1',
          state: 'IN_PROGRESS',
          effectiveDeadlineAt: new Date(nowMs + 600_000),
          tabSwitchCount: 0,
          draftRevision: 2,
          version: {
            content: JSON.stringify({
              questions: [
                {
                  id: 'q1',
                  type: 'TRUE_FALSE',
                  titleAr: 'سؤال',
                  titleEn: 'Q',
                  points: 1,
                  correctBool: true,
                },
              ],
            }),
          },
        })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
    } as unknown as PrismaClient;

    await expect(
      saveExamDraft(mockDb, 'stu-1', 'exam-1', 'att-1', { answers: [{ questionId: 'q1', boolValue: true }] }, nowMs),
    ).rejects.toMatchObject({ status: 409, code: 'ATTEMPT_CLOSED' });
  });

  it('adminSaveExam and adminToggleLeaderboard reject invalid numeric inputs', async () => {
    const mockDb = {
      comprehensiveExam: {
        update: vi.fn(),
        findUnique: vi.fn(),
      },
      auditEvent: { create: vi.fn(async () => ({})) },
    } as unknown as PrismaClient;

    for (const badPrice of [Number.NaN, Number.POSITIVE_INFINITY, -100, 12.5]) {
      await expect(
        adminSaveExam(mockDb, 'admin-1', null, {
          slug: 'bad-price-exam',
          titleAr: 'اختبار',
          titleEn: 'Test',
          grade: 'GRADE_10',
          startsAt: '2026-12-30T10:00:00Z',
          endsAt: '2026-12-30T12:00:00Z',
          durationMinutes: 60,
          pricingMode: 'PAID',
          pricePiastres: badPrice,
          questions: [{ id: 'q1', type: 'TRUE_FALSE', titleAr: 'س', titleEn: 'Q', points: 1, correctBool: true }],
        }),
      ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    }

    for (const badLimit of [Number.NaN, 2, 51, 10.5]) {
      await expect(
        adminToggleLeaderboard(mockDb, 'admin-1', 'exam-1', {
          leaderboardPublic: true,
          leaderboardLimit: badLimit,
        }),
      ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    }
  });

  it('adminExportExamAttempts cursor-paginates across multiple batches without 300-row truncation', async () => {
    const makeRow = (n: number) => ({
      id: `att-${n}`,
      attemptNumber: 1,
      state: 'GRADED',
      startedAt: new Date('2026-12-30T10:00:00Z'),
      effectiveDeadlineAt: new Date('2026-12-30T11:00:00Z'),
      submittedAt: new Date('2026-12-30T10:30:00Z'),
      autoSubmitted: false,
      timeSpentSeconds: 1800,
      tabSwitchCount: 0,
      earnedPoints: 10,
      totalPoints: 10,
      scorePercent: 100,
      passed: true,
      reviewedAt: null,
      student: {
        id: `stu-${n}`,
        displayName: `Student ${n}`,
        email: `s${n}@example.com`,
        studentProfile: { governorate: 'Cairo', schoolYear: 'GRADE_10' },
      },
    });
    const allRows = [makeRow(1), makeRow(2), makeRow(3)];
    const findMany = vi.fn(async (args?: { take?: number; cursor?: { id: string }; skip?: number }) => {
      if (args?.take === 30) return [];
      const start = args?.cursor ? allRows.findIndex((r) => r.id === args.cursor?.id) + (args.skip ?? 0) : 0;
      return allRows.slice(start, start + (args?.take ?? allRows.length));
    });
    const mockDb = {
      comprehensiveExamAttempt: { findMany },
    } as unknown as PrismaClient;

    const exported = await adminExportExamAttempts(mockDb, 'exam-1', Date.now(), 2);
    expect(exported.truncated).toBe(false);
    expect(exported.attempts.map((a) => a.id)).toEqual(['att-1', 'att-2', 'att-3']);
  });
});
