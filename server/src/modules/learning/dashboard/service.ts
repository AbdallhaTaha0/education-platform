/**
 * Student dashboard aggregation (M5).
 *
 * Returns only courses the student actually owns a subscription for. Active
 * and expired are separated on backend time, never on browser time. "Continue
 * learning" points at the most recently accessed incomplete lesson that is
 * still playable, so the UI never offers a lesson the API would refuse.
 */
import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { evaluateEntitlement } from '../access/entitlement.js';
import { aggregateProgress } from '../progress/validation.js';
import type { EntitlementDecision } from '../types.js';

export type DashboardNextAction =
  | {
      kind: 'RESUME_LESSON';
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
      positionSeconds: number;
    }
  | {
      kind: 'COMPLETE_ASSESSMENT';
      assessmentId: string;
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
    }
  | {
      kind: 'START_LESSON';
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
    }
  | { kind: 'COMPLETED' };

export interface DashboardStudySummary {
  watchSecondsLast7Days: number;
  lessonsCompletedLast7Days: number;
  assessmentsPassedLast7Days: number;
  streakDays: number;
  activeDaysLast7Days: number;
}

export interface DashboardSubscription {
  courseId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  expiresAt: string | null;
  availableForLearning: boolean;
  academic?: {
    grade: string | null;
    academicYear: string | null;
    term: number | null;
    courseKind: string | null;
    teachingMonth: string | null;
  };
  state: 'ACTIVE' | 'EXPIRED';
  percentComplete: number;
  totalLessons: number;
  completedLessons: number;
  lastLessonId: string | null;
  lastAccessedAt: string | null;
  remainingDurationSeconds: number | null;
  requiredAssessmentsTotal: number;
  requiredAssessmentsPassed: number;
  pendingReviewAssessments: number;
  needsRetryAssessments: number;
  nextAction: DashboardNextAction | null;
}

export interface UpcomingPackageSlot {
  purchaseId: string;
  position: number;
  packageId: string;
  packageTitleAr: string;
  packageTitleEn: string;
  teachingMonth: string | null;
  subject: { nameAr: string | null; nameEn: string | null };
  teacher: { nameAr: string | null; nameEn: string | null };
  endsAt: string;
}

export interface DashboardPayload {
  active: DashboardSubscription[];
  expired: DashboardSubscription[];
  upcomingPackageSlots: UpcomingPackageSlot[];
  walletBalancePiastres: number | null;
  studySummary: DashboardStudySummary;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CAIRO_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function cairoDayKey(date: Date): string {
  const parts = CAIRO_DAY_FORMATTER.formatToParts(date);
  let y = '0000';
  let m = '01';
  let d = '01';
  for (const p of parts) {
    if (p.type === 'year') y = p.value;
    else if (p.type === 'month') m = p.value;
    else if (p.type === 'day') d = p.value;
  }
  return `${y}-${m}-${d}`;
}

function stepDayKeyBack(dayKey: string, daysBack: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y!, m! - 1, d! - daysBack, 12));
  const yy = String(utc.getUTCFullYear()).padStart(4, '0');
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Pure weekly watch time, completions, and Cairo-day study streak. */
export function computeStudySummary(input: {
  nowMs: number;
  viewSessions: ReadonlyArray<{ startedAt: Date; playedMilliseconds: number }>;
  completedDates: readonly Date[];
  passedDates: readonly Date[];
}): DashboardStudySummary {
  const sevenDaysAgoMs = input.nowMs - 7 * DAY_MS;
  const activeDays = new Set<string>();
  let watchMsLast7 = 0;

  for (const session of input.viewSessions) {
    if (session.playedMilliseconds > 0) {
      activeDays.add(cairoDayKey(session.startedAt));
      if (session.startedAt.getTime() >= sevenDaysAgoMs) {
        watchMsLast7 += session.playedMilliseconds;
      }
    }
  }

  let lessonsCompletedLast7Days = 0;
  for (const dt of input.completedDates) {
    activeDays.add(cairoDayKey(dt));
    if (dt.getTime() >= sevenDaysAgoMs) lessonsCompletedLast7Days += 1;
  }

  let assessmentsPassedLast7Days = 0;
  for (const dt of input.passedDates) {
    activeDays.add(cairoDayKey(dt));
    if (dt.getTime() >= sevenDaysAgoMs) assessmentsPassedLast7Days += 1;
  }

  const todayKey = cairoDayKey(new Date(input.nowMs));
  const yesterdayKey = stepDayKeyBack(todayKey, 1);

  let activeDaysLast7Days = 0;
  for (let i = 0; i < 7; i += 1) {
    if (activeDays.has(stepDayKeyBack(todayKey, i))) activeDaysLast7Days += 1;
  }

  // Allow streak to continue if the student studied yesterday and hasn't started today yet.
  let streakDays = 0;
  const startKey = activeDays.has(todayKey)
    ? todayKey
    : activeDays.has(yesterdayKey)
      ? yesterdayKey
      : null;
  if (startKey !== null) {
    for (let i = 0; i < 31; i += 1) {
      if (activeDays.has(stepDayKeyBack(startKey, i))) streakDays += 1;
      else break;
    }
  }

  return {
    watchSecondsLast7Days: Math.round(watchMsLast7 / 1000),
    lessonsCompletedLast7Days,
    assessmentsPassedLast7Days,
    streakDays,
    activeDaysLast7Days,
  };
}

export interface CourseLessonSummaryInput {
  id: string;
  titleAr: string;
  titleEn: string;
  sectionPosition: number;
  lessonPosition: number;
  playable: boolean;
  durationSeconds: number | null;
  requiredAssessmentIds: readonly string[];
}

export interface CourseProgressRowInput {
  lessonId: string;
  positionSeconds: number;
  completedAt: Date | null;
  lastAccessedAt: Date;
}

/** Remaining video seconds across incomplete lessons (null if no incomplete lesson has known duration). */
export function computeRemainingDurationSeconds(
  lessons: readonly CourseLessonSummaryInput[],
  progressByLesson: ReadonlyMap<string, CourseProgressRowInput>,
): number | null {
  let hasIncomplete = false;
  let hasKnownDuration = false;
  let totalRemaining = 0;
  for (const lesson of lessons) {
    const progress = progressByLesson.get(lesson.id);
    if (progress?.completedAt !== null && progress !== undefined) continue;
    hasIncomplete = true;
    if (lesson.durationSeconds !== null && lesson.durationSeconds > 0) {
      hasKnownDuration = true;
      const watched = progress ? Math.max(0, Math.min(progress.positionSeconds, lesson.durationSeconds)) : 0;
      totalRemaining += Math.max(0, lesson.durationSeconds - watched);
    }
  }
  if (!hasIncomplete) return 0;
  return hasKnownDuration ? Math.round(totalRemaining) : null;
}

/** Smart next-step CTA for an active, learnable course. */
export function computeCourseNextAction(input: {
  orderedLessons: readonly CourseLessonSummaryInput[];
  progressRowsDesc: readonly CourseProgressRowInput[];
  passedAssessmentIds: ReadonlySet<string>;
  pendingReviewAssessmentIds: ReadonlySet<string>;
  preservedLessonIds: ReadonlySet<string>;
}): DashboardNextAction | null {
  const {
    orderedLessons,
    progressRowsDesc,
    passedAssessmentIds,
    pendingReviewAssessmentIds,
    preservedLessonIds,
  } = input;
  if (orderedLessons.length === 0) return null;

  const progressByLesson = new Map(progressRowsDesc.map((r) => [r.lessonId, r]));
  const earned = new Set<string>([...passedAssessmentIds, ...pendingReviewAssessmentIds]);
  const furthestPreserved = orderedLessons.reduce(
    (idx, l, i) => (preservedLessonIds.has(l.id) ? i : idx),
    -1,
  );

  const pendingBlockers: Array<{ assessmentId: string; lesson: CourseLessonSummaryInput }> = [];
  const blockedByLesson = new Map<string, { assessmentId: string; lesson: CourseLessonSummaryInput } | null>();

  orderedLessons.forEach((lesson, i) => {
    const blocker = preservedLessonIds.has(lesson.id) ? null : (pendingBlockers[0] ?? null);
    blockedByLesson.set(lesson.id, blocker);
    if (i >= furthestPreserved) {
      for (const assessmentId of lesson.requiredAssessmentIds) {
        if (!earned.has(assessmentId)) {
          pendingBlockers.push({ assessmentId, lesson });
        }
      }
    }
  });

  // 1. Prefer resuming the most recently accessed incomplete, unlocked, playable lesson with saved progress.
  const lessonById = new Map(orderedLessons.map((l) => [l.id, l]));
  for (const row of progressRowsDesc) {
    if (row.completedAt !== null || row.positionSeconds <= 0) continue;
    const lesson = lessonById.get(row.lessonId);
    if (!lesson || !lesson.playable) continue;
    if (blockedByLesson.get(lesson.id) === null) {
      return {
        kind: 'RESUME_LESSON',
        lessonId: lesson.id,
        lessonTitleAr: lesson.titleAr,
        lessonTitleEn: lesson.titleEn,
        positionSeconds: Math.round(row.positionSeconds),
      };
    }
  }

  // 2. Otherwise walk in course order to find the first incomplete lesson (or what blocks it).
  for (const lesson of orderedLessons) {
    const progress = progressByLesson.get(lesson.id);
    if (progress?.completedAt !== null && progress !== undefined) continue;
    const blocker = blockedByLesson.get(lesson.id);
    if (blocker) {
      return {
        kind: 'COMPLETE_ASSESSMENT',
        assessmentId: blocker.assessmentId,
        lessonId: blocker.lesson.id,
        lessonTitleAr: blocker.lesson.titleAr,
        lessonTitleEn: blocker.lesson.titleEn,
      };
    }
    if (lesson.playable) {
      return {
        kind: 'START_LESSON',
        lessonId: lesson.id,
        lessonTitleAr: lesson.titleAr,
        lessonTitleEn: lesson.titleEn,
      };
    }
  }

  // 3. All lessons completed: check if any required assessment (e.g. final quiz) still needs to be passed.
  for (const lesson of orderedLessons) {
    for (const assessmentId of lesson.requiredAssessmentIds) {
      if (!earned.has(assessmentId)) {
        return {
          kind: 'COMPLETE_ASSESSMENT',
          assessmentId,
          lessonId: lesson.id,
          lessonTitleAr: lesson.titleAr,
          lessonTitleEn: lesson.titleEn,
        };
      }
    }
  }

  const allCompleted = orderedLessons.every((l) => progressByLesson.get(l.id)?.completedAt != null);
  return allCompleted ? { kind: 'COMPLETED' } : null;
}

export async function loadDashboard(
  prisma: PrismaClient,
  studentId: string,
  nowMs: number,
): Promise<DashboardPayload> {
  const subscriptions = await prisma.subscription.findMany({
    where: { studentId, revokedAt: null },
    orderBy: { expiresAt: 'desc' },
    select: { courseId: true, startsAt: true, expiresAt: true },
  });
  const wallet = await prisma.wallet.findUnique({
    where: { userId: studentId },
    select: { balancePiastres: true },
  });
  const courseIds = [...new Set(subscriptions.map((s) => s.courseId))];
  const courseChunks = chunkForIn(courseIds, 1);
  const courses = (
    await Promise.all(
      courseChunks.map((idChunk) =>
        prisma.course.findMany({
          where: { id: { in: idChunk } },
          select: {
            id: true,
            slug: true,
            titleAr: true,
            titleEn: true,
            grade: true,
            academicYear: true,
            term: true,
            courseKind: true,
            teachingMonth: true,
            status: true,
            deletionRequestedAt: true,
          },
        }),
      ),
    )
  ).flat();
  const courseById = new Map(courses.map((c) => [c.id, c]));

  // One row per course; union of purchases decides the effective expiry.
  const byCourse = new Map<string, typeof subscriptions>();
  for (const sub of subscriptions) {
    const list = byCourse.get(sub.courseId) ?? [];
    list.push(sub);
    byCourse.set(sub.courseId, list);
  }

  const active: DashboardSubscription[] = [];
  const expired: DashboardSubscription[] = [];

  const enrolledCourseIds = [...byCourse.keys()];
  const thirtyDaysAgo = new Date(nowMs - 30 * DAY_MS);

  const enrolledChunks = chunkForIn(enrolledCourseIds, 4);
  const [
    allProgressRows,
    allLessons,
    allPasses,
    allActiveSubmissions,
    allPreservedUnlocks,
    recentViewSessions,
  ] = enrolledCourseIds.length
    ? await Promise.all([
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.lessonProgress.findMany({
              where: { studentId, courseId: { in: courseChunk } },
              select: {
                courseId: true,
                lessonId: true,
                positionSeconds: true,
                completedAt: true,
                lastAccessedAt: true,
              },
              orderBy: { lastAccessedAt: 'desc' },
            }),
          ),
        ).then((pages) =>
          pages.flat().sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime()),
        ),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.lesson.findMany({
              where: { section: { courseId: { in: courseChunk } } },
              select: {
                id: true,
                titleAr: true,
                titleEn: true,
                position: true,
                section: { select: { courseId: true, position: true } },
                media: { select: { status: true, externalAssetId: true, durationSeconds: true } },
                assessments: {
                  where: { status: 'PUBLISHED', required: true },
                  select: { id: true },
                },
              },
            }),
          ),
        ).then((pages) => pages.flat()),
        prisma.assessmentPass.findMany({
          where: { studentId },
          select: { assessmentId: true, passedAt: true },
        }),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.assessmentSubmission.findMany({
              where: {
                studentId,
                state: { in: ['PENDING_REVIEW', 'INCORRECT'] },
                assessment: {
                  status: 'PUBLISHED',
                  required: true,
                  lesson: { section: { courseId: { in: courseChunk } } },
                },
              },
              select: { assessmentId: true, state: true },
            }),
          ),
        ).then((pages) => pages.flat()),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.preservedLessonUnlock.findMany({
              where: { studentId, lesson: { section: { courseId: { in: courseChunk } } } },
              select: { lessonId: true },
            }),
          ),
        ).then((pages) => pages.flat()),
        prisma.m10VideoViewSession.findMany({
          where: { studentId, startedAt: { gte: thirtyDaysAgo } },
          select: { startedAt: true, playedMilliseconds: true },
        }),
      ])
    : [[], [], [], [], [], []];

  const progressByCourse = new Map<string, typeof allProgressRows>();
  for (const row of allProgressRows) {
    const arr = progressByCourse.get(row.courseId) ?? [];
    arr.push(row);
    progressByCourse.set(row.courseId, arr);
  }

  const lessonsByCourse = new Map<string, CourseLessonSummaryInput[]>();
  const playableByCourse = new Map<string, Set<string>>();
  for (const l of allLessons) {
    const cid = l.section.courseId;
    const playable = Boolean(l.media && l.media.status === 'READY' && l.media.externalAssetId !== '');
    const list = lessonsByCourse.get(cid) ?? [];
    list.push({
      id: l.id,
      titleAr: l.titleAr,
      titleEn: l.titleEn,
      sectionPosition: l.section.position,
      lessonPosition: l.position,
      playable,
      durationSeconds: l.media?.durationSeconds ?? null,
      requiredAssessmentIds: l.assessments.map((a) => a.id),
    });
    lessonsByCourse.set(cid, list);
    if (playable) {
      let set = playableByCourse.get(cid);
      if (!set) {
        set = new Set<string>();
        playableByCourse.set(cid, set);
      }
      set.add(l.id);
    }
  }
  for (const list of lessonsByCourse.values()) {
    list.sort((a, b) => a.sectionPosition - b.sectionPosition || a.lessonPosition - b.lessonPosition);
  }

  const passedAssessmentIds = new Set(allPasses.map((p) => p.assessmentId));
  const pendingReviewIds = new Set(
    allActiveSubmissions.filter((s) => s.state === 'PENDING_REVIEW').map((s) => s.assessmentId),
  );
  const incorrectIds = new Set(
    allActiveSubmissions.filter((s) => s.state === 'INCORRECT').map((s) => s.assessmentId),
  );
  const preservedLessonIds = new Set(allPreservedUnlocks.map((p) => p.lessonId));

  for (const [courseId, rows] of byCourse) {
    const decision = evaluateEntitlement(rows, courseId, nowMs);
    const head = rows[0];
    const course = courseById.get(courseId);
    if (head === undefined || course === undefined) continue;
    const progressRows = progressByCourse.get(courseId) ?? [];
    const orderedLessons = lessonsByCourse.get(courseId) ?? [];
    const playable = playableByCourse.get(courseId) ?? new Set<string>();
    const completedIds = progressRows.filter((r) => r.completedAt !== null).map((r) => r.lessonId);
    const resume = progressRows.find((r) => r.completedAt === null && playable.has(r.lessonId));
    const progress = {
      ...aggregateProgress({
        totalLessons: orderedLessons.length,
        completedLessonIds: completedIds,
        lastAccessedLessonId: resume?.lessonId ?? null,
      }),
      lastAccessedAt: progressRows[0]?.lastAccessedAt?.toISOString() ?? null,
    };

    const progressByLesson = new Map(progressRows.map((r) => [r.lessonId, r]));
    const courseRequiredIds = new Set(orderedLessons.flatMap((l) => l.requiredAssessmentIds));
    let requiredAssessmentsPassed = 0;
    let pendingReviewAssessments = 0;
    let needsRetryAssessments = 0;
    for (const assessmentId of courseRequiredIds) {
      if (passedAssessmentIds.has(assessmentId)) {
        requiredAssessmentsPassed += 1;
      } else if (pendingReviewIds.has(assessmentId)) {
        pendingReviewAssessments += 1;
      } else if (incorrectIds.has(assessmentId)) {
        needsRetryAssessments += 1;
      }
    }

    const availableForLearning = course.status === 'PUBLISHED' && course.deletionRequestedAt === null;
    const nextAction =
      decision.allowed && availableForLearning
        ? computeCourseNextAction({
            orderedLessons,
            progressRowsDesc: progressRows,
            passedAssessmentIds,
            pendingReviewAssessmentIds: pendingReviewIds,
            preservedLessonIds,
          })
        : null;

    const entry: DashboardSubscription = {
      courseId,
      slug: course.slug,
      titleAr: course.titleAr,
      titleEn: course.titleEn,
      expiresAt: decision.expiresAt?.toISOString() ?? null,
      availableForLearning,
      academic: {
        grade: course.grade,
        academicYear: course.academicYear,
        term: course.term,
        courseKind: course.courseKind,
        teachingMonth: course.teachingMonth,
      },
      state: decision.allowed ? 'ACTIVE' : 'EXPIRED',
      percentComplete: progress.percentComplete,
      totalLessons: progress.totalLessons,
      completedLessons: progress.completedLessons,
      lastLessonId: progress.lastLessonId,
      lastAccessedAt: progress.lastAccessedAt,
      remainingDurationSeconds: computeRemainingDurationSeconds(orderedLessons, progressByLesson),
      requiredAssessmentsTotal: courseRequiredIds.size,
      requiredAssessmentsPassed,
      pendingReviewAssessments,
      needsRetryAssessments,
      nextAction,
    };
    (decision.allowed ? active : expired).push(entry);
  }

  active.sort((a, b) =>
    (a.lastAccessedAt ?? a.expiresAt ?? '').localeCompare(b.lastAccessedAt ?? b.expiresAt ?? ''),
  );
  expired.sort((a, b) => (b.expiresAt ?? '').localeCompare(a.expiresAt ?? ''));

  const studySummary = computeStudySummary({
    nowMs,
    viewSessions: recentViewSessions,
    completedDates: allProgressRows
      .map((r) => r.completedAt)
      .filter((d): d is Date => d !== null),
    passedDates: allPasses.map((p) => p.passedAt),
  });

  const nowDate = new Date(nowMs);
  const upcomingRows =
    typeof prisma.packagePurchaseItem?.findMany === 'function'
      ? await prisma.packagePurchaseItem.findMany({
          where: {
            fulfilledAt: null,
            skipReason: null,
            purchase: {
              studentId,
              completedAt: { not: null },
              endsAt: { gt: nowDate },
            },
          },
          select: {
            purchaseId: true,
            position: true,
            teachingMonth: true,
            subjectNameAr: true,
            subjectNameEn: true,
            teacherNameAr: true,
            teacherNameEn: true,
            purchase: {
              select: {
                packageId: true,
                titleAr: true,
                titleEn: true,
                endsAt: true,
              },
            },
          },
          orderBy: [
            { purchase: { endsAt: 'asc' } },
            { teachingMonth: 'asc' },
            { position: 'asc' },
          ],
          take: 60,
        })
      : [];

  const upcomingPackageSlots: UpcomingPackageSlot[] = upcomingRows.map((row) => ({
    purchaseId: row.purchaseId,
    position: row.position,
    packageId: row.purchase.packageId,
    packageTitleAr: row.purchase.titleAr,
    packageTitleEn: row.purchase.titleEn,
    teachingMonth: row.teachingMonth,
    subject: { nameAr: row.subjectNameAr, nameEn: row.subjectNameEn },
    teacher: { nameAr: row.teacherNameAr, nameEn: row.teacherNameEn },
    endsAt: row.purchase.endsAt.toISOString(),
  }));

  return {
    active,
    expired,
    upcomingPackageSlots,
    walletBalancePiastres: wallet?.balancePiastres ?? null,
    studySummary,
  };
}

export type { EntitlementDecision };
