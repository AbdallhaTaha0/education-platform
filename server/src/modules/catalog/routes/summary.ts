import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import { hasAdminPermission } from '../../identity/permissions.js';
import type { CatalogRouteContext } from '../types.js';
import { readGuardFor } from './guards.js';
import { asyncRoute } from './shared.js';

/** Aggregate-only admin overview. Filtered to domains the caller is permitted to access. */
export function createSummaryRouter(ctx: CatalogRouteContext): Router {
  const router = Router();
  router.get(
    '/catalog/summary',
    readGuardFor('dashboard.view'),
    asyncRoute(async (req, res) => {
      const now = new Date();
      const auth = req.auth;
      const canStudents = hasAdminPermission(auth, ['students.view', 'students.manage', 'students.enrollments']);
      const canCourses = hasAdminPermission(auth, ['courses.manage', 'courses.publish_delete']);
      const canPackages = hasAdminPermission(auth, 'packages.manage');
      const canRecharges = hasAdminPermission(auth, 'recharge.review');
      const canGrading = hasAdminPermission(auth, 'grading.review');
      const canFinance = hasAdminPermission(auth, ['wallet.adjust', 'recharge.review']);
      const canEnrollments = hasAdminPermission(auth, ['students.enrollments', 'students.view', 'analytics.view']);

      const [
        students,
        publishedCourses,
        draftCourses,
        publishedPackages,
        pendingRecharges,
        pendingEssayReviews,
        coursePurchases,
        packagePurchases,
        walletBalances,
        active,
      ] = await Promise.all([
        canStudents ? ctx.prisma.user.count({ where: { role: 'STUDENT' } }) : Promise.resolve(null),
        canCourses ? ctx.prisma.course.count({ where: { status: 'PUBLISHED', deletionRequestedAt: null } }) : Promise.resolve(null),
        canCourses ? ctx.prisma.course.count({ where: { status: 'DRAFT', deletionRequestedAt: null } }) : Promise.resolve(null),
        canPackages ? ctx.prisma.coursePackage.count({ where: { status: 'PUBLISHED' } }) : Promise.resolve(null),
        canRecharges ? ctx.prisma.rechargeRequest.count({ where: { status: 'PENDING' } }) : Promise.resolve(null),
        canGrading ? ctx.prisma.assessmentSubmission.count({ where: { state: 'PENDING_REVIEW' } }) : Promise.resolve(null),
        canFinance ? ctx.prisma.purchase.count() : Promise.resolve(null),
        canFinance ? ctx.prisma.packagePurchase.count() : Promise.resolve(null),
        canFinance ? ctx.prisma.wallet.aggregate({ _sum: { balancePiastres: true } }) : Promise.resolve(null),
        canEnrollments
          ? ctx.prisma.$queryRaw<
              { count: number | bigint }[]
            >`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM (SELECT DISTINCT s."studentId", s."courseId" FROM "Subscription" s JOIN "Course" c ON c.id = s."courseId" WHERE s."revokedAt" IS NULL AND (s."expiresAt" IS NULL OR s."expiresAt" > ${now})) AS grants`
          : Promise.resolve(null),
      ]);
      const data = {
        asOf: now.toISOString(),
        students,
        publishedCourses,
        draftCourses,
        publishedPackages,
        pendingRecharges,
        pendingEssayReviews,
        coursePurchases,
        packagePurchases,
        walletBalancePiastres: walletBalances ? (walletBalances._sum.balancePiastres ?? 0) : null,
        activeCourseAccess: active ? Number(active[0]?.count ?? 0) : null,
      };
      res.json(ok(data));
    }),
  );
  return router;
}
