import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { adminRead } from './shared.js';

function parseRangeBound(raw: unknown, endOfDay: boolean): Date | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid date range.');
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
    : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid date range.');
  }
  return parsed;
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function createAnalyticsRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin analytics: EGP revenue by channel, top courses, students, completion/pass rates, date range. */
  router.get('/admin/ops/analytics', ...adminRead, async (req, res, next) => {
    try {
      const now = new Date();
      const parsedFrom = parseRangeBound(req.query['from'], false);
      const parsedTo = parseRangeBound(req.query['to'], true);
      const rangeEnd = parsedTo ?? now;
      const rangeStart = parsedFrom ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
      if (rangeStart > rangeEnd) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'from date must be before or equal to to date.');
      }
      if (rangeEnd.getTime() - rangeStart.getTime() > 731 * 86_400_000) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Date range cannot exceed 731 days.');
      }
      const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);

      const [
        rechargeBuckets,
        groupedSubs,
        weeklyLearnerRows,
        courseCompletionRows,
        pendingRechargesCount,
        totalStudents,
        newStudentsInRange,
        totalProgressCount,
        completedProgressCount,
        correctSubmissionsCount,
        incorrectSubmissionsCount,
      ] = await Promise.all([
        prisma.$queryRaw<
          Array<{ month: string; channel: string; totalPiastres: number | bigint; cnt: number | bigint }>
        >`
          SELECT CASE
                   WHEN typeof("reviewedAt") = 'text' THEN substr("reviewedAt", 1, 7)
                   ELSE strftime('%Y-%m', "reviewedAt" / 1000, 'unixepoch')
                 END AS month,
                 "channel",
                 COALESCE(SUM("amountPiastres"), 0) AS totalPiastres,
                 COUNT(*) AS cnt
          FROM "RechargeRequest"
          WHERE "status" = 'APPROVED' AND "reviewedAt" >= ${rangeStart} AND "reviewedAt" <= ${rangeEnd}
          GROUP BY month, "channel"
        `,
        prisma.subscription.groupBy({
          by: ['courseId'],
          where: {
            revokedAt: null,
            startsAt: { lte: now },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          _count: { _all: true },
        }),
        prisma.$queryRaw<Array<{ cnt: number | bigint }>>`
          SELECT COUNT(DISTINCT "studentId") AS cnt
          FROM "LessonProgress"
          WHERE "updatedAt" >= ${sevenDaysAgo}
        `,
        prisma.$queryRaw<Array<{ totalEnrollments: number | bigint; completedEnrollments: number | bigint }>>`
          SELECT
            COUNT(*) AS totalEnrollments,
            COALESCE(SUM(CASE WHEN COALESCE(lc.totalLessons, 0) > 0 AND COALESCE(pc.completedLessons, 0) >= lc.totalLessons THEN 1 ELSE 0 END), 0) AS completedEnrollments
          FROM (
            SELECT DISTINCT s."studentId", s."courseId"
            FROM "Subscription" s
            WHERE s."revokedAt" IS NULL
              AND s."startsAt" <= ${now}
              AND (s."expiresAt" IS NULL OR s."expiresAt" > ${now})
          ) ae
          INNER JOIN "Course" c ON c."id" = ae."courseId" AND c."status" = 'PUBLISHED' AND c."deletionRequestedAt" IS NULL
          LEFT JOIN (
            SELECT cs."courseId", COUNT(l."id") AS totalLessons
            FROM "CourseSection" cs
            INNER JOIN "Lesson" l ON l."sectionId" = cs."id"
            GROUP BY cs."courseId"
          ) lc ON lc."courseId" = ae."courseId"
          LEFT JOIN (
            SELECT lp."studentId", cs."courseId", COUNT(DISTINCT lp."lessonId") AS completedLessons
            FROM "LessonProgress" lp
            INNER JOIN "Lesson" l ON l."id" = lp."lessonId"
            INNER JOIN "CourseSection" cs ON cs."id" = l."sectionId"
            WHERE lp."completedAt" IS NOT NULL
            GROUP BY lp."studentId", cs."courseId"
          ) pc ON pc."studentId" = ae."studentId" AND pc."courseId" = ae."courseId"
        `,
        prisma.rechargeRequest.count({
          where: { status: 'PENDING' },
        }),
        prisma.user.count({
          where: { role: 'STUDENT' },
        }),
        prisma.user.count({
          where: { role: 'STUDENT', createdAt: { gte: rangeStart, lte: rangeEnd } },
        }),
        prisma.lessonProgress?.count ? prisma.lessonProgress.count() : Promise.resolve(0),
        prisma.lessonProgress?.count
          ? prisma.lessonProgress.count({ where: { completedAt: { not: null } } })
          : Promise.resolve(0),
        prisma.assessmentSubmission?.count
          ? prisma.assessmentSubmission.count({ where: { state: 'CORRECT' } })
          : Promise.resolve(0),
        prisma.assessmentSubmission?.count
          ? prisma.assessmentSubmission.count({ where: { state: 'INCORRECT' } })
          : Promise.resolve(0),
      ]);
      const weeklyLearnersCount = Number(weeklyLearnerRows[0]?.cnt ?? 0);
      const totalCourseEnrollments = Number(courseCompletionRows[0]?.totalEnrollments ?? 0);
      const completedCourseEnrollments = Number(courseCompletionRows[0]?.completedEnrollments ?? 0);

      const monthlyMap = new Map<
        string,
        { month: string; totalPiastres: number; instapayPiastres: number; mobileWalletPiastres: number; bankPiastres: number; count: number }
      >();
      const cursorMonth = new Date(Date.UTC(rangeStart.getUTCFullYear(), rangeStart.getUTCMonth(), 1));
      const endMonth = new Date(Date.UTC(rangeEnd.getUTCFullYear(), rangeEnd.getUTCMonth(), 1));
      let monthSteps = 0;
      while (cursorMonth <= endMonth && monthSteps < 36) {
        const key = monthKey(cursorMonth);
        monthlyMap.set(key, {
          month: key,
          totalPiastres: 0,
          instapayPiastres: 0,
          mobileWalletPiastres: 0,
          bankPiastres: 0,
          count: 0,
        });
        cursorMonth.setUTCMonth(cursorMonth.getUTCMonth() + 1);
        monthSteps += 1;
      }

      let totalApprovedPiastres = 0;
      let totalApprovedCount = 0;
      const channelTotals = {
        instapayPiastres: 0,
        instapayCount: 0,
        mobileWalletPiastres: 0,
        mobileWalletCount: 0,
        bankPiastres: 0,
        bankCount: 0,
      };
      for (const r of rechargeBuckets) {
        const amount = Number(r.totalPiastres ?? 0);
        const cnt = Number(r.cnt ?? 0);
        totalApprovedPiastres += amount;
        totalApprovedCount += cnt;
        if (r.channel === 'INSTAPAY') {
          channelTotals.instapayPiastres += amount;
          channelTotals.instapayCount += cnt;
        } else if (r.channel === 'MOBILE_WALLET') {
          channelTotals.mobileWalletPiastres += amount;
          channelTotals.mobileWalletCount += cnt;
        } else {
          channelTotals.bankPiastres += amount;
          channelTotals.bankCount += cnt;
        }
        const bucket = r.month ? monthlyMap.get(r.month) : undefined;
        if (!bucket) continue;
        bucket.totalPiastres += amount;
        bucket.count += cnt;
        if (r.channel === 'INSTAPAY') bucket.instapayPiastres += amount;
        else if (r.channel === 'MOBILE_WALLET') bucket.mobileWalletPiastres += amount;
        else bucket.bankPiastres += amount;
      }

      const totalActiveSubscriptions = groupedSubs.reduce((sum, g) => sum + g._count._all, 0);
      const topIds = groupedSubs
        .map((g) => [g.courseId, g._count._all] as const)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);
      const topCourseRows = topIds.length
        ? await prisma.course.findMany({
            where: { id: { in: topIds.map(([id]) => id) } },
            select: { id: true, titleAr: true, titleEn: true, slug: true },
          })
        : [];
      const topCourseMap = new Map(topCourseRows.map((c) => [c.id, c]));
      const topCourses = topIds
        .map(([id, activeStudents]) => {
          const c = topCourseMap.get(id);
          return c
            ? { courseId: c.id, titleAr: c.titleAr, titleEn: c.titleEn, slug: c.slug, activeStudents }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const monthlyRevenue = [...monthlyMap.values()];
      const currentMonthPiastres = monthlyRevenue[monthlyRevenue.length - 1]?.totalPiastres ?? 0;
      const previousMonthPiastres = monthlyRevenue[monthlyRevenue.length - 2]?.totalPiastres ?? 0;
      const lessonCompletionRate =
        totalProgressCount > 0 ? Math.round((completedProgressCount / totalProgressCount) * 100) : null;
      const courseCompletionRate =
        totalCourseEnrollments > 0
          ? Math.round((completedCourseEnrollments / totalCourseEnrollments) * 100)
          : null;
      const gradedTotal = correctSubmissionsCount + incorrectSubmissionsCount;
      const assessmentPassRate =
        gradedTotal > 0 ? Math.round((correctSubmissionsCount / gradedTotal) * 100) : null;

      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          asOf: now.toISOString(),
          range: {
            from: rangeStart.toISOString().slice(0, 10),
            to: rangeEnd.toISOString().slice(0, 10),
          },
          totalRevenue6MonthsPiastres: totalApprovedPiastres,
          totalRevenueRangePiastres: totalApprovedPiastres,
          totalApprovedCount,
          pendingRechargesCount,
          currentMonthPiastres,
          previousMonthPiastres,
          totalActiveSubscriptions,
          weeklyActiveLearners: weeklyLearnersCount,
          totalStudents,
          newStudentsInRange,
          lessonCompletionRate,
          totalCourseEnrollments,
          completedCourseEnrollments,
          courseCompletionRate,
          assessmentPassRate,
          channelTotals,
          monthlyRevenue,
          topCourses,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
