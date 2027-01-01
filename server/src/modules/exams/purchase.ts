import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { ApiError } from '../identity/errors.js';
import { auditBestEffort } from '../catalog/audit.js';
import { compensateEntry, lockWallet, postEntry } from '../wallet/ledger.js';
import { assertIdempotencyKey } from '../wallet/money.js';
import { computeCouponDiscount, deterministicPurchaseId } from '../wallet/purchase/service.js';
import { evaluateStudentExamAccess } from './access.js';

export interface PurchaseExamInput {
  idempotencyKey: unknown;
  couponCode?: unknown;
}

export async function purchaseComprehensiveExam(
  prisma: PrismaClient,
  studentId: string,
  examId: string,
  input: PurchaseExamInput,
  nowMs: number = Date.now(),
) {
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  const couponCode =
    typeof input.couponCode === 'string' && input.couponCode.trim().length > 0
      ? input.couponCode.trim().toUpperCase()
      : null;

  const lockKeys = [
    `wallet:${studentId}`,
    `exam-purchase:${examId}:${studentId}`,
    ...(couponCode ? [`coupon:${couponCode}`] : []),
  ];

  return withEntityLocks(lockKeys, async (signal) => {
    const existing = await prisma.comprehensiveExamEntitlement.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
    });
    if (existing) {
      if (existing.examId !== examId) {
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key was already used for a different exam.',
        );
      }
      return {
        entitlement: {
          id: existing.id,
          examId: existing.examId,
          pricePiastres: existing.pricePiastres,
          couponCode: existing.couponCode,
          createdAt: existing.createdAt.toISOString(),
        },
        duplicate: true,
      };
    }

    const exam = await prisma.comprehensiveExam.findUnique({
      where: { id: examId },
      include: {
        courseLinks: { select: { courseId: true } },
        packageLinks: { select: { packageId: true } },
      },
    });
    if (!exam || exam.status !== 'PUBLISHED') {
      throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }

    const access = await evaluateStudentExamAccess(prisma, exam, studentId, nowMs);
    if (access.eligible) {
      throw new ApiError(409, 'EXAM_ALREADY_UNLOCKED', 'You already have access to this exam.');
    }
    if (access.reason !== 'PAYMENT_REQUIRED') {
      throw new ApiError(403, access.reason, 'You are not eligible to purchase this exam.');
    }

    const nowDate = new Date(nowMs);
    let discountPiastres = 0;
    let couponId: string | null = null;
    let couponMaxRedemptions: number | null = null;
    let entitlementCreated = false;

    if (couponCode) {
      const coupon = await prisma.coupon.findUnique({ where: { code: couponCode } });
      if (!coupon || !coupon.active) {
        throw new ApiError(400, 'COUPON_INVALID', 'Invalid or inactive coupon code.');
      }
      if (coupon.expiresAt && coupon.expiresAt.getTime() <= nowMs) {
        throw new ApiError(400, 'COUPON_EXPIRED', 'This coupon has expired.');
      }
      if (coupon.discountType === 'WALLET_CREDIT_PIASTRES') {
        throw new ApiError(400, 'COUPON_INVALID', 'This coupon can only be redeemed for wallet credit.');
      }
      if (coupon.courseId) {
        throw new ApiError(400, 'COUPON_INVALID', 'This coupon is restricted to a specific course.');
      }
      if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
        throw new ApiError(400, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
      }
      const alreadyUsed = await prisma.couponRedemption.findUnique({
        where: { couponId_studentId: { couponId: coupon.id, studentId } },
        select: { id: true },
      });
      if (alreadyUsed) {
        throw new ApiError(400, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
      }
      discountPiastres = computeCouponDiscount(
        exam.pricePiastres,
        coupon.discountType,
        coupon.discountValue,
      );
      couponId = coupon.id;
      couponMaxRedemptions = coupon.maxRedemptions;
    }

    const finalPricePiastres = Math.max(0, exam.pricePiastres - discountPiastres);
    const purchaseId = deterministicPurchaseId('exam-purchase', studentId, idempotencyKey);

    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }

    const existingDebit = await prisma.walletLedgerEntry.findUnique({
      where: { refType_refId: { refType: 'EXAM_PURCHASE', refId: purchaseId } },
      select: { id: true, amountPiastres: true },
    });

    let walletId: string | null = null;
    if (finalPricePiastres > 0 || existingDebit) {
      const wallet = await lockWallet(prisma, studentId);
      walletId = wallet.id;
    }

    let alreadyDebited = Boolean(
      finalPricePiastres > 0 && existingDebit && existingDebit.amountPiastres === -finalPricePiastres,
    );
    if (existingDebit && !alreadyDebited && walletId) {
      await compensateEntry(prisma, walletId, existingDebit.amountPiastres, 'EXAM_PURCHASE', purchaseId);
      alreadyDebited = false;
    }

    let debitedNow = false;
    if (!alreadyDebited && finalPricePiastres > 0 && walletId) {
      const wallet = await lockWallet(prisma, studentId);
      if (wallet.balancePiastres < finalPricePiastres) {
        throw new ApiError(409, 'INSUFFICIENT_BALANCE', 'Insufficient wallet balance.');
      }
      await postEntry(
        prisma,
        wallet.id,
        -finalPricePiastres,
        'DEBIT_PURCHASE',
        'EXAM_PURCHASE',
        purchaseId,
      );
      debitedNow = true;
    }

    if (signal.aborted) {
      if (debitedNow && walletId) {
        await compensateEntry(
          prisma,
          walletId,
          -finalPricePiastres,
          'EXAM_PURCHASE',
          purchaseId,
        ).catch(() => undefined);
      }
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }

    let couponClaimed = false;
    try {
      if (couponId) {
        const updated = await prisma.coupon.updateMany({
          where: {
            id: couponId,
            active: true,
            ...(couponMaxRedemptions !== null ? { redeemedCount: { lt: couponMaxRedemptions } } : {}),
          },
          data: { redeemedCount: { increment: 1 } },
        });
        if (updated.count !== 1) {
          throw new ApiError(400, 'COUPON_EXHAUSTED', 'Coupon is no longer available.');
        }
        couponClaimed = true;
      }

      const entitlement = await prisma.comprehensiveExamEntitlement.create({
        data: {
          id: purchaseId,
          examId: exam.id,
          studentId,
          pricePiastres: finalPricePiastres,
          couponCode,
          idempotencyKey,
        },
      });

      entitlementCreated = true;
      if (couponId) {
        await prisma.couponRedemption.create({
          data: {
            couponId,
            studentId,
            purchaseId: entitlement.id,
            discountPiastres,
          },
        });
      }

      await auditBestEffort(prisma, {
        actorUserId: studentId,
        action: 'EXAM_PURCHASED',
        entityType: 'ComprehensiveExam',
        entityId: exam.id,
        metadata: {
          entitlementId: entitlement.id,
          pricePiastres: finalPricePiastres,
          discountPiastres,
          usedCoupon: Boolean(couponCode),
        },
      });

      return {
        entitlement: {
          id: entitlement.id,
          examId: entitlement.examId,
          pricePiastres: entitlement.pricePiastres,
          couponCode: entitlement.couponCode,
          createdAt: entitlement.createdAt.toISOString(),
        },
        discountPiastres,
        duplicate: false,
        purchasedAt: nowDate.toISOString(),
      };
    } catch (err) {
      if (entitlementCreated) {
        await prisma.comprehensiveExamEntitlement
          .deleteMany({ where: { id: purchaseId } })
          .catch(() => undefined);
      }
      const surviving = await prisma.comprehensiveExamEntitlement
        .findUnique({ where: { id: purchaseId }, select: { id: true } })
        .catch(() => ({ id: purchaseId }));
      if (!surviving) {
        if (couponClaimed && couponId) {
          await prisma.coupon
            .updateMany({
              where: { id: couponId, redeemedCount: { gt: 0 } },
              data: { redeemedCount: { decrement: 1 } },
            })
            .catch(() => undefined);
        }
        if (debitedNow && walletId) {
          await compensateEntry(
            prisma,
            walletId,
            -finalPricePiastres,
            'EXAM_PURCHASE',
            purchaseId,
          ).catch(() => undefined);
        }
      }
      throw err;
    }
  });
}
