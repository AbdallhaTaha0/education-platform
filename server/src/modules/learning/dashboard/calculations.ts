import type {
  CourseLessonSummaryInput,
  CourseProgressRowInput,
  DashboardNextAction,
  DashboardStudySummary,
} from './types.js';

export const DAY_MS = 24 * 60 * 60 * 1000;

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
