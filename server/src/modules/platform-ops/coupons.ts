import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { rateLimit, requireAuth, requireStudent as requireStudentRole } from '../identity/middleware.js';
import { audit } from '../catalog/audit.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { MAX_RECHARGE_PIASTRES } from '../wallet/errors.js';
import { lockWallet, postEntry } from '../wallet/ledger.js';
import { computeCouponDiscount } from '../wallet/purchase/service.js';
import { requireStudent } from '../wallet/purchase/packages.js';
import { actorId, adminRead, adminWrite, ALLOWED_DISCOUNT_TYPES, studentWrite } from './shared.js';

export function createCouponsRouter(prisma: PrismaClient): Router {
  const router = Router();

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
    },
  );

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
    },
  );

  return router;
}
