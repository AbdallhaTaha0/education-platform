/**
 * Student dashboard aggregation (M5).
 *
 * Returns only courses the student actually owns a subscription for. Active
 * and expired are separated on backend time, never on browser time. "Continue
 * learning" points at the most recently accessed incomplete lesson that is
 * still playable, so the UI never offers a lesson the API would refuse.
 */
import type { PrismaClient } from '@prisma/client';
import { evaluateEntitlement } from '../access/entitlement.js';
import { aggregateProgress } from '../progress/validation.js';
import type { EntitlementDecision } from '../types.js';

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
}

export interface DashboardPayload {
  active: DashboardSubscription[];
  expired: DashboardSubscription[];
  walletBalancePiastres: number | null;
}

export async function loadDashboard(
  prisma: PrismaClient,
  studentId: string,
  nowMs: number,
): Promise<DashboardPayload> {
  const subscriptions = await prisma.subscription.findMany({
    where: { studentId },
    orderBy: { expiresAt: 'desc' },
    select: { courseId: true, startsAt: true, expiresAt: true },
  });
  const wallet = await prisma.wallet.findUnique({
    where: { userId: studentId },
    select: { balancePiastres: true },
  });
  const courseIds = [...new Set(subscriptions.map((s) => s.courseId))];
  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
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
  });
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
  const [allProgressRows, allLessons] = enrolledCourseIds.length
    ? await Promise.all([
        prisma.lessonProgress.findMany({
          where: { studentId, courseId: { in: enrolledCourseIds } },
          select: { courseId: true, lessonId: true, completedAt: true, lastAccessedAt: true },
          orderBy: { lastAccessedAt: 'desc' },
        }),
        prisma.lesson.findMany({
          where: { section: { courseId: { in: enrolledCourseIds } } },
          select: {
            id: true,
            section: { select: { courseId: true } },
            media: { select: { status: true, externalAssetId: true } },
          },
        }),
      ])
    : [[], []];

  const progressByCourse = new Map<string, typeof allProgressRows>();
  for (const row of allProgressRows) {
    const arr = progressByCourse.get(row.courseId) ?? [];
    arr.push(row);
    progressByCourse.set(row.courseId, arr);
  }
  const lessonCountByCourse = new Map<string, number>();
  const playableByCourse = new Map<string, Set<string>>();
  for (const l of allLessons) {
    const cid = l.section.courseId;
    lessonCountByCourse.set(cid, (lessonCountByCourse.get(cid) ?? 0) + 1);
    if (l.media && l.media.status === 'READY' && l.media.externalAssetId !== '') {
      let set = playableByCourse.get(cid);
      if (!set) {
        set = new Set<string>();
        playableByCourse.set(cid, set);
      }
      set.add(l.id);
    }
  }

  for (const [courseId, rows] of byCourse) {
    const decision = evaluateEntitlement(rows, courseId, nowMs);
    const head = rows[0];
    const course = courseById.get(courseId);
    if (head === undefined || course === undefined) continue;
    const progressRows = progressByCourse.get(courseId) ?? [];
    const playable = playableByCourse.get(courseId) ?? new Set<string>();
    const completedIds = progressRows.filter((r) => r.completedAt !== null).map((r) => r.lessonId);
    const resume = progressRows.find((r) => r.completedAt === null && playable.has(r.lessonId));
    const progress = {
      ...aggregateProgress({
        totalLessons: lessonCountByCourse.get(courseId) ?? 0,
        completedLessonIds: completedIds,
        lastAccessedLessonId: resume?.lessonId ?? null,
      }),
      lastAccessedAt: progressRows[0]?.lastAccessedAt?.toISOString() ?? null,
    };
    const entry: DashboardSubscription = {
      courseId,
      slug: course.slug,
      titleAr: course.titleAr,
      titleEn: course.titleEn,
      expiresAt: decision.expiresAt?.toISOString() ?? null,
      availableForLearning: course.status === 'PUBLISHED' && course.deletionRequestedAt === null,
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
    };
    (decision.allowed ? active : expired).push(entry);
  }

  active.sort((a, b) =>
    (a.lastAccessedAt ?? a.expiresAt ?? '').localeCompare(b.lastAccessedAt ?? b.expiresAt ?? ''),
  );
  expired.sort((a, b) => (b.expiresAt ?? '').localeCompare(a.expiresAt ?? ''));

  return {
    active,
    expired,
    walletBalancePiastres: wallet?.balancePiastres ?? null,
  };
}

export type { EntitlementDecision };
