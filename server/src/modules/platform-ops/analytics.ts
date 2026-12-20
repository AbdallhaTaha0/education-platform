import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ok } from '../identity/errors.js';
import { adminRead } from './shared.js';

export function createAnalyticsRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin analytics: monthly EGP revenue by channel, top courses, weekly active learners. */
  router.get('/admin/ops/analytics', ...adminRead, async (_req, res, next) => {
    try {
      const now = new Date();
      const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);

      const [rechargeBuckets, groupedSubs, weeklyLearnerRows, pendingRechargesCount] = await Promise.all([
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
          WHERE "status" = 'APPROVED' AND "reviewedAt" >= ${sixMonthsAgo}
          GROUP BY month, "channel"
        `,
        prisma.subscription.groupBy({
          by: ['courseId'],
          where: {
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
        prisma.rechargeRequest.count({
          where: { status: 'PENDING' },
        }),
      ]);
      const weeklyLearnersCount = Number(weeklyLearnerRows[0]?.cnt ?? 0);

      const monthlyMap = new Map<
        string,
        { month: string; totalPiastres: number; instapayPiastres: number; mobileWalletPiastres: number; bankPiastres: number; count: number }
      >();
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthlyMap.set(key, {
          month: key,
          totalPiastres: 0,
          instapayPiastres: 0,
          mobileWalletPiastres: 0,
          bankPiastres: 0,
          count: 0,
        });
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

      res.json(
        ok({
          asOf: now.toISOString(),
          totalRevenue6MonthsPiastres: totalApprovedPiastres,
          totalApprovedCount,
          pendingRechargesCount,
          currentMonthPiastres,
          previousMonthPiastres,
          totalActiveSubscriptions,
          weeklyActiveLearners: weeklyLearnersCount,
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
