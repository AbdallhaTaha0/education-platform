import { randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError } from '../identity/errors.js';
import { auditBestEffort } from '../catalog/audit.js';
import { validateEssayImage } from '../assessments/essay-image.js';
import {
  asObject,
  computeExamTotalPoints,
  examEssayImagePrefix,
  examQuestionImagePrefix,
  isValidExamStorageKey,
  MAX_EXAM_IMAGE_BYTES,
  parseStoredAnswers,
  parseStoredContent,
  publicExamContent,
  reqText,
  optText,
  validateExamAnswers,
  validateExamContent,
  type ExamAnswer,
  type ExamContent,
  type ExamImageRef,
} from './contracts.js';
import {
  applyEssayReviews,
  gradeExamAttempt,
  redactResultForStudent,
  type EssayReviewItem,
  type ExamGradeResult,
} from './grading.js';
import {
  evaluateStudentExamAccess,
  examPhase,
  isResultReleased,
  type ExamAccessMode,
  type ExamPricingMode,
  type ExamResultReleaseMode,
} from './access.js';

const json = (v: unknown): Prisma.InputJsonValue => v as Prisma.InputJsonValue;

const ACCESS_MODES: readonly ExamAccessMode[] = [
  'OPEN_FOR_GRADE',
  'LINKED_COURSES',
  'LINKED_PACKAGES',
  'HYBRID',
];
const PRICING_MODES: readonly ExamPricingMode[] = ['FREE', 'PAID'];
const RELEASE_MODES: readonly ExamResultReleaseMode[] = ['IMMEDIATE', 'AFTER_END', 'SCHEDULED'];
const AUTO_SUBMIT_GRACE_MS = 30_000;

export const examRelationsInclude = {
  subject: { select: { id: true, slug: true, nameAr: true, nameEn: true } },
  teacher: { select: { id: true, slug: true, nameAr: true, nameEn: true } },
  courseLinks: {
    include: {
      course: { select: { id: true, slug: true, titleAr: true, titleEn: true } },
    },
  },
  packageLinks: {
    include: {
      package: { select: { id: true, titleAr: true, titleEn: true } },
    },
  },
};

type ExamWithRelations = Prisma.ComprehensiveExamGetPayload<{
  include: typeof examRelationsInclude;
}>;

export function examCoverUrl(exam: { id: string; coverStorageKey: string | null; coverUpdatedAt: Date | null }): string | null {
  if (!exam.coverStorageKey) return null;
  const v = exam.coverUpdatedAt ? Math.floor(exam.coverUpdatedAt.getTime() / 1000) : 1;
  return `/api/catalog/exams/${exam.id}/cover?v=${v}`;
}

export function serializePublicExam(exam: ExamWithRelations, nowMs: number) {
  const parsed = parseStoredContent(exam.content);
  const questionCount = parsed.questions.length;
  const totalPoints = computeExamTotalPoints(parsed);
  const hasEssay = parsed.questions.some((q) => q.type === 'ESSAY');
  const questionTypes = [...new Set(parsed.questions.map((q) => q.type))];
  const released = isResultReleased(exam, nowMs);

  return {
    id: exam.id,
    slug: exam.slug,
    titleAr: exam.titleAr,
    titleEn: exam.titleEn,
    descriptionAr: exam.descriptionAr,
    descriptionEn: exam.descriptionEn,
    instructionsAr: exam.instructionsAr,
    instructionsEn: exam.instructionsEn,
    coverUrl: examCoverUrl(exam),
    subject: exam.subject,
    teacher: exam.teacher,
    grade: exam.grade,
    term: exam.term,
    academicYear: exam.academicYear,
    requireGradeMatch: exam.requireGradeMatch,
    status: exam.status,
    phase: examPhase(exam, nowMs),
    startsAt: exam.startsAt.toISOString(),
    endsAt: exam.endsAt.toISOString(),
    durationMinutes: exam.durationMinutes,
    maxAttempts: exam.maxAttempts,
    passingScorePercent: exam.passingScorePercent,
    shuffleQuestions: exam.shuffleQuestions,
    shuffleChoices: exam.shuffleChoices,
    resultReleaseMode: exam.resultReleaseMode,
    resultsReleaseAt: exam.resultsReleaseAt ? exam.resultsReleaseAt.toISOString() : null,
    resultsReleased: released,
    showCorrectAnswers: exam.showCorrectAnswers,
    showExplanations: exam.showExplanations,
    leaderboardPublic: exam.leaderboardPublic,
    leaderboardLimit: exam.leaderboardLimit,
    accessMode: exam.accessMode,
    pricingMode: exam.pricingMode,
    pricePiastres: exam.pricePiastres,
    version: exam.version,
    questionCount,
    totalPoints,
    hasEssay,
    questionTypes,
    linkedCourses: exam.courseLinks.map((l) => l.course),
    linkedPackages: exam.packageLinks.map((l) => l.package),
    publishedAt: exam.publishedAt ? exam.publishedAt.toISOString() : null,
    updatedAt: exam.updatedAt.toISOString(),
  };
}

export async function listPublicExams(db: PrismaClient, nowMs: number = Date.now()) {
  if (typeof db.comprehensiveExam?.findMany !== 'function') return [];
  const rows = await db.comprehensiveExam.findMany({
    where: { status: 'PUBLISHED' },
    include: examRelationsInclude,
    orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });
  return rows.map((row) => serializePublicExam(row, nowMs));
}

function attemptSeed(attemptId: string, studentId: string, examId: string): string {
  return `${examId}:${studentId}:${attemptId}`;
}

async function finalizeExpiredAttemptUnlocked(
  db: PrismaClient,
  attemptId: string,
  nowMs: number,
): Promise<boolean> {
  const fresh = await db.comprehensiveExamAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: { select: { id: true, passingScorePercent: true } },
      version: { select: { content: true } },
    },
  });
  if (!fresh || fresh.state !== 'IN_PROGRESS') return false;
  if (nowMs <= fresh.effectiveDeadlineAt.getTime() + AUTO_SUBMIT_GRACE_MS) return false;

  const content = parseStoredContent(fresh.version.content);
  const savedAnswers = parseStoredAnswers(fresh.answers);
  const seed = attemptSeed(fresh.id, fresh.studentId, fresh.examId);
  const graded = gradeExamAttempt(content, savedAnswers, seed, fresh.exam.passingScorePercent);
  const submittedAt = fresh.effectiveDeadlineAt;
  const timeSpentSeconds = Math.max(
    1,
    Math.round((submittedAt.getTime() - fresh.startedAt.getTime()) / 1000),
  );
  const nextState = graded.hasPendingEssay ? 'PENDING_REVIEW' : 'GRADED';

  const updated = await db.comprehensiveExamAttempt.updateMany({
    where: { id: fresh.id, state: 'IN_PROGRESS' },
    data: {
      state: nextState,
      submittedAt,
      autoSubmitted: true,
      timeSpentSeconds,
      result: json(graded),
      earnedPoints: graded.earnedPoints,
      totalPoints: graded.totalPoints,
      scorePercent: graded.scorePercent,
      passed: graded.hasPendingEssay ? null : graded.passed,
    },
  });
  return updated.count === 1;
}

export async function finalizeExpiredAttempt(
  db: PrismaClient,
  attemptId: string,
  nowMs: number,
): Promise<boolean> {
  const row = await db.comprehensiveExamAttempt.findUnique({
    where: { id: attemptId },
    select: { id: true, state: true, effectiveDeadlineAt: true, examId: true, studentId: true },
  });
  if (!row || row.state !== 'IN_PROGRESS') return false;
  if (nowMs <= row.effectiveDeadlineAt.getTime() + AUTO_SUBMIT_GRACE_MS) return false;

  return withEntityLocks([`exam-attempt:${row.examId}:${row.studentId}`], () =>
    finalizeExpiredAttemptUnlocked(db, attemptId, nowMs),
  );
}

export async function finalizeExpiredExamAttempts(
  db: PrismaClient,
  nowMs: number = Date.now(),
  limit = 50,
  examId?: string,
): Promise<number> {
  const cutoff = new Date(nowMs - AUTO_SUBMIT_GRACE_MS);
  const expired = await db.comprehensiveExamAttempt.findMany({
    where: {
      state: 'IN_PROGRESS',
      effectiveDeadlineAt: { lte: cutoff },
      ...(examId ? { examId } : {}),
    },
    orderBy: { effectiveDeadlineAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  let finalized = 0;
  for (const row of expired) {
    const done = await finalizeExpiredAttempt(db, row.id, nowMs).catch(() => false);
    if (done) finalized++;
  }
  return finalized;
}

const ALLOWED_EXAM_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function requireStrictNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a valid number.`);
  }
  return value;
}

export async function assertCanReadExamQuestionImage(
  db: PrismaClient,
  auth: { userId: string; role: string; isSuperAdmin?: boolean; permissions?: readonly string[] },
  examId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  if (
    auth.role === 'ADMIN' &&
    (auth.isSuperAdmin ||
      auth.permissions?.includes('exams.manage') ||
      auth.permissions?.includes('grading.review'))
  ) {
    return;
  }
  if (auth.role !== 'STUDENT') {
    throw new ApiError(403, 'FORBIDDEN', 'Not allowed to access exam question images.');
  }
  const exam = await db.comprehensiveExam.findUnique({
    where: { id: examId },
    include: {
      subject: { select: { id: true, nameAr: true, nameEn: true } },
      teacher: { select: { id: true, nameAr: true, nameEn: true } },
      courseLinks: { select: { courseId: true } },
      packageLinks: { select: { packageId: true } },
    },
  });
  if (!exam || exam.status !== 'PUBLISHED') {
    throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
  }
  if (examPhase(exam, nowMs) === 'UPCOMING') {
    throw new ApiError(403, 'EXAM_NOT_STARTED', 'Exam questions are not available before start time.');
  }
  const existingAttempt = await db.comprehensiveExamAttempt.findFirst({
    where: { examId, studentId: auth.userId },
    select: { id: true },
  });
  if (existingAttempt) return;
  const access = await evaluateStudentExamAccess(db, exam, auth.userId, nowMs);
  if (!access.eligible) {
    throw new ApiError(403, 'EXAM_ACCESS_DENIED', 'You do not have access to this exam.');
  }
}

export async function getStudentExamStatus(
  db: PrismaClient,
  exam: ExamWithRelations,
  studentId: string,
  nowMs: number,
) {
  const access = await evaluateStudentExamAccess(db, exam, studentId, nowMs);
  const attempts = await db.comprehensiveExamAttempt.findMany({
    where: { examId: exam.id, studentId },
    orderBy: [{ attemptNumber: 'desc' }],
    select: {
      id: true,
      attemptNumber: true,
      state: true,
      startedAt: true,
      effectiveDeadlineAt: true,
      submittedAt: true,
      autoSubmitted: true,
      timeSpentSeconds: true,
      earnedPoints: true,
      totalPoints: true,
      scorePercent: true,
      passed: true,
      result: true,
    },
  });

  const released = isResultReleased(exam, nowMs);
  const activeAttempt = attempts.find((a) => a.state === 'IN_PROGRESS') ?? null;

  return {
    access,
    activeAttemptId: activeAttempt ? activeAttempt.id : null,
    attemptsCount: attempts.length,
    remainingAttempts: Math.max(0, exam.maxAttempts - attempts.length),
    attempts: attempts.map((a) => {
      const rawResult = a.result ? (isMaybeJson(a.result) as ExamGradeResult) : null;
      return {
        id: a.id,
        attemptNumber: a.attemptNumber,
        state: a.state,
        startedAt: a.startedAt.toISOString(),
        effectiveDeadlineAt: a.effectiveDeadlineAt.toISOString(),
        submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
        autoSubmitted: a.autoSubmitted,
        timeSpentSeconds: a.timeSpentSeconds,
        resultsVisible: released && a.state !== 'IN_PROGRESS',
        earnedPoints: released && a.state !== 'IN_PROGRESS' ? a.earnedPoints : null,
        totalPoints: a.totalPoints,
        scorePercent: released && a.state !== 'IN_PROGRESS' ? a.scorePercent : null,
        passed: released && a.state === 'GRADED' ? a.passed : null,
        result:
          a.state !== 'IN_PROGRESS'
            ? redactResultForStudent(rawResult, {
                released,
                showCorrectAnswers: exam.showCorrectAnswers,
                showExplanations: exam.showExplanations,
              })
            : null,
      };
    }),
  };
}

function isMaybeJson(v: unknown): unknown {
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  return v;
}

export async function getPublicExamBySlug(
  db: PrismaClient,
  slug: string,
  nowMs: number = Date.now(),
  studentId?: string | null,
) {
  const exam = await db.comprehensiveExam.findUnique({
    where: { slug },
    include: examRelationsInclude,
  });
  if (!exam || exam.status !== 'PUBLISHED') return null;

  const base = serializePublicExam(exam, nowMs);
  const studentStatus = studentId ? await getStudentExamStatus(db, exam, studentId, nowMs) : null;

  let leaderboard: Awaited<ReturnType<typeof getExamLeaderboard>> | null = null;
  if (exam.leaderboardPublic && isResultReleased(exam, nowMs)) {
    leaderboard = await getExamLeaderboard(db, exam.id, nowMs, {
      isAdmin: false,
      studentId: studentId ?? null,
    });
  }

  return {
    ...base,
    serverNow: new Date(nowMs).toISOString(),
    studentStatus,
    leaderboard,
  };
}

export async function startExamAttempt(
  db: PrismaClient,
  studentId: string,
  examId: string,
  nowMs: number = Date.now(),
) {
  return withEntityLocks([`exam-attempt:${examId}:${studentId}`], async () => {
    const exam = await db.comprehensiveExam.findUnique({
      where: { id: examId },
      include: examRelationsInclude,
    });
    if (!exam || exam.status !== 'PUBLISHED') {
      throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }

    let existingInProgress = await db.comprehensiveExamAttempt.findFirst({
      where: { examId, studentId, state: 'IN_PROGRESS' },
      orderBy: { attemptNumber: 'desc' },
    });
    if (
      existingInProgress &&
      nowMs > existingInProgress.effectiveDeadlineAt.getTime() + AUTO_SUBMIT_GRACE_MS
    ) {
      await finalizeExpiredAttemptUnlocked(db, existingInProgress.id, nowMs);
      existingInProgress = await db.comprehensiveExamAttempt.findFirst({
        where: { examId, studentId, state: 'IN_PROGRESS' },
        orderBy: { attemptNumber: 'desc' },
      });
    }
    if (existingInProgress) {
      return getExamAttempt(db, studentId, examId, existingInProgress.id, nowMs, {
        skipFinalize: true,
      });
    }

    const phase = examPhase(exam, nowMs);
    if (phase === 'UPCOMING') {
      throw new ApiError(409, 'EXAM_NOT_STARTED', 'This exam has not started yet.');
    }
    if (phase === 'ENDED') {
      throw new ApiError(409, 'EXAM_ENDED', 'This exam window has closed.');
    }

    const access = await evaluateStudentExamAccess(db, exam, studentId, nowMs);
    if (!access.eligible) {
      throw new ApiError(403, access.reason, 'You are not eligible to start this exam.');
    }

    const attemptsCount = await db.comprehensiveExamAttempt.count({
      where: { examId, studentId },
    });
    if (attemptsCount >= exam.maxAttempts) {
      throw new ApiError(409, 'EXAM_MAX_ATTEMPTS', 'You have reached the maximum number of attempts for this exam.');
    }

    const version = await db.comprehensiveExamVersion.findUnique({
      where: { examId_version: { examId, version: exam.version } },
    });
    if (!version) {
      throw new ApiError(409, 'EXAM_NOT_PUBLISHED', 'No published version is available for this exam.');
    }

    const effectiveDeadlineMs = Math.min(
      nowMs + exam.durationMinutes * 60_000,
      exam.endsAt.getTime(),
    );
    const created = await db.comprehensiveExamAttempt.create({
      data: {
        examId,
        studentId,
        versionId: version.id,
        attemptNumber: attemptsCount + 1,
        state: 'IN_PROGRESS',
        startedAt: new Date(nowMs),
        effectiveDeadlineAt: new Date(effectiveDeadlineMs),
        answers: json([]),
        totalPoints: version.totalPoints,
      },
    });

    return getExamAttempt(db, studentId, examId, created.id, nowMs, { skipFinalize: true });
  });
}

export async function getExamAttempt(
  db: PrismaClient,
  studentId: string,
  examId: string,
  attemptId: string,
  nowMs: number = Date.now(),
  options?: { skipFinalize?: boolean },
) {
  if (!options?.skipFinalize) {
    await finalizeExpiredAttempt(db, attemptId, nowMs);
  }

  const attempt = await db.comprehensiveExamAttempt.findFirst({
    where: { id: attemptId, examId, studentId },
    include: {
      exam: { include: examRelationsInclude },
      version: true,
    },
  });
  if (!attempt) {
    throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Exam attempt not found.');
  }

  const rawContent = parseStoredContent(attempt.version.content);
  const seed = attemptSeed(attempt.id, studentId, examId);
  const safeContent = publicExamContent(
    rawContent,
    seed,
    attempt.exam.shuffleQuestions,
    attempt.exam.shuffleChoices,
  );
  const released = isResultReleased(attempt.exam, nowMs);
  const rawResult = attempt.result ? (isMaybeJson(attempt.result) as ExamGradeResult) : null;

  return {
    id: attempt.id,
    examId: attempt.examId,
    examSlug: attempt.exam.slug,
    examTitleAr: attempt.exam.titleAr,
    examTitleEn: attempt.exam.titleEn,
    instructionsAr: attempt.exam.instructionsAr,
    instructionsEn: attempt.exam.instructionsEn,
    attemptNumber: attempt.attemptNumber,
    state: attempt.state,
    startedAt: attempt.startedAt.toISOString(),
    effectiveDeadlineAt: attempt.effectiveDeadlineAt.toISOString(),
    submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
    autoSubmitted: attempt.autoSubmitted,
    timeSpentSeconds: attempt.timeSpentSeconds,
    tabSwitchCount: attempt.tabSwitchCount,
    draftRevision: attempt.draftRevision,
    serverNow: new Date(nowMs).toISOString(),
    content: safeContent,
    answers: parseStoredAnswers(attempt.answers),
    totalPoints: attempt.totalPoints,
    resultsVisible: released && attempt.state !== 'IN_PROGRESS',
    earnedPoints: released && attempt.state !== 'IN_PROGRESS' ? attempt.earnedPoints : null,
    scorePercent: released && attempt.state !== 'IN_PROGRESS' ? attempt.scorePercent : null,
    passed: released && attempt.state === 'GRADED' ? attempt.passed : null,
    result:
      attempt.state !== 'IN_PROGRESS'
        ? redactResultForStudent(rawResult, {
            released,
            showCorrectAnswers: attempt.exam.showCorrectAnswers,
            showExplanations: attempt.exam.showExplanations,
          })
        : null,
  };
}

export async function saveExamDraft(
  db: PrismaClient,
  studentId: string,
  examId: string,
  attemptId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  await finalizeExpiredAttempt(db, attemptId, nowMs);

  return withEntityLocks([`exam-attempt:${examId}:${studentId}`], async () => {
    const attempt = await db.comprehensiveExamAttempt.findFirst({
      where: { id: attemptId, examId, studentId },
      include: { version: true },
    });
    if (!attempt) {
      throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Exam attempt not found.');
    }
    if (attempt.state !== 'IN_PROGRESS') {
      throw new ApiError(409, 'ATTEMPT_CLOSED', 'This exam attempt has already been submitted.');
    }
    if (nowMs > attempt.effectiveDeadlineAt.getTime() + AUTO_SUBMIT_GRACE_MS) {
      throw new ApiError(409, 'EXAM_TIME_EXPIRED', 'Time limit expired; your saved answers were auto-submitted.');
    }

    const content = parseStoredContent(attempt.version.content);
    const seed = attemptSeed(attempt.id, studentId, examId);
    const validated = validateExamAnswers(
      body.answers,
      content,
      true,
      examEssayImagePrefix(studentId, examId),
      seed,
    );
    const incomingTabSwitches =
      typeof body.tabSwitchCount === 'number' && Number.isInteger(body.tabSwitchCount) && body.tabSwitchCount >= 0
        ? Math.min(9999, Math.max(attempt.tabSwitchCount, body.tabSwitchCount))
        : attempt.tabSwitchCount;

    const updated = await db.comprehensiveExamAttempt.updateMany({
      where: { id: attempt.id, state: 'IN_PROGRESS' },
      data: {
        answers: json(validated),
        tabSwitchCount: incomingTabSwitches,
        draftRevision: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ApiError(409, 'ATTEMPT_CLOSED', 'This exam attempt has already been submitted.');
    }

    return {
      draftRevision: attempt.draftRevision + 1,
      tabSwitchCount: incomingTabSwitches,
      savedAt: new Date(nowMs).toISOString(),
    };
  });
}

export async function submitExamAttempt(
  db: PrismaClient,
  studentId: string,
  examId: string,
  attemptId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
  storage?: StorageClient | null,
) {
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[\w-]{8,100}$/.test(body.idempotencyKey)
      ? body.idempotencyKey
      : `submit-${attemptId}`;

  return withEntityLocks([`exam-attempt:${examId}:${studentId}`], async (signal) => {
    const attempt = await db.comprehensiveExamAttempt.findFirst({
      where: { id: attemptId, examId, studentId },
      include: {
        exam: true,
        version: true,
      },
    });
    if (!attempt) {
      throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Exam attempt not found.');
    }

    if (attempt.state !== 'IN_PROGRESS') {
      const released = isResultReleased(attempt.exam, nowMs);
      const rawResult = attempt.result ? (isMaybeJson(attempt.result) as ExamGradeResult) : null;
      return {
        id: attempt.id,
        state: attempt.state,
        autoSubmitted: attempt.autoSubmitted,
        resultsVisible: released,
        earnedPoints: released ? attempt.earnedPoints : null,
        totalPoints: attempt.totalPoints,
        scorePercent: released ? attempt.scorePercent : null,
        passed: released && attempt.state === 'GRADED' ? attempt.passed : null,
        result: redactResultForStudent(rawResult, {
          released,
          showCorrectAnswers: attempt.exam.showCorrectAnswers,
          showExplanations: attempt.exam.showExplanations,
        }),
        duplicate: true,
      };
    }

    const content = parseStoredContent(attempt.version.content);
    const seed = attemptSeed(attempt.id, studentId, examId);
    const autoSubmitted =
      body.autoSubmit === true || nowMs >= attempt.effectiveDeadlineAt.getTime();
    const rawAnswers = body.answers ?? parseStoredAnswers(attempt.answers);
    const validated = validateExamAnswers(
      rawAnswers,
      content,
      true,
      examEssayImagePrefix(studentId, examId),
      seed,
    );

    const uniqueImageKeys = [
      ...new Set(validated.map((a) => a.image?.storageKey).filter((k): k is string => Boolean(k))),
    ];
    let pendingKeys: string[] = [];
    if (uniqueImageKeys.length) {
      const objects = await db.materialObject.findMany({
        where: { storageKey: { in: uniqueImageKeys }, state: { in: ['PENDING', 'COMMITTED'] } },
        select: { storageKey: true, state: true },
      });
      if (objects.length !== uniqueImageKeys.length) {
        throw new ApiError(400, 'IMAGE_EXPIRED', 'One or more uploaded essay images are missing or expired.');
      }
      pendingKeys = objects.filter((o) => o.state === 'PENDING').map((o) => o.storageKey);
      if (pendingKeys.length && storage) {
        for (const pKey of pendingKeys) {
          const head = await storage.headObject(pKey).catch(() => null);
          const headMime = head?.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
          if (
            !head ||
            head.contentLength <= 0 ||
            head.contentLength > MAX_EXAM_IMAGE_BYTES ||
            !headMime ||
            !ALLOWED_EXAM_IMAGE_MIMES.has(headMime)
          ) {
            throw new ApiError(400, 'VALIDATION_ERROR', 'One or more uploaded essay images are invalid or missing.');
          }
        }
      }
      if (pendingKeys.length) {
        if (signal.aborted) {
          throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Request lock expired; please retry.');
        }
        const committed = await db.materialObject.updateMany({
          where: { storageKey: { in: pendingKeys }, state: 'PENDING' },
          data: { state: 'COMMITTED' },
        });
        if (committed.count !== pendingKeys.length) {
          throw new ApiError(400, 'IMAGE_EXPIRED', 'One or more uploaded essay images expired before submit.');
        }
      }
    }

    const tabSwitchCount =
      typeof body.tabSwitchCount === 'number' && Number.isInteger(body.tabSwitchCount) && body.tabSwitchCount >= 0
        ? Math.min(9999, Math.max(attempt.tabSwitchCount, body.tabSwitchCount))
        : attempt.tabSwitchCount;

    const effectiveSubmitMs = Math.min(nowMs, attempt.effectiveDeadlineAt.getTime());
    const submittedAt = new Date(effectiveSubmitMs);
    const timeSpentSeconds = Math.max(
      1,
      Math.min(
        attempt.exam.durationMinutes * 60,
        Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000),
      ),
    );
    const graded = gradeExamAttempt(content, validated, seed, attempt.exam.passingScorePercent);
    const nextState = graded.hasPendingEssay ? 'PENDING_REVIEW' : 'GRADED';

    if (signal.aborted) {
      if (pendingKeys.length) {
        await db.materialObject
          .updateMany({ where: { storageKey: { in: pendingKeys }, state: 'COMMITTED' }, data: { state: 'PENDING' } })
          .catch(() => undefined);
      }
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Request lock expired; please retry.');
    }

    let updatedCount = 0;
    try {
      const updated = await db.comprehensiveExamAttempt.updateMany({
        where: { id: attempt.id, state: 'IN_PROGRESS' },
        data: {
          answers: json(validated),
          result: json(graded),
          state: nextState,
          submittedAt,
          autoSubmitted,
          timeSpentSeconds,
          tabSwitchCount,
          earnedPoints: graded.earnedPoints,
          totalPoints: graded.totalPoints,
          scorePercent: graded.scorePercent,
          passed: graded.hasPendingEssay ? null : graded.passed,
          submitIdempotencyKey: idempotencyKey,
        },
      });
      updatedCount = updated.count;
    } catch (err) {
      if (pendingKeys.length) {
        await db.materialObject
          .updateMany({ where: { storageKey: { in: pendingKeys }, state: 'COMMITTED' }, data: { state: 'PENDING' } })
          .catch(() => undefined);
      }
      throw err;
    }

    if (updatedCount !== 1) {
      if (pendingKeys.length) {
        await db.materialObject
          .updateMany({ where: { storageKey: { in: pendingKeys }, state: 'COMMITTED' }, data: { state: 'PENDING' } })
          .catch(() => undefined);
      }
      const finalized = await db.comprehensiveExamAttempt.findFirst({
        where: { id: attemptId, examId, studentId },
        include: { exam: true },
      });
      if (!finalized) {
        throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Exam attempt not found.');
      }
      const released = isResultReleased(finalized.exam, nowMs);
      const rawResult = finalized.result ? (isMaybeJson(finalized.result) as ExamGradeResult) : null;
      return {
        id: finalized.id,
        state: finalized.state,
        autoSubmitted: finalized.autoSubmitted,
        resultsVisible: released,
        earnedPoints: released ? finalized.earnedPoints : null,
        totalPoints: finalized.totalPoints,
        scorePercent: released ? finalized.scorePercent : null,
        passed: released && finalized.state === 'GRADED' ? finalized.passed : null,
        result: redactResultForStudent(rawResult, {
          released,
          showCorrectAnswers: finalized.exam.showCorrectAnswers,
          showExplanations: finalized.exam.showExplanations,
        }),
        duplicate: true,
      };
    }

    const released = isResultReleased(attempt.exam, nowMs);
    return {
      id: attempt.id,
      state: nextState,
      autoSubmitted,
      resultsVisible: released,
      earnedPoints: released ? graded.earnedPoints : null,
      totalPoints: graded.totalPoints,
      scorePercent: released ? graded.scorePercent : null,
      passed: released && !graded.hasPendingEssay ? graded.passed : null,
      result: redactResultForStudent(graded, {
        released,
        showCorrectAnswers: attempt.exam.showCorrectAnswers,
        showExplanations: attempt.exam.showExplanations,
      }),
      duplicate: false,
    };
  });
}

export async function getExamLeaderboard(
  db: PrismaClient,
  examId: string,
  nowMs: number,
  opts: { isAdmin: boolean; studentId?: string | null },
) {
  const exam = await db.comprehensiveExam.findUnique({
    where: { id: examId },
    include: examRelationsInclude,
  });
  if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');

  if (!opts.isAdmin) {
    if (exam.status !== 'PUBLISHED') {
      throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }
    if (!exam.leaderboardPublic) {
      throw new ApiError(403, 'LEADERBOARD_PRIVATE', 'Honor roll is currently visible to administrators only.');
    }
    if (!isResultReleased(exam, nowMs)) {
      throw new ApiError(403, 'RESULTS_NOT_RELEASED', 'Honor roll will be available after results are released.');
    }
  }

  // Only finalize expired attempts on admin reads; public GETs must stay read-only.
  if (opts.isAdmin) {
    await finalizeExpiredExamAttempts(db, nowMs, 30, exam.id);
  }

  // Only first graded attempt per student counts for Honor Roll fairness.
  const rows = await db.comprehensiveExamAttempt.findMany({
    where: {
      examId: exam.id,
      attemptNumber: 1,
      state: 'GRADED',
    },
    orderBy: [
      { scorePercent: 'desc' },
      { earnedPoints: 'desc' },
      { timeSpentSeconds: 'asc' },
      { submittedAt: 'asc' },
    ],
    take: opts.isAdmin ? 500 : Math.max(exam.leaderboardLimit, 100),
    select: {
      id: true,
      studentId: true,
      earnedPoints: true,
      totalPoints: true,
      scorePercent: true,
      timeSpentSeconds: true,
      submittedAt: true,
      autoSubmitted: true,
      tabSwitchCount: true,
      student: {
        select: {
          displayName: true,
          ...(opts.isAdmin ? { email: true } : {}),
          studentProfile: {
            select: { governorate: true },
          },
        },
      },
    },
  });

  const ranked = rows.map((row, idx) => ({
    rank: idx + 1,
    displayName: row.student.displayName,
    governorate: row.student.studentProfile?.governorate ?? null,
    scorePercent: row.scorePercent ?? 0,
    earnedPoints: row.earnedPoints ?? 0,
    totalPoints: row.totalPoints,
    timeSpentSeconds: row.timeSpentSeconds ?? 0,
    submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
    ...(opts.isAdmin
      ? {
          attemptId: row.id,
          studentId: row.studentId,
          studentEmail: (row.student as { email?: string }).email ?? '',
          autoSubmitted: row.autoSubmitted,
          tabSwitchCount: row.tabSwitchCount,
        }
      : {}),
  }));

  const myRank = opts.studentId
    ? (() => {
        const idx = rows.findIndex((r) => r.studentId === opts.studentId);
        return idx >= 0 ? ranked[idx]! : null;
      })()
    : null;

  return {
    examId: exam.id,
    titleAr: exam.titleAr,
    titleEn: exam.titleEn,
    grade: exam.grade,
    subject: exam.subject,
    leaderboardPublic: exam.leaderboardPublic,
    leaderboardLimit: exam.leaderboardLimit,
    totalRanked: ranked.length,
    entries: opts.isAdmin ? ranked : ranked.slice(0, exam.leaderboardLimit),
    myRank,
  };
}

// ---------- Media helpers ----------

export async function uploadExamQuestionImage(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  examId: string,
  body: Record<string, unknown>,
): Promise<ExamImageRef> {
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const exam = await db.comprehensiveExam.findUnique({ where: { id: examId }, select: { id: true } });
  if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
  const validated = validateEssayImage(body.filename, body.mime, body.base64);
  const storageKey = `${examQuestionImagePrefix(examId)}${randomUUID()}.${validated.ext}`;
  await db.materialObject.create({ data: { storageKey, state: 'COMMITTED' } });
  try {
    await storage.putObject(storageKey, validated.bytes, validated.mime);
  } catch (err) {
    await db.materialObject.deleteMany({ where: { storageKey } }).catch(() => undefined);
    throw err;
  }
  return {
    storageKey,
    filename: validated.filename,
    mime: validated.mime,
    size: validated.size,
  };
}

export async function uploadExamCover(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  actorId: string,
  examId: string,
  body: Record<string, unknown>,
) {
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const exam = await db.comprehensiveExam.findUnique({ where: { id: examId }, select: { id: true, coverStorageKey: true } });
  if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
  const validated = validateEssayImage(body.filename ?? 'cover.webp', body.mime, body.base64);
  const storageKey = `exam-covers/${examId}/${randomUUID()}.${validated.ext}`;
  await storage.putObject(storageKey, validated.bytes, validated.mime);
  const updated = await db.comprehensiveExam.update({
    where: { id: examId },
    data: {
      coverStorageKey: storageKey,
      coverMime: validated.mime,
      coverUpdatedAt: new Date(),
    },
    select: { id: true, coverStorageKey: true, coverUpdatedAt: true },
  });
  if (exam.coverStorageKey) {
    await storage.deleteObject(exam.coverStorageKey).catch(() => undefined);
  }
  await auditBestEffort(db, {
    actorUserId: actorId,
    action: 'EXAM_COVER_UPDATED',
    entityType: 'ComprehensiveExam',
    entityId: examId,
  });
  return { coverUrl: examCoverUrl(updated) };
}

export async function uploadExamEssayImage(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  studentId: string,
  examId: string,
  body: Record<string, unknown>,
): Promise<ExamImageRef> {
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const activeAttempt = await db.comprehensiveExamAttempt.findFirst({
    where: { examId, studentId, state: 'IN_PROGRESS' },
    select: { id: true },
  });
  if (!activeAttempt) {
    throw new ApiError(403, 'ATTEMPT_NOT_IN_PROGRESS', 'An active exam attempt is required to upload essay images.');
  }
  const validated = validateEssayImage(body.filename, body.mime, body.base64);
  const storageKey = `${examEssayImagePrefix(studentId, examId)}${randomUUID()}.${validated.ext}`;
  await db.materialObject.create({ data: { storageKey, state: 'PENDING' } });
  try {
    await storage.putObject(storageKey, validated.bytes, validated.mime);
  } catch (err) {
    await db.materialObject.deleteMany({ where: { storageKey } }).catch(() => undefined);
    throw err;
  }
  return {
    storageKey,
    filename: validated.filename,
    mime: validated.mime,
    size: validated.size,
  };
}

// ---------- Admin CRUD & Review ----------

function sanitizeSlug(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
  const cleaned = s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!cleaned) return `exam-${randomUUID().slice(0, 8)}`;
  return cleaned;
}

function parseDateField(raw: unknown, label: string): Date {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label} is required.`);
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label} must be a valid ISO date.`);
  }
  return new Date(ms);
}

export async function adminListExams(db: PrismaClient, nowMs: number = Date.now()) {
  const rows = await db.comprehensiveExam.findMany({
    include: {
      ...examRelationsInclude,
      _count: { select: { attempts: true, entitlements: true } },
    },
    orderBy: [{ updatedAt: 'desc' }],
    take: 200,
  });

  const examIds = rows.map((r) => r.id);
  const pendingByExam = new Map<string, number>();
  for (const chunk of chunkForIn(examIds, 2)) {
    const counts = await db.comprehensiveExamAttempt.groupBy({
      by: ['examId'],
      where: { examId: { in: chunk }, state: 'PENDING_REVIEW' },
      _count: { _all: true },
    });
    for (const c of counts) pendingByExam.set(c.examId, c._count._all);
  }

  return rows.map((r) => ({
    ...serializePublicExam(r, nowMs),
    attemptCount: r._count.attempts,
    entitlementCount: r._count.entitlements,
    pendingReviewCount: pendingByExam.get(r.id) ?? 0,
  }));
}

export async function adminGetExam(db: PrismaClient, examId: string, nowMs: number = Date.now()) {
  const row = await db.comprehensiveExam.findUnique({
    where: { id: examId },
    include: {
      ...examRelationsInclude,
      _count: { select: { attempts: true, entitlements: true } },
    },
  });
  if (!row) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
  return {
    ...serializePublicExam(row, nowMs),
    content: parseStoredContent(row.content),
    attemptCount: row._count.attempts,
    entitlementCount: row._count.entitlements,
  };
}

export async function adminSaveExam(
  db: PrismaClient,
  actorId: string,
  examId: string | null,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  const titleAr = reqText(body.titleAr, 200, 'titleAr');
  const titleEn = optText(body.titleEn, 200) ?? titleAr;
  const descriptionAr = optText(body.descriptionAr, 4000) ?? titleAr;
  const descriptionEn = optText(body.descriptionEn, 4000) ?? titleEn;
  const instructionsAr = optText(body.instructionsAr, 8000) ?? '';
  const instructionsEn = optText(body.instructionsEn, 8000) ?? '';
  const slug = sanitizeSlug(body.slug, titleEn);
  const startsAt = parseDateField(body.startsAt, 'startsAt');
  const endsAt = parseDateField(body.endsAt, 'endsAt');
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'endsAt must be after startsAt.');
  }
  const durationMinutes = requireStrictNumber(body.durationMinutes, 'durationMinutes');
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 480) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'durationMinutes must be an integer between 1 and 480.');
  }
  const maxAttempts =
    body.maxAttempts === undefined ? 1 : requireStrictNumber(body.maxAttempts, 'maxAttempts');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'maxAttempts must be between 1 and 20.');
  }
  const passingScorePercent =
    body.passingScorePercent === undefined
      ? 50
      : requireStrictNumber(body.passingScorePercent, 'passingScorePercent');
  if (!Number.isInteger(passingScorePercent) || passingScorePercent < 0 || passingScorePercent > 100) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'passingScorePercent must be between 0 and 100.');
  }
  const accessMode = (body.accessMode ?? 'OPEN_FOR_GRADE') as ExamAccessMode;
  if (!ACCESS_MODES.includes(accessMode)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid accessMode.');
  }
  const pricingMode = (body.pricingMode ?? 'FREE') as ExamPricingMode;
  if (!PRICING_MODES.includes(pricingMode)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid pricingMode.');
  }
  let pricePiastres = 0;
  if (pricingMode === 'PAID') {
    const rawPrice = requireStrictNumber(body.pricePiastres, 'pricePiastres');
    if (!Number.isSafeInteger(rawPrice) || rawPrice < 1 || rawPrice > 100_000_000) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'pricePiastres must be a positive integer for PAID exams.',
      );
    }
    pricePiastres = rawPrice;
  }
  const resultReleaseMode = (body.resultReleaseMode ?? 'AFTER_END') as ExamResultReleaseMode;
  if (!RELEASE_MODES.includes(resultReleaseMode)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid resultReleaseMode.');
  }
  const resultsReleaseAt =
    resultReleaseMode === 'SCHEDULED' && body.resultsReleaseAt
      ? parseDateField(body.resultsReleaseAt, 'resultsReleaseAt')
      : null;
  const leaderboardLimit =
    body.leaderboardLimit === undefined
      ? 10
      : requireStrictNumber(body.leaderboardLimit, 'leaderboardLimit');
  if (!Number.isInteger(leaderboardLimit) || leaderboardLimit < 3 || leaderboardLimit > 50) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'leaderboardLimit must be between 3 and 50.');
  }

  const subjectId = optText(body.subjectId, 64) ?? null;
  const teacherId = optText(body.teacherId, 64) ?? null;
  const grade = optText(body.grade, 64) ?? null;
  const term = body.term !== undefined && body.term !== null && body.term !== '' ? Number(body.term) : null;
  const academicYear = optText(body.academicYear, 32) ?? null;

  const content: ExamContent = body.content
    ? validateExamContent(body.content, examId ? examQuestionImagePrefix(examId) : undefined)
    : { questions: [] };

  const linkedCourseIds = Array.isArray(body.linkedCourseIds)
    ? [...new Set(body.linkedCourseIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))]
    : [];
  const linkedPackageIds = Array.isArray(body.linkedPackageIds)
    ? [...new Set(body.linkedPackageIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))]
    : [];

  const data = {
    slug,
    titleAr,
    titleEn,
    descriptionAr,
    descriptionEn,
    instructionsAr,
    instructionsEn,
    subjectId,
    teacherId,
    grade,
    term: term !== null && Number.isInteger(term) ? term : null,
    academicYear,
    requireGradeMatch: body.requireGradeMatch !== false,
    startsAt,
    endsAt,
    durationMinutes,
    maxAttempts,
    passingScorePercent,
    shuffleQuestions: body.shuffleQuestions === true,
    shuffleChoices: body.shuffleChoices === true,
    resultReleaseMode,
    resultsReleaseAt,
    showCorrectAnswers: body.showCorrectAnswers !== false,
    showExplanations: body.showExplanations !== false,
    leaderboardPublic: body.leaderboardPublic === true,
    leaderboardLimit,
    accessMode,
    pricingMode,
    pricePiastres,
    content: json(content),
  };

  const savedId = await withEntityLocks(examId ? [`exam:${examId}`] : [], async () => {
    let id = examId;
    try {
      if (id) {
        await db.comprehensiveExam.update({ where: { id }, data });
      } else {
        const created = await db.comprehensiveExam.create({ data });
        id = created.id;
      }
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (e?.code === 'P2002' || String(e?.message ?? '').includes('UNIQUE constraint failed')) {
        throw new ApiError(409, 'EXAM_SLUG_TAKEN', 'An exam with this slug already exists.');
      }
      throw err;
    }

    await db.comprehensiveExamCourseLink.deleteMany({ where: { examId: id } });
    if (linkedCourseIds.length) {
      for (const courseId of linkedCourseIds) {
        await db.comprehensiveExamCourseLink
          .create({ data: { examId: id, courseId } })
          .catch(() => undefined);
      }
    }

    await db.comprehensiveExamPackageLink.deleteMany({ where: { examId: id } });
    if (linkedPackageIds.length) {
      for (const packageId of linkedPackageIds) {
        await db.comprehensiveExamPackageLink
          .create({ data: { examId: id, packageId } })
          .catch(() => undefined);
      }
    }

    await auditBestEffort(db, {
      actorUserId: actorId,
      action: examId ? 'EXAM_UPDATED' : 'EXAM_CREATED',
      entityType: 'ComprehensiveExam',
      entityId: id,
    });
    return id;
  });

  return adminGetExam(db, savedId, nowMs);
}

export async function adminPublishExam(
  db: PrismaClient,
  actorId: string,
  examId: string,
  action: 'PUBLISH' | 'ARCHIVE',
  nowMs: number = Date.now(),
) {
  return withEntityLocks([`exam:${examId}`], async () => {
    const exam = await db.comprehensiveExam.findUnique({ where: { id: examId } });
    if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');

    if (action === 'ARCHIVE') {
      await db.comprehensiveExam.update({
        where: { id: examId },
        data: { status: 'ARCHIVED' },
      });
      await auditBestEffort(db, {
        actorUserId: actorId,
        action: 'EXAM_ARCHIVED',
        entityType: 'ComprehensiveExam',
        entityId: examId,
      });
      return adminGetExam(db, examId, nowMs);
    }

    const validated = validateExamContent(parseStoredContent(exam.content), examQuestionImagePrefix(examId));
    const totalPoints = computeExamTotalPoints(validated);
    const nextVersion = exam.version + 1;

    await db.comprehensiveExamVersion.create({
      data: {
        examId,
        version: nextVersion,
        content: json(validated),
        totalPoints,
        questionCount: validated.questions.length,
      },
    });
    try {
      await db.comprehensiveExam.update({
        where: { id: examId },
        data: {
          status: 'PUBLISHED',
          version: nextVersion,
          publishedAt: exam.publishedAt ?? new Date(nowMs),
        },
      });
    } catch (err) {
      await db.comprehensiveExamVersion
        .deleteMany({ where: { examId, version: nextVersion } })
        .catch(() => undefined);
      throw err;
    }

    await auditBestEffort(db, {
      actorUserId: actorId,
      action: 'EXAM_PUBLISHED',
      entityType: 'ComprehensiveExam',
      entityId: examId,
      metadata: { version: nextVersion, questionCount: validated.questions.length },
    });
    return adminGetExam(db, examId, nowMs);
  });
}

export async function adminToggleLeaderboard(
  db: PrismaClient,
  actorId: string,
  examId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  const leaderboardPublic = Boolean(body.leaderboardPublic);
  let leaderboardLimit: number | undefined;
  if (body.leaderboardLimit !== undefined) {
    const rawLimit = requireStrictNumber(body.leaderboardLimit, 'leaderboardLimit');
    if (!Number.isInteger(rawLimit) || rawLimit < 3 || rawLimit > 50) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'leaderboardLimit must be an integer between 3 and 50.',
      );
    }
    leaderboardLimit = rawLimit;
  }

  return withEntityLocks([`exam:${examId}`], async () => {
    const existing = await db.comprehensiveExam.findUnique({ where: { id: examId }, select: { id: true } });
    if (!existing) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    await db.comprehensiveExam.update({
      where: { id: examId },
      data: {
        leaderboardPublic,
        ...(leaderboardLimit !== undefined ? { leaderboardLimit } : {}),
      },
    });
    await auditBestEffort(db, {
      actorUserId: actorId,
      action: 'EXAM_LEADERBOARD_TOGGLED',
      entityType: 'ComprehensiveExam',
      entityId: examId,
      metadata: { leaderboardPublic },
    });
    return adminGetExam(db, examId, nowMs);
  });
}

export async function adminDeleteExam(db: PrismaClient, actorId: string, examId: string) {
  return withEntityLocks([`exam:${examId}`], async () => {
    const existing = await db.comprehensiveExam.findUnique({ where: { id: examId }, select: { id: true } });
    if (!existing) {
      throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }
    const [attempts, entitlements] = await Promise.all([
      db.comprehensiveExamAttempt.count({ where: { examId } }),
      db.comprehensiveExamEntitlement.count({ where: { examId } }),
    ]);
    if (attempts > 0 || entitlements > 0) {
      throw new ApiError(409, 'EXAM_HAS_ACTIVITY', 'Cannot delete an exam that already has student attempts or purchases. Archive it instead.');
    }
    try {
      await db.comprehensiveExam.delete({ where: { id: examId } });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2025') {
        throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      throw err;
    }
    await auditBestEffort(db, {
      actorUserId: actorId,
      action: 'EXAM_DELETED',
      entityType: 'ComprehensiveExam',
      entityId: examId,
    });
    return { deleted: true };
  });
}

export async function adminListExamAttempts(
  db: PrismaClient,
  examId: string,
  nowMs: number,
  stateFilter?: string,
) {
  await finalizeExpiredExamAttempts(db, nowMs, 30, examId);
  const where = {
    examId,
    ...(stateFilter && ['IN_PROGRESS', 'PENDING_REVIEW', 'GRADED'].includes(stateFilter)
      ? { state: stateFilter }
      : {}),
  };
  const rows = await db.comprehensiveExamAttempt.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }],
    take: 300,
    select: {
      id: true,
      attemptNumber: true,
      state: true,
      startedAt: true,
      effectiveDeadlineAt: true,
      submittedAt: true,
      autoSubmitted: true,
      timeSpentSeconds: true,
      tabSwitchCount: true,
      earnedPoints: true,
      totalPoints: true,
      scorePercent: true,
      passed: true,
      reviewedAt: true,
      student: {
        select: {
          id: true,
          displayName: true,
          email: true,
          studentProfile: { select: { governorate: true, schoolYear: true } },
        },
      },
    },
  });

  const graded = rows.filter((r) => r.state === 'GRADED' && r.scorePercent !== null);
  const avgScore =
    graded.length > 0
      ? Math.round(graded.reduce((s, r) => s + (r.scorePercent ?? 0), 0) / graded.length)
      : null;
  const passCount = graded.filter((r) => r.passed === true).length;

  return {
    summary: {
      totalAttempts: rows.length,
      gradedCount: graded.length,
      pendingReviewCount: rows.filter((r) => r.state === 'PENDING_REVIEW').length,
      inProgressCount: rows.filter((r) => r.state === 'IN_PROGRESS').length,
      autoSubmittedCount: rows.filter((r) => r.autoSubmitted).length,
      averageScorePercent: avgScore,
      passRatePercent: graded.length > 0 ? Math.round((passCount / graded.length) * 100) : null,
    },
    attempts: rows.map((r) => ({
      id: r.id,
      attemptNumber: r.attemptNumber,
      state: r.state,
      startedAt: r.startedAt.toISOString(),
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      autoSubmitted: r.autoSubmitted,
      timeSpentSeconds: r.timeSpentSeconds,
      tabSwitchCount: r.tabSwitchCount,
      earnedPoints: r.earnedPoints,
      totalPoints: r.totalPoints,
      scorePercent: r.scorePercent,
      passed: r.passed,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      student: {
        id: r.student.id,
        displayName: r.student.displayName,
        email: r.student.email,
        governorate: r.student.studentProfile?.governorate ?? null,
        schoolYear: r.student.studentProfile?.schoolYear ?? null,
      },
    })),
  };
}

export async function adminGetExamAttemptDetail(
  db: PrismaClient,
  examId: string,
  attemptId: string,
) {
  const attempt = await db.comprehensiveExamAttempt.findFirst({
    where: { id: attemptId, examId },
    include: {
      exam: { select: { id: true, titleAr: true, titleEn: true, passingScorePercent: true } },
      version: true,
      student: {
        select: {
          id: true,
          displayName: true,
          email: true,
          studentProfile: { select: { governorate: true, schoolYear: true } },
        },
      },
    },
  });
  if (!attempt) throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');

  return {
    id: attempt.id,
    examId: attempt.examId,
    examTitleAr: attempt.exam.titleAr,
    examTitleEn: attempt.exam.titleEn,
    attemptNumber: attempt.attemptNumber,
    state: attempt.state,
    startedAt: attempt.startedAt.toISOString(),
    submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
    autoSubmitted: attempt.autoSubmitted,
    timeSpentSeconds: attempt.timeSpentSeconds,
    tabSwitchCount: attempt.tabSwitchCount,
    earnedPoints: attempt.earnedPoints,
    totalPoints: attempt.totalPoints,
    scorePercent: attempt.scorePercent,
    passed: attempt.passed,
    student: {
      id: attempt.student.id,
      displayName: attempt.student.displayName,
      email: attempt.student.email,
      governorate: attempt.student.studentProfile?.governorate ?? null,
      schoolYear: attempt.student.studentProfile?.schoolYear ?? null,
    },
    content: parseStoredContent(attempt.version.content),
    answers: parseStoredAnswers(attempt.answers) as ExamAnswer[],
    result: attempt.result ? (isMaybeJson(attempt.result) as ExamGradeResult) : null,
  };
}

export async function adminReviewExamAttempt(
  db: PrismaClient,
  actorId: string,
  examId: string,
  attemptId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  if (!Array.isArray(body.reviews) || body.reviews.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'reviews array is required.');
  }
  const reviews: EssayReviewItem[] = body.reviews.map((item) => {
    const o = asObject(item, 'Review item');
    const questionId = reqText(o.questionId, 100, 'questionId');
    const earnedPoints = requireStrictNumber(o.earnedPoints, 'earnedPoints');
    if (earnedPoints < 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'earnedPoints must be a non-negative number.');
    }
    return {
      questionId,
      earnedPoints,
      ...(typeof o.feedbackAr === 'string' ? { feedbackAr: o.feedbackAr.slice(0, 2000) } : {}),
      ...(typeof o.feedbackEn === 'string' ? { feedbackEn: o.feedbackEn.slice(0, 2000) } : {}),
    };
  });

  const owner = await db.comprehensiveExamAttempt.findFirst({
    where: { id: attemptId, examId },
    select: { studentId: true },
  });
  if (!owner) throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');

  return withEntityLocks([`exam-attempt:${examId}:${owner.studentId}`], async () => {
    const attempt = await db.comprehensiveExamAttempt.findFirst({
      where: { id: attemptId, examId },
      include: {
        exam: { select: { passingScorePercent: true } },
        version: true,
      },
    });
    if (!attempt) throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    if (attempt.state === 'IN_PROGRESS') {
      throw new ApiError(409, 'ATTEMPT_IN_PROGRESS', 'Cannot grade an attempt that is still in progress.');
    }
    if (Object.prototype.hasOwnProperty.call(body, 'expectedReviewedAt')) {
      const currentReviewedAt = attempt.reviewedAt ? attempt.reviewedAt.toISOString() : null;
      const expectedRaw = body.expectedReviewedAt;
      if (expectedRaw !== null && (typeof expectedRaw !== 'string' || Number.isNaN(Date.parse(expectedRaw)))) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'expectedReviewedAt must be an ISO date string or null.');
      }
      const expectedIso = expectedRaw === null ? null : new Date(expectedRaw).toISOString();
      if (currentReviewedAt !== expectedIso) {
        throw new ApiError(
          409,
          'REVIEW_CONFLICT',
          'This attempt was reviewed by another administrator. Reload before saving.',
        );
      }
    } else if (
      attempt.state === 'GRADED' &&
      attempt.reviewedByUserId &&
      attempt.reviewedByUserId !== actorId &&
      body.forceOverwrite !== true
    ) {
      throw new ApiError(
        409,
        'REVIEW_CONFLICT',
        'Another reviewer already graded this attempt. Reload before overwriting.',
      );
    }

    const content = parseStoredContent(attempt.version.content);
    const seed = attemptSeed(attempt.id, attempt.studentId, examId);
    const baseResult = attempt.result
      ? (isMaybeJson(attempt.result) as ExamGradeResult)
      : gradeExamAttempt(content, parseStoredAnswers(attempt.answers), seed, attempt.exam.passingScorePercent);

    const updatedResult = applyEssayReviews(
      baseResult,
      content,
      attempt.exam.passingScorePercent,
      reviews,
    );
    const nextState = updatedResult.hasPendingEssay ? 'PENDING_REVIEW' : 'GRADED';

    await db.comprehensiveExamAttempt.update({
      where: { id: attempt.id },
      data: {
        result: json(updatedResult),
        state: nextState,
        earnedPoints: updatedResult.earnedPoints,
        totalPoints: updatedResult.totalPoints,
        scorePercent: updatedResult.scorePercent,
        passed: updatedResult.hasPendingEssay ? null : updatedResult.passed,
        reviewedByUserId: actorId,
        reviewedAt: new Date(nowMs),
      },
    });

    await auditBestEffort(db, {
      actorUserId: actorId,
      action: 'EXAM_ATTEMPT_GRADED',
      entityType: 'ComprehensiveExamAttempt',
      entityId: attempt.id,
      metadata: {
        examId,
        earnedPoints: updatedResult.earnedPoints,
        totalPoints: updatedResult.totalPoints,
        scorePercent: updatedResult.scorePercent,
      },
    });

    return adminGetExamAttemptDetail(db, examId, attemptId);
  });
}

const EXAM_EXPORT_BATCH_SIZE = 250;
const EXAM_EXPORT_MAX_ROWS = 10_000;

export async function adminExportExamAttempts(
  db: PrismaClient,
  examId: string,
  nowMs: number = Date.now(),
  batchSize: number = EXAM_EXPORT_BATCH_SIZE,
) {
  await finalizeExpiredExamAttempts(db, nowMs, 30, examId);
  const attempts: Awaited<ReturnType<typeof adminListExamAttempts>>['attempts'] = [];
  let cursorId: string | undefined;
  let truncated = false;

  while (attempts.length < EXAM_EXPORT_MAX_ROWS) {
    const remaining = EXAM_EXPORT_MAX_ROWS - attempts.length;
    const take = remaining <= batchSize ? remaining + 1 : batchSize;
    const rows = await db.comprehensiveExamAttempt.findMany({
      where: { examId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: {
        id: true,
        attemptNumber: true,
        state: true,
        startedAt: true,
        effectiveDeadlineAt: true,
        submittedAt: true,
        autoSubmitted: true,
        timeSpentSeconds: true,
        tabSwitchCount: true,
        earnedPoints: true,
        totalPoints: true,
        scorePercent: true,
        passed: true,
        reviewedAt: true,
        student: {
          select: {
            id: true,
            displayName: true,
            email: true,
            studentProfile: { select: { governorate: true, schoolYear: true } },
          },
        },
      },
    });
    if (rows.length === 0) break;

    const pageRows = rows.length > remaining ? rows.slice(0, remaining) : rows;
    if (rows.length > remaining) {
      truncated = true;
    }

    for (const r of pageRows) {
      attempts.push({
        id: r.id,
        attemptNumber: r.attemptNumber,
        state: r.state,
        startedAt: r.startedAt.toISOString(),
        submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
        autoSubmitted: r.autoSubmitted,
        timeSpentSeconds: r.timeSpentSeconds,
        tabSwitchCount: r.tabSwitchCount,
        earnedPoints: r.earnedPoints,
        totalPoints: r.totalPoints,
        scorePercent: r.scorePercent,
        passed: r.passed,
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
        student: {
          id: r.student.id,
          displayName: r.student.displayName,
          email: r.student.email,
          governorate: r.student.studentProfile?.governorate ?? null,
          schoolYear: r.student.studentProfile?.schoolYear ?? null,
        },
      });
    }

    cursorId = pageRows[pageRows.length - 1]?.id;
    if (rows.length < take || !cursorId || truncated) break;
  }

  return { attempts, truncated };
}

export function formatAttemptsCsv(
  attempts: Awaited<ReturnType<typeof adminListExamAttempts>>['attempts'],
): string {
  const esc = (v: unknown): string => {
    const s = String(v ?? '');
    const safe = /^(?:[\t\r\n]|[\s\u00A0]*[=+\-@])/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = [
    'Rank/Attempt',
    'Student Name',
    'Email',
    'Governorate',
    'Grade',
    'State',
    'Score %',
    'Earned Points',
    'Total Points',
    'Passed',
    'Time Spent (s)',
    'Auto Submitted',
    'Tab Switches',
    'Submitted At',
  ];
  const lines = [header.map(esc).join(',')];
  for (const a of attempts) {
    lines.push(
      [
        a.attemptNumber,
        a.student.displayName,
        a.student.email,
        a.student.governorate ?? '',
        a.student.schoolYear ?? '',
        a.state,
        a.scorePercent ?? '',
        a.earnedPoints ?? '',
        a.totalPoints,
        a.passed === null ? '' : a.passed ? 'YES' : 'NO',
        a.timeSpentSeconds ?? '',
        a.autoSubmitted ? 'YES' : 'NO',
        a.tabSwitchCount,
        a.submittedAt ?? '',
      ]
        .map(esc)
        .join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export { isValidExamStorageKey };
