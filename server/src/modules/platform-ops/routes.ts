import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError, ok } from '../identity/errors.js';
import {
  rateLimit,
  requireAdmin,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireStudent as requireStudentRole,
} from '../identity/middleware.js';
import { audit } from '../catalog/audit.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { MAX_RECHARGE_PIASTRES } from '../wallet/errors.js';
import { lockWallet, postEntry } from '../wallet/ledger.js';
import { computeCouponDiscount } from '../wallet/purchase/service.js';
import { requireStudent } from '../wallet/purchase/packages.js';
import { materializeNotificationsBatch, NOTIFICATION_RETENTION_MS } from '../notifications/store.js';
import { chunkForCreateMany, chunkForIn } from '../../infra/d1-chunk.js';
import { pushLiveSignal } from '../notifications/live-signal.js';
import { recordSubscriptionGranted } from '../notifications/producers.js';

const adminRead = [requireAuth, requireAdmin];
const adminWrite = [
  requireOrigin,
  requireAuth,
  requireAdmin,
  requireSessionCsrf,
  rateLimit('admin-ops-write', { windowSec: 60, max: 60 }),
];
const studentWrite = [requireOrigin, requireAuth, requireSessionCsrf];

const ALLOWED_DISCOUNT_TYPES = new Set(['PERCENT', 'FIXED_PIASTRES', 'WALLET_CREDIT_PIASTRES']);
const ANNOUNCEMENT_SCHOOL_YEAR: Record<string, string> = {
  FIRST_SECONDARY: 'SECONDARY_1',
  SECOND_SECONDARY: 'SECONDARY_2',
  SECONDARY_1: 'SECONDARY_1',
  SECONDARY_2: 'SECONDARY_2',
};

export function mapAnnouncementSchoolYear(audience: string): string | null {
  return ANNOUNCEMENT_SCHOOL_YEAR[audience] ?? null;
}

/**
 * Reorder all sections of a course with snapshot + compensating rollback so a
 * mid-loop D1 write failure never leaves rows stuck at position >= 100001.
 */
export async function reorderCourseSectionsSafely(
  prisma: PrismaClient,
  courseId: string,
  ids: string[],
): Promise<void> {
  const existing = await prisma.courseSection.findMany({
    where: { courseId },
    select: { id: true, position: true },
  });
  const existingSet = new Set(existing.map((s) => s.id));
  if (existingSet.size !== ids.length || ids.some((id) => !existingSet.has(id))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'sectionIds must exactly match all sections in this course.');
  }
  await prisma.$executeRaw(
    Prisma.sql`UPDATE "CourseSection" SET position = position + 100000 WHERE "courseId" = ${courseId}`,
  );
  try {
    for (let i = 0; i < ids.length; i += 1) {
      await prisma.courseSection.updateMany({
        where: { id: ids[i]!, courseId },
        data: { position: i + 1 },
      });
    }
  } catch (err) {
    // Compensating rollback: shift already-reassigned rows (< 100000) into a
    // disjoint range (+200000) so UNIQUE(courseId, position) never collides
    // with untouched rows sitting at 100000 + origPos, then restore snapshot.
    try {
      await prisma.$executeRaw(
        Prisma.sql`UPDATE "CourseSection" SET position = position + 200000 WHERE "courseId" = ${courseId} AND position < 100000`,
      );
      for (const prev of existing) {
        await prisma.courseSection.updateMany({
          where: { id: prev.id, courseId },
          data: { position: prev.position },
        });
      }
    } catch {
      // Best-effort rollback; always preserve and rethrow the original error.
    }
    throw err;
  }
}

/**
 * Reorder all lessons of a section with snapshot + compensating rollback so a
 * mid-loop D1 write failure never leaves rows stuck at position >= 100001.
 */
export async function reorderSectionLessonsSafely(
  prisma: PrismaClient,
  courseId: string,
  sectionId: string,
  ids: string[],
): Promise<void> {
  const section = await prisma.courseSection.findFirst({
    where: { id: sectionId, courseId },
    select: { id: true },
  });
  if (!section) {
    throw new ApiError(404, 'SECTION_NOT_FOUND', 'Section not found.');
  }
  const existing = await prisma.lesson.findMany({
    where: { sectionId },
    select: { id: true, position: true },
  });
  const existingSet = new Set(existing.map((l) => l.id));
  if (existingSet.size !== ids.length || ids.some((id) => !existingSet.has(id))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'lessonIds must exactly match all lessons in this section.');
  }
  await prisma.$executeRaw(
    Prisma.sql`UPDATE "Lesson" SET position = position + 100000 WHERE "sectionId" = ${sectionId}`,
  );
  try {
    for (let i = 0; i < ids.length; i += 1) {
      await prisma.lesson.updateMany({
        where: { id: ids[i]!, sectionId },
        data: { position: i + 1 },
      });
    }
  } catch (err) {
    // Compensating rollback: shift already-reassigned rows (< 100000) into a
    // disjoint range (+200000) so UNIQUE(sectionId, position) never collides
    // with untouched rows sitting at 100000 + origPos, then restore snapshot.
    try {
      await prisma.$executeRaw(
        Prisma.sql`UPDATE "Lesson" SET position = position + 200000 WHERE "sectionId" = ${sectionId} AND position < 100000`,
      );
      for (const prev of existing) {
        await prisma.lesson.updateMany({
          where: { id: prev.id, sectionId },
          data: { position: prev.position },
        });
      }
    } catch {
      // Best-effort rollback; always preserve and rethrow the original error.
    }
    throw err;
  }
}

function actorId(req: Express.Request): string {
  const auth = (req as unknown as { auth?: { userId?: string } }).auth;
  if (!auth?.userId) throw new ApiError(401, 'TOKEN_MISSING', 'Authentication required.');
  return auth.userId;
}

export async function loadAuditActors(
  prisma: PrismaClient,
  actorIds: string[],
): Promise<Map<string, { id: string; displayName: string; email: string; role: string }>> {
  const actorMap = new Map<string, { id: string; displayName: string; email: string; role: string }>();
  if (actorIds.length === 0) return actorMap;
  for (const chunk of chunkForIn(actorIds)) {
    const actors = await prisma.user.findMany({
      where: { id: { in: chunk } },
      select: { id: true, displayName: true, email: true, role: true },
    });
    for (const actor of actors) {
      actorMap.set(actor.id, actor);
    }
  }
  return actorMap;
}

export function createPlatformOpsRouter(deps: {
  prisma: PrismaClient;
  storage?: StorageClient | null;
}) {
  const router = Router();
  const { prisma, storage } = deps;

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

  /** Admin audit log viewer: latest 50 events with optional action/search filter. */
  router.get('/admin/ops/audit-logs', ...adminRead, async (req, res, next) => {
    try {
      const limit = Math.min(100, Math.max(10, Number(req.query['limit'] ?? 40) || 40));
      const action = typeof req.query['action'] === 'string' ? req.query['action'].trim() : '';
      const rows = await prisma.auditEvent.findMany({
        where: action ? { action: { contains: action } } : undefined,
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter(Boolean))];
      const actorMap = await loadAuditActors(prisma, actorIds);
      res.json(
        ok({
          events: rows.map((r) => ({
            id: r.id,
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId,
            metadata: r.metadata,
            createdAt: r.createdAt.toISOString(),
            actor: actorMap.get(r.actorUserId) ?? {
              id: r.actorUserId,
              displayName: r.actorUserId === 'system' ? 'System' : r.actorUserId.slice(0, 8),
              email: '',
              role: 'ADMIN',
            },
          })),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Admin Coupons CRUD. */
  router.get('/admin/ops/coupons', ...adminRead, async (_req, res, next) => {
    try {
      const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
      res.json(
        ok({
          coupons: coupons.map((c) => ({
            ...c,
            expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
            createdAt: c.createdAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
          })),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/ops/coupons', ...adminWrite, async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawCode = typeof body['code'] === 'string' ? body['code'].trim().toUpperCase() : '';
      if (!/^[A-Z0-9_-]{3,32}$/.test(rawCode)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Coupon code must be 3–32 letters/numbers.', {
          field: 'code',
        });
      }
      const rawType = body['discountType'];
      if (typeof rawType !== 'string' || !ALLOWED_DISCOUNT_TYPES.has(rawType)) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'Invalid discountType. Must be PERCENT, FIXED_PIASTRES, or WALLET_CREDIT_PIASTRES.',
          { field: 'discountType' },
        );
      }
      const discountType = rawType as 'PERCENT' | 'FIXED_PIASTRES' | 'WALLET_CREDIT_PIASTRES';
      const discountValue = Number(body['discountValue']);
      if (!Number.isInteger(discountValue) || discountValue <= 0) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid discount value.', {
          field: 'discountValue',
        });
      }
      if (discountType === 'PERCENT' && discountValue > 100) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Percent discount cannot exceed 100.', {
          field: 'discountValue',
        });
      }
      if (discountType !== 'PERCENT' && discountValue > MAX_RECHARGE_PIASTRES) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          `Discount value cannot exceed ${MAX_RECHARGE_PIASTRES} piastres.`,
          { field: 'discountValue' },
        );
      }
      const maxRedemptions =
        body['maxRedemptions'] === null || body['maxRedemptions'] === undefined || body['maxRedemptions'] === ''
          ? null
          : Number(body['maxRedemptions']);
      if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions <= 0)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid max redemptions.', {
          field: 'maxRedemptions',
        });
      }
      const expiresAt =
        typeof body['expiresAt'] === 'string' && body['expiresAt'].trim()
          ? new Date(body['expiresAt'])
          : null;
      if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiry date.', { field: 'expiresAt' });
      }
      const courseId =
        discountType === 'WALLET_CREDIT_PIASTRES'
          ? null
          : typeof body['courseId'] === 'string' && body['courseId'].trim()
            ? body['courseId'].trim()
            : null;

      let created;
      try {
        created = await prisma.coupon.create({
          data: {
            code: rawCode,
            discountType,
            discountValue,
            maxRedemptions,
            expiresAt,
            courseId,
            active: true,
          },
        });
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
          throw new ApiError(409, 'COUPON_CODE_EXISTS', 'A coupon with this code already exists.', {
            field: 'code',
          });
        }
        throw err;
      }
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'COUPON_CREATED',
        entityType: 'Coupon',
        entityId: created.id,
        metadata: { code: created.code, discountType, discountValue },
      });
      res.status(201).json(
        ok({
          ...created,
          expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.patch('/admin/ops/coupons/:id', ...adminWrite, async (req, res, next) => {
    try {
      const id = String(req.params['id'] ?? '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body['active'] !== 'boolean') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'active boolean is required.');
      }
      const updated = await prisma.coupon.update({
        where: { id },
        data: { active: body['active'] },
      }).catch((err: unknown) => {
        if ((err as { code?: string })?.code === 'P2025') {
          throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
        }
        throw err;
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: updated.active ? 'COUPON_ENABLED' : 'COUPON_DISABLED',
        entityType: 'Coupon',
        entityId: updated.id,
        metadata: { code: updated.code },
      });
      res.json(
        ok({
          ...updated,
          expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Student coupon preview before course or package purchase. */
  router.get(
    '/coupons/preview',
    requireAuth,
    requireStudentRole,
    rateLimit('coupon-preview', { windowSec: 60, max: 15 }),
    async (req, res, next) => {
    try {
      const studentId = actorId(req);
      const code =
        typeof req.query['code'] === 'string' ? req.query['code'].trim().toUpperCase() : '';
      const planId = typeof req.query['planId'] === 'string' ? req.query['planId'].trim() : '';
      const packageId =
        typeof req.query['packageId'] === 'string' ? req.query['packageId'].trim() : '';
      if (!code || (!planId && !packageId)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'code and planId or packageId are required.');
      }
      const coupon = await prisma.coupon.findUnique({ where: { code } });
      const now = new Date();
      if (!coupon || !coupon.active || (coupon.expiresAt !== null && coupon.expiresAt <= now)) {
        throw new ApiError(400, 'COUPON_INVALID', 'Coupon code is invalid or expired.');
      }
      if (coupon.discountType === 'WALLET_CREDIT_PIASTRES') {
        throw new ApiError(
          400,
          'COUPON_WALLET_ONLY',
          'This code is a wallet recharge voucher. Redeem it on your Wallet page.',
        );
      }

      let originalPricePiastres: number;
      if (planId) {
        const plan = await prisma.subscriptionPlan.findUnique({
          where: { id: planId },
          include: {
            course: { select: { id: true, status: true, deletionRequestedAt: true } },
          },
        });
        if (!plan || plan.course.status !== 'PUBLISHED' || plan.course.deletionRequestedAt !== null) {
          throw new ApiError(404, 'PLAN_NOT_FOUND', 'Plan not found.');
        }
        if (coupon.courseId !== null && coupon.courseId !== plan.courseId) {
          throw new ApiError(400, 'COUPON_INVALID', 'Coupon code is invalid or expired.');
        }
        originalPricePiastres = plan.currentPricePiastres;
      } else {
        const pkg = await prisma.coursePackage.findUnique({ where: { id: packageId } });
        if (!pkg || pkg.status !== 'PUBLISHED') {
          throw new ApiError(404, 'PACKAGE_NOT_FOUND', 'Package not found.');
        }
        if (coupon.courseId !== null) {
          throw new ApiError(400, 'COUPON_INVALID', 'Coupon code is invalid for packages.');
        }
        originalPricePiastres = pkg.pricePiastres;
      }

      if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
        throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
      }
      const used = await prisma.couponRedemption.findUnique({
        where: { couponId_studentId: { couponId: coupon.id, studentId } },
      });
      if (used) {
        throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
      }
      const discountPiastres = computeCouponDiscount(
        originalPricePiastres,
        coupon.discountType,
        coupon.discountValue,
      );
      res.json(
        ok({
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          originalPricePiastres,
          discountPiastres,
          finalPricePiastres: Math.max(0, originalPricePiastres - discountPiastres),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Student wallet voucher redemption (credits wallet balance immediately). */
  router.post(
    '/coupons/redeem-wallet',
    ...studentWrite,
    rateLimit('coupon-redeem-wallet', { windowSec: 600, max: 5 }),
    async (req, res, next) => {
    try {
      const studentId = actorId(req);
      await requireStudent(prisma, studentId);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = typeof body['code'] === 'string' ? body['code'].trim().toUpperCase() : '';
      if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
        throw new ApiError(400, 'COUPON_INVALID', 'Voucher code is invalid or expired.');
      }
      const result = await withEntityLocks([`wallet:${studentId}`, `coupon:${code}`], () =>
        prisma.$transaction(async (tx) => {
          const coupon = await tx.coupon.findUnique({ where: { code } });
          const now = new Date();
          if (!coupon || !coupon.active || (coupon.expiresAt !== null && coupon.expiresAt <= now)) {
            throw new ApiError(400, 'COUPON_INVALID', 'Voucher code is invalid or expired.');
          }
          if (coupon.discountType !== 'WALLET_CREDIT_PIASTRES') {
            throw new ApiError(
              400,
              'COUPON_CHECKOUT_ONLY',
              'This is a discount coupon. Apply it at course or package checkout.',
            );
          }
          if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
            throw new ApiError(409, 'COUPON_EXHAUSTED', 'This voucher has reached its usage limit.');
          }
          const refId = `${coupon.id}:${studentId}`;
          const used = await tx.couponRedemption.findUnique({
            where: { couponId_studentId: { couponId: coupon.id, studentId } },
          });
          if (used) {
            const existingCredit = await tx.walletLedgerEntry.findUnique({
              where: { refType_refId: { refType: 'COUPON_VOUCHER', refId } },
              select: { id: true },
            });
            if (existingCredit) {
              throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already redeemed this voucher.');
            }
            const wallet = await lockWallet(tx, studentId);
            const creditAmount = used.discountPiastres;
            await postEntry(
              tx,
              wallet.id,
              creditAmount,
              'CREDIT_RECHARGE',
              'COUPON_VOUCHER',
              refId,
            );
            await audit(tx, {
              actorUserId: studentId,
              action: 'WALLET_VOUCHER_REDEEMED',
              entityType: 'Coupon',
              entityId: coupon.id,
              metadata: { code: coupon.code, amountPiastres: creditAmount, resumed: true },
            }).catch(() => undefined);
            return {
              code: coupon.code,
              creditedPiastres: creditAmount,
              balancePiastres: wallet.balancePiastres + creditAmount,
            };
          }
          const wallet = await lockWallet(tx, studentId);
          const redemptionId = randomUUID();
          // Claim redemption & burn coupon BEFORE crediting wallet so a failed claim
          // on non-transactional D1 never grants free balance.
          const updatedCoupon = await tx.$executeRaw(
            Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${coupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
          );
          if (updatedCoupon !== 1) {
            throw new ApiError(409, 'COUPON_EXHAUSTED', 'This voucher has reached its usage limit.');
          }
          try {
            await tx.couponRedemption.create({
              data: {
                id: redemptionId,
                couponId: coupon.id,
                studentId,
                purchaseId: null,
                discountPiastres: coupon.discountValue,
              },
            });
          } catch (err) {
            await tx.$executeRaw(
              Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${coupon.id}`,
            ).catch(() => undefined);
            if ((err as { code?: string })?.code === 'P2002') {
              throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already redeemed this voucher.');
            }
            throw err;
          }
          try {
            await postEntry(
              tx,
              wallet.id,
              coupon.discountValue,
              'CREDIT_RECHARGE',
              'COUPON_VOUCHER',
              refId,
            );
          } catch (err) {
            await tx.couponRedemption.delete({ where: { id: redemptionId } }).catch(() => undefined);
            await tx.$executeRaw(
              Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${coupon.id}`,
            ).catch(() => undefined);
            throw err;
          }
          await audit(tx, {
            actorUserId: studentId,
            action: 'WALLET_VOUCHER_REDEEMED',
            entityType: 'Coupon',
            entityId: coupon.id,
            metadata: { code: coupon.code, amountPiastres: coupon.discountValue },
          });
          return {
            code: coupon.code,
            creditedPiastres: coupon.discountValue,
            balancePiastres: wallet.balancePiastres + coupon.discountValue,
          };
        }),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(ok(result));
    } catch (err) {
      next(err);
    }
  });

  /** Admin quick-grant / manual enrollment or subscription extension. */
  router.post('/admin/ops/students/:studentId/grant-access', ...adminWrite, async (req, res, next) => {
    try {
      const studentId = String(req.params['studentId'] ?? '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const courseId = typeof body['courseId'] === 'string' ? body['courseId'].trim() : '';
      const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
      const days =
        body['days'] === null || body['days'] === undefined || body['days'] === ''
          ? null
          : Number(body['days']);
      if (!courseId || !reason) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'courseId and reason are required.');
      }
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'days must be between 1 and 3650.');
      }
      const [student, course] = await Promise.all([
        prisma.user.findUnique({ where: { id: studentId }, select: { id: true, role: true } }),
        prisma.course.findUnique({
          where: { id: courseId },
          select: { id: true, titleAr: true, status: true, historical: true, deletionRequestedAt: true },
        }),
      ]);
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (!course) throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
      if (course.status !== 'PUBLISHED' || course.historical || course.deletionRequestedAt !== null) {
        throw new ApiError(409, 'COURSE_NOT_GRANTABLE', 'Access can only be granted to active published courses.');
      }

      const { sub, existing, grantedAt } = await withEntityLocks([`wallet:${studentId}`, `course:${courseId}`], async () => {
        const now = new Date();
        const lifetime = await prisma.subscription.findFirst({
          where: {
            studentId,
            courseId,
            startsAt: { lte: now },
            expiresAt: null,
          },
        });
        const found =
          lifetime ??
          (await prisma.subscription.findFirst({
            where: {
              studentId,
              courseId,
              startsAt: { lte: now },
              expiresAt: { gt: now },
            },
            orderBy: { expiresAt: 'desc' },
          }));

        const base =
          found?.expiresAt && found.expiresAt > now ? found.expiresAt : now;
        const newExpiry =
          found && found.expiresAt === null
            ? null
            : days === null
              ? null
              : new Date(base.getTime() + days * 86_400_000);

        const written = found
          ? await prisma.subscription.update({
              where: { id: found.id },
              data: { expiresAt: newExpiry },
            })
          : await prisma.subscription.create({
              data: { studentId, courseId, startsAt: now, expiresAt: newExpiry },
            });
        return { sub: written, existing: found, grantedAt: now };
      });

      await audit(prisma, {
        actorUserId: actorId(req),
        action: existing ? 'ADMIN_SUBSCRIPTION_EXTENDED' : 'ADMIN_SUBSCRIPTION_GRANTED',
        entityType: 'Subscription',
        entityId: sub.id,
        metadata: { studentId, courseId, days, reason: reason.slice(0, 240) },
      });
      await recordSubscriptionGranted(prisma, studentId, courseId, grantedAt).catch(() =>
        pushLiveSignal(studentId),
      );
      res.status(201).json(
        ok({
          id: sub.id,
          courseId: sub.courseId,
          startsAt: sub.startsAt.toISOString(),
          expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
          extended: Boolean(existing),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Admin bulk announcement to ALL students, a specific grade, or a specific course. */
  router.post('/admin/ops/announcements', ...adminWrite, async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const titleAr = typeof body['titleAr'] === 'string' ? body['titleAr'].trim() : '';
      const titleEn = typeof body['titleEn'] === 'string' ? body['titleEn'].trim() : '';
      const bodyAr = typeof body['bodyAr'] === 'string' ? body['bodyAr'].trim() : '';
      const bodyEn = typeof body['bodyEn'] === 'string' ? body['bodyEn'].trim() : '';
      const audience = typeof body['audience'] === 'string' ? body['audience'] : 'ALL';
      const courseId =
        typeof body['courseId'] === 'string' && body['courseId'].trim()
          ? body['courseId'].trim()
          : null;

      if (!titleAr || !bodyAr || !titleEn || !bodyEn) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'Arabic and English title and message body are required.',
        );
      }

      const now = new Date();
      let recipientIds: string[] = [];
      const targetSchoolYear = mapAnnouncementSchoolYear(audience);
      if (audience === 'COURSE' && courseId) {
        const subs = await prisma.subscription.findMany({
          where: {
            courseId,
            startsAt: { lte: now },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            student: { role: 'STUDENT', disabledAt: null },
          },
          select: { studentId: true },
          distinct: ['studentId'],
        });
        recipientIds = subs.map((s) => s.studentId);
      } else if (targetSchoolYear) {
        const profiles = await prisma.studentProfile.findMany({
          where: {
            schoolYear: targetSchoolYear,
            user: { role: 'STUDENT', disabledAt: null },
          },
          select: { userId: true },
        });
        recipientIds = profiles.map((p) => p.userId);
      } else {
        const students = await prisma.user.findMany({
          where: { role: 'STUDENT', disabledAt: null },
          select: { id: true },
        });
        recipientIds = students.map((s) => s.id);
      }

      if (recipientIds.length === 0) {
        res.status(200).json(ok({ sentCount: 0 }));
        return;
      }

      const event = await prisma.notificationEvent.create({
        data: {
          eventKey: `admin:announcement:${randomUUID()}`,
          type: 'ADMIN_ANNOUNCEMENT',
          courseId: audience === 'COURSE' ? courseId : null,
          recordedAt: now,
          occurredAt: now,
          expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
          nextAttemptAt: now,
          customTitleAr: titleAr.slice(0, 140),
          customTitleEn: titleEn.slice(0, 140),
          customBodyAr: bodyAr.slice(0, 600),
          customBodyEn: bodyEn.slice(0, 600),
        },
        select: { id: true },
      });

      // Batch audience inserts in D1-safe chunks (<=80 bound params per statement).
      // For <= 40 recipients, materialize + push immediately via bulk batch; for larger
      // audiences, leave deliveryStatus = PENDING so the cron delivery worker fans out safely.
      const audienceRows = recipientIds.map((recipientId) => ({ eventId: event.id, recipientId }));
      for (const slice of chunkForCreateMany(audienceRows, 2)) {
        await prisma.notificationAudience.createMany({ data: slice });
      }
      if (recipientIds.length <= 40) {
        await materializeNotificationsBatch(prisma, event.id, recipientIds, () => now.getTime());
        await prisma.notificationEvent.update({
          where: { id: event.id },
          data: { deliveryStatus: 'COMPLETED' },
        });
        await Promise.all(recipientIds.map((uid) => pushLiveSignal(uid)));
      }

      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'ADMIN_ANNOUNCEMENT_SENT',
        entityType: 'NotificationEvent',
        entityId: event.id,
        metadata: { audience, courseId, sentCount: recipientIds.length },
      });

      res.status(201).json(ok({ sentCount: recipientIds.length, eventId: event.id }));
    } catch (err) {
      next(err);
    }
  });

  /** Toggle free preview flag on a lesson. */
  router.patch('/admin/ops/lessons/:lessonId/preview', ...adminWrite, async (req, res, next) => {
    try {
      const lessonId = String(req.params['lessonId'] ?? '');
      const isFreePreview = Boolean((req.body as Record<string, unknown> | undefined)?.['isFreePreview']);
      const updated = await prisma.lesson.update({
        where: { id: lessonId },
        data: { isFreePreview },
        select: { id: true, isFreePreview: true, titleAr: true, titleEn: true },
      }).catch((err: unknown) => {
        if ((err as { code?: string })?.code === 'P2025') {
          throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
        }
        throw err;
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: isFreePreview ? 'LESSON_PREVIEW_ENABLED' : 'LESSON_PREVIEW_DISABLED',
        entityType: 'Lesson',
        entityId: updated.id,
        metadata: { isFreePreview },
      });
      res.json(ok(updated));
    } catch (err) {
      next(err);
    }
  });

  /** Reorder sections in a course OR lessons in a section safely. */
  router.post('/admin/ops/courses/:courseId/reorder', ...adminWrite, async (req, res, next) => {
    try {
      const courseId = String(req.params['courseId'] ?? '');
      const body = (req.body ?? {}) as {
        sectionIds?: string[];
        sectionId?: string;
        lessonIds?: string[];
      };
      let auditMeta: Record<string, unknown>;
      if (Array.isArray(body.sectionIds) && body.sectionIds.length > 0) {
        const ids = body.sectionIds;
        if (new Set(ids).size !== ids.length) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Duplicate section IDs are not allowed.');
        }
        await withEntityLocks([`course:${courseId}`], () =>
          reorderCourseSectionsSafely(prisma, courseId, ids),
        );
        auditMeta = { kind: 'sections', sectionIds: ids };
      } else if (body.sectionId && Array.isArray(body.lessonIds) && body.lessonIds.length > 0) {
        const sectionId = body.sectionId;
        const ids = body.lessonIds;
        if (new Set(ids).size !== ids.length) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Duplicate lesson IDs are not allowed.');
        }
        await withEntityLocks([`course:${courseId}`], () =>
          reorderSectionLessonsSafely(prisma, courseId, sectionId, ids),
        );
        auditMeta = { kind: 'lessons', sectionId, lessonIds: ids };
      } else {
        throw new ApiError(400, 'VALIDATION_ERROR', 'sectionIds or sectionId + lessonIds required.');
      }
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'COURSE_CONTENT_REORDERED',
        entityType: 'Course',
        entityId: courseId,
        metadata: auditMeta,
      });
      res.json(ok({ reordered: true }));
    } catch (err) {
      next(err);
    }
  });

  /** Duplicate an assessment as a new DRAFT on the same lesson. */
  router.post('/admin/ops/assessments/:assessmentId/clone', ...adminWrite, async (req, res, next) => {
    try {
      const assessmentId = String(req.params['assessmentId'] ?? '');
      const source = await prisma.assessment.findUnique({ where: { id: assessmentId } });
      if (!source) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
      const rawContent = (source.content ?? {}) as Record<string, unknown>;
      const clonedContent = {
        ...rawContent,
        ...(typeof rawContent['titleAr'] === 'string'
          ? { titleAr: `${rawContent['titleAr']} (نسخة)` }
          : {}),
        ...(typeof rawContent['titleEn'] === 'string'
          ? { titleEn: `${rawContent['titleEn']} (Copy)` }
          : {}),
      };
      const cloned = await prisma.assessment.create({
        data: {
          lessonId: source.lessonId,
          kind: source.kind,
          required: source.required,
          status: 'DRAFT',
          content: clonedContent as never,
          version: 0,
        },
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'ASSESSMENT_CLONED',
        entityType: 'Assessment',
        entityId: cloned.id,
        metadata: { sourceId: source.id },
      });
      res.status(201).json(ok({ id: cloned.id }));
    } catch (err) {
      next(err);
    }
  });

  /** Public free preview metadata for a published course. */
  router.get('/catalog/courses/:slug/preview', rateLimit('preview-meta', { windowSec: 60, max: 60 }), async (req, res, next) => {
    try {
      const slug = String(req.params['slug'] ?? '');
      const course = await prisma.course.findFirst({
        where: { slug, status: 'PUBLISHED', deletionRequestedAt: null },
        select: {
          id: true,
          sections: {
            orderBy: { position: 'asc' },
            select: {
              lessons: {
                where: { isFreePreview: true },
                orderBy: { position: 'asc' },
                select: {
                  id: true,
                  titleAr: true,
                  titleEn: true,
                  media: { select: { status: true, durationSeconds: true, externalAssetId: true } },
                },
              },
            },
          },
        },
      });
      if (!course) {
        res.json(ok({ previews: [] }));
        return;
      }
      const previews = course.sections
        .flatMap((s) => s.lessons)
        .filter((l) => l.media?.status === 'READY' && Boolean(l.media.externalAssetId))
        .map((l) => ({
          lessonId: l.id,
          titleAr: l.titleAr,
          titleEn: l.titleEn,
          durationSeconds: l.media?.durationSeconds ?? null,
          streamUrl: `/api/catalog/preview-video/${encodeURIComponent(l.id)}`,
        }));
      res.json(ok({ previews }));
    } catch (err) {
      next(err);
    }
  });

  /** Public redirect to short-lived R2 signed URL for explicitly marked free-preview lessons ONLY (0 Worker RAM). */
  router.get('/catalog/preview-video/:lessonId', rateLimit('preview-video', { windowSec: 60, max: 60 }), async (req, res, next) => {
    try {
      const lessonId = String(req.params['lessonId'] ?? '');
      const lesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: {
          isFreePreview: true,
          section: { select: { course: { select: { status: true, deletionRequestedAt: true } } } },
          media: { select: { status: true, assetId: true } },
        },
      });
      if (
        !lesson ||
        !lesson.isFreePreview ||
        lesson.section.course.status !== 'PUBLISHED' ||
        lesson.section.course.deletionRequestedAt !== null ||
        lesson.media?.status !== 'READY' ||
        !lesson.media.assetId ||
        !storage
      ) {
        throw new ApiError(404, 'NOT_FOUND', 'Free preview video not available.');
      }
      const objectId = lesson.media.assetId;
      const key = objectId.startsWith('lesson-videos/') ? objectId : `lesson-videos/${objectId}`;
      const signedUrl = storage.presign('GET', key, 1800);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, signedUrl);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
