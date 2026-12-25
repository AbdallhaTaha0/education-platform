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
import {
  computeCourseNextAction,
  computeRemainingDurationSeconds,
  computeStudySummary,
} from './calculations.js';
import { fetchEnrolledCourseData, fetchUpcomingPackageSlots } from './queries.js';
import type {
  CourseLessonSummaryInput,
  CourseProgressRowInput,
  DashboardNextAction,
  DashboardPayload,
  DashboardStudySummary,
  DashboardSubscription,
  EntitlementDecision,
  UpcomingPackageSlot,
} from './types.js';

export type {
  DashboardNextAction,
  DashboardStudySummary,
  DashboardSubscription,
  UpcomingPackageSlot,
  DashboardPayload,
  CourseLessonSummaryInput,
  CourseProgressRowInput,
  EntitlementDecision,
};
export {
  computeStudySummary,
  computeRemainingDurationSeconds,
  computeCourseNextAction,
};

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

  const {
    allProgressRows,
    allLessons,
    allPasses,
    allActiveSubmissions,
    allPreservedUnlocks,
    recentViewSessions,
  } = await fetchEnrolledCourseData(prisma, studentId, enrolledCourseIds, nowMs);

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

  const upcomingPackageSlots = await fetchUpcomingPackageSlots(
    prisma,
    studentId,
    new Date(nowMs),
  );

  return {
    active,
    expired,
    upcomingPackageSlots,
    walletBalancePiastres: wallet?.balancePiastres ?? null,
    studySummary,
  };
}
