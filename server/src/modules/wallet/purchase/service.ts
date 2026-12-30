import type { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { ApiError } from '../../identity/errors.js';
import { audit } from '../../catalog/audit.js';
import { getLogger } from '../../../logger.js';
import { grantReferralRewardIfEligible } from '../../platform-ops/referrals.js';
import { courseIdForPlan } from '../../catalog/courseTx.js';
import { lockCourseRowShared } from '../../catalog/locks.js';
import { rejectUnknownFields } from '../../catalog/validation.js';
import { compensateEntry, lockWallet, postEntry } from '../ledger.js';
import { assertIdempotencyKey, assertNonEmptyString } from '../money.js';
import { checkGradeMismatch, loadStudentSchoolYear, type CanonicalGrade } from './grade-match.js';
import type { PurchaseInput } from '../types.js';

const DAY_MS = 86_400_000;
const PURCHASE_FIELDS = new Set(['planId', 'idempotencyKey', 'couponCode', 'confirmGradeMismatch']);

/** Deterministic UUID derived from (scope, studentId, idempotencyKey) so retries
 * after a mid-flight D1 crash can detect an already-posted ledger debit and resume
 * instead of double-charging. */
export function deterministicPurchaseId(scope: 'purchase' | 'package-purchase' | 'exam-purchase', studentId: string, key: string): string {
  const hex = createHash('sha256').update(`${scope}:${studentId}:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function ensurePurchaseSubscription(
  db: Pick<PrismaClient, 'subscription'>,
  studentId: string,
  purchase: {
    id: string;
    courseId: string;
    createdAt: Date;
    accessMode: string;
    durationDays: number | null;
    accessEndsAt: Date | null;
  },
) {
  const existing = await db.subscription.findUnique({ where: { purchaseId: purchase.id } });
  if (existing) return existing;
  const base = purchase.createdAt;
  return db.subscription.create({
    data: {
      studentId,
      courseId: purchase.courseId,
      purchaseId: purchase.id,
      startsAt: base,
      expiresAt:
        purchase.accessMode === 'DURATION'
          ? new Date(base.getTime() + (purchase.durationDays ?? 0) * DAY_MS)
          : purchase.accessEndsAt,
    },
  });
}

export function computeCouponDiscount(
  pricePiastres: number,
  discountType: string,
  discountValue: number,
): number {
  if (pricePiastres <= 0 || discountValue <= 0) return 0;
  if (discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(1, Math.trunc(discountValue)));
    return Math.min(pricePiastres, Math.floor((pricePiastres * pct) / 100));
  }
  return Math.min(pricePiastres, Math.trunc(discountValue));
}

function toPurchaseView(purchase: Record<string, unknown>, subscription: Record<string, unknown>) {
  return {
    id: purchase['id'],
    planId: purchase['planId'],
    courseId: purchase['courseId'],
    subjectId: purchase['subjectId'] ?? null,
    subjectNameAr: purchase['subjectNameAr'] ?? null,
    subjectNameEn: purchase['subjectNameEn'] ?? null,
    teacherId: purchase['teacherId'] ?? null,
    teacherNameAr: purchase['teacherNameAr'] ?? null,
    teacherNameEn: purchase['teacherNameEn'] ?? null,
    pricePiastres: purchase['pricePiastres'],
    durationDays: purchase['durationDays'],
    accessMode: purchase['accessMode'],
    accessEndsAt: purchase['accessEndsAt']
      ? (purchase['accessEndsAt'] as Date).toISOString()
      : null,
    createdAt: (purchase['createdAt'] as Date).toISOString(),
    subscription: {
      id: subscription['id'],
      startsAt: (subscription['startsAt'] as Date).toISOString(),
      expiresAt: subscription['expiresAt']
        ? (subscription['expiresAt'] as Date).toISOString()
        : null,
    },
  };
}

/**
 * Explicit student purchase. One transaction: idempotency gate → trusted
 * plan snapshot → wallet lock → balance check → debit → purchase →
 * subscription. Any failure rolls back everything: no partial debit,
 * purchase, or access. Later plan edits never touch the snapshot.
 */
export async function purchaseCourse(
  prisma: PrismaClient,
  studentId: string,
  input: PurchaseInput,
) {
  rejectUnknownFields(input, PURCHASE_FIELDS);
  const planId = assertNonEmptyString(input.planId, 'planId', 64);
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  const couponCode =
    typeof input.couponCode === 'string' && input.couponCode.trim().length > 0
      ? input.couponCode.trim().toUpperCase()
      : null;
  if (input.confirmGradeMismatch !== undefined && typeof input.confirmGradeMismatch !== 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'confirmGradeMismatch must be a boolean.', {
      field: 'confirmGradeMismatch',
    });
  }
  const confirmGradeMismatch = input.confirmGradeMismatch === true;
  if (
    await prisma.packagePurchase.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
    })
  ) {
    throw new ApiError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency key was used for a package purchase.',
    );
  }

  // Fast idempotent replay outside the write tx (confirmed inside too).
  const prior = await prisma.purchase.findUnique({
    where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
  });
  if (prior) {
    if (prior.planId !== planId) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used for a different plan.',
      );
    }
    const sub = await prisma.subscription.findUnique({ where: { purchaseId: prior.id } });
    if (sub) {
      return toPurchaseView(
        prior as unknown as Record<string, unknown>,
        sub as unknown as Record<string, unknown>,
      );
    }
    // Missing subscription from an interrupted D1 write — fall through into lock to repair.
  }

  try {
    // Join the canonical M3 course lock so archive, plan mutation and
    // permanent deletion cannot interleave with a purchase decision.
    const courseId = await courseIdForPlan(prisma, planId);
    const lockKeys = couponCode
      ? [`wallet:${studentId}`, `course:${courseId}`, `coupon:${couponCode}`]
      : [`wallet:${studentId}`, `course:${courseId}`];
    const result = await withEntityLocks(lockKeys, (signal) =>
      prisma.$transaction(async (tx) => {
        if (signal.aborted) {
          throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
        }
        await lockCourseRowShared(tx, courseId);
      const replay = await tx.purchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
      });
      if (replay) {
        if (replay.planId !== planId) {
          throw new ApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key was already used for a different plan.',
          );
        }
        const sub = await ensurePurchaseSubscription(tx, studentId, replay);
        return { purchase: replay, subscription: sub };
      }
      // Trusted server-side plan + active published course (never client input).
      const plan = await tx.subscriptionPlan.findUnique({
        where: { id: planId },
        include: {
          course: {
            select: {
              id: true,
              slug: true,
              status: true,
              deletionRequestedAt: true,
              grade: true,
              subjectId: true,
              teacherId: true,
              subject: { select: { nameAr: true, nameEn: true } },
              teacher: { select: { nameAr: true, nameEn: true } },
            },
          },
        },
      });
      if (!plan || plan.course.status !== 'PUBLISHED' || plan.course.deletionRequestedAt !== null) {
        throw new ApiError(404, 'NOT_FOUND', 'This plan is not available for purchase.');
      }
      const studentSchoolYear = await loadStudentSchoolYear(tx, studentId);
      const gradeCheck = checkGradeMismatch(studentSchoolYear, plan.course.grade);
      let confirmedMismatch: { studentGrade: CanonicalGrade; courseGrade: CanonicalGrade } | null = null;
      if (gradeCheck.mismatch) {
        if (!confirmGradeMismatch) {
          throw new ApiError(
            409,
            'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
            'This course belongs to a different grade than your registered grade. Explicit confirmation is required.',
            { studentGrade: gradeCheck.studentGrade, courseGrade: gradeCheck.targetGrade },
          );
        }
        confirmedMismatch = {
          studentGrade: gradeCheck.studentGrade,
          courseGrade: gradeCheck.targetGrade,
        };
      }
      const wallet = await lockWallet(tx, studentId);
      if (
        await tx.packagePurchase.findUnique({
          where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
        })
      ) {
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key was used for a package purchase.',
        );
      }
      // Re-check idempotency AFTER the wallet lock. Concurrent identical
      // requests all pass the earlier read, then serialize on the wallet row;
      // whoever commits first has already debited, so a loser that re-decided
      // affordability here would deny itself with INSUFFICIENT_FUNDS for a
      // purchase it is entitled to replay. The post-lock read observes the
      // winner's committed row (READ COMMITTED takes a fresh snapshot per
      // statement), so the retry converges on the same purchase.
      const settled = await tx.purchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
      });
      if (settled) {
        if (settled.planId !== planId) {
          throw new ApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key was already used for a different plan.',
          );
        }
        const sub = await ensurePurchaseSubscription(tx, studentId, settled);
        return { purchase: settled, subscription: sub };
      }
      // Different tabs/clicks can carry different idempotency keys. Check
      // ownership after the wallet lock so even those concurrent requests
      // cannot buy the same active course twice. An exact replay above still
      // returns its original receipt without another debit.
      const now = new Date();
      if (await tx.subscription.findFirst({ where: {
        studentId, courseId: plan.course.id,
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      }, select: { id: true } })) {
        throw new ApiError(409, 'COURSE_ALREADY_SUBSCRIBED', 'You already have access to this course. No payment was taken.');
      }
      let appliedCoupon: { id: string; code: string; discountPiastres: number } | null = null;
      let effectivePrice = plan.currentPricePiastres;
      if (couponCode) {
        const coupon = await tx.coupon.findUnique({ where: { code: couponCode } });
        if (
          !coupon ||
          !coupon.active ||
          (coupon.expiresAt !== null && coupon.expiresAt <= now) ||
          (coupon.courseId !== null && coupon.courseId !== plan.course.id)
        ) {
          throw new ApiError(400, 'COUPON_INVALID', 'Coupon code is invalid or expired.');
        }
        if (coupon.discountType === 'WALLET_CREDIT_PIASTRES') {
          throw new ApiError(
            400,
            'COUPON_WALLET_ONLY',
            'This code is a wallet recharge voucher. Redeem it on your Wallet page.',
          );
        }
        if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
          throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
        }
        const alreadyUsed = await tx.couponRedemption.findUnique({
          where: { couponId_studentId: { couponId: coupon.id, studentId } },
        });
        if (alreadyUsed) {
          throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
        }
        const discountPiastres = computeCouponDiscount(
          plan.currentPricePiastres,
          coupon.discountType,
          coupon.discountValue,
        );
        effectivePrice = Math.max(0, plan.currentPricePiastres - discountPiastres);
        appliedCoupon = { id: coupon.id, code: coupon.code, discountPiastres };
      }

      if (wallet.balancePiastres < effectivePrice) {
        throw new ApiError(
          402,
          'INSUFFICIENT_FUNDS',
          'Wallet balance is insufficient for this plan.',
        );
      }
      if (
        ['TERM_END', 'YEAR_END'].includes(plan.accessMode) &&
        (!plan.accessEndsAt || plan.accessEndsAt <= now)
      ) {
        throw new ApiError(409, 'OFFER_EXPIRED', 'The access deadline has passed.');
      }
      // Deterministic write order safe under non-transactional D1 callbacks:
      // detect prior debit (crash-resume) -> burn coupon -> debit wallet -> create purchase + couponRedemption + subscription.
      const purchaseId = deterministicPurchaseId('purchase', studentId, idempotencyKey);
      const existingDebit = await tx.walletLedgerEntry.findUnique({
        where: { refType_refId: { refType: 'PURCHASE', refId: purchaseId } },
        select: { id: true, amountPiastres: true },
      });
      let alreadyDebited = Boolean(
        effectivePrice > 0 && existingDebit && existingDebit.amountPiastres === -effectivePrice,
      );
      if (existingDebit && !alreadyDebited) {
        await compensateEntry(tx, wallet.id, existingDebit.amountPiastres, 'PURCHASE', purchaseId);
        alreadyDebited = false;
      }
      let couponBurned = false;
      let debitedNow = false;
      if (!alreadyDebited) {
        if (appliedCoupon) {
          const updatedCoupon = await tx.$executeRaw(
            Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${appliedCoupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
          );
          if (updatedCoupon !== 1) {
            throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
          }
          couponBurned = true;
        }
        if (effectivePrice > 0) {
          try {
            await postEntry(
              tx,
              wallet.id,
              -effectivePrice,
              'DEBIT_PURCHASE',
              'PURCHASE',
              purchaseId,
            );
            debitedNow = true;
          } catch (err) {
            if (appliedCoupon && couponBurned) {
              await tx.$executeRaw(
                Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
              ).catch(() => undefined);
            }
            throw err;
          }
        }
      }
      if (signal.aborted) {
        if (debitedNow && effectivePrice > 0) {
          await compensateEntry(tx, wallet.id, -effectivePrice, 'PURCHASE', purchaseId).catch(() => undefined);
        }
        if (appliedCoupon && couponBurned) {
          await tx.$executeRaw(
            Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
          ).catch(() => undefined);
        }
        throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
      }
      // Once prior access has expired, a new purchase starts immediately.
      const base = now;
      let purchase;
      let subscription;
      let redemptionCreated = false;
      try {
        purchase = await tx.purchase.create({
          data: {
            id: purchaseId,
            studentId,
            planId: plan.id,
            courseId: plan.course.id,
            subjectId: plan.course.subjectId,
            subjectNameAr: plan.course.subject?.nameAr ?? null,
            subjectNameEn: plan.course.subject?.nameEn ?? null,
            teacherId: plan.course.teacherId,
            teacherNameAr: plan.course.teacher?.nameAr ?? null,
            teacherNameEn: plan.course.teacher?.nameEn ?? null,
            pricePiastres: effectivePrice,
            durationDays: plan.durationDays,
            accessMode: plan.accessMode,
            accessEndsAt: plan.accessEndsAt,
            idempotencyKey,
          },
        });
        if (appliedCoupon) {
          await tx.couponRedemption.create({
            data: {
              couponId: appliedCoupon.id,
              studentId,
              purchaseId: purchase.id,
              discountPiastres: appliedCoupon.discountPiastres,
            },
          });
          redemptionCreated = true;
        }
        subscription = await tx.subscription.create({
          data: {
            studentId,
            courseId: plan.course.id,
            purchaseId: purchase.id,
            startsAt: base,
            expiresAt:
              plan.accessMode === 'DURATION'
                ? new Date(base.getTime() + plan.durationDays! * DAY_MS)
                : plan.accessEndsAt,
          },
        });
      } catch (err) {
        // Compensate ONLY if the purchase row is confirmed absent; if deleteMany failed
        // transiently and purchase survived, do NOT refund wallet/coupon so retry repairs access cleanly.
        if (purchase && !subscription) {
          await tx.purchase.deleteMany({ where: { id: purchase.id } }).catch(() => undefined);
        }
        const survivingPurchase = await tx.purchase
          .findUnique({ where: { id: purchaseId }, select: { id: true } })
          .catch(() => ({ id: purchaseId }));
        if (!survivingPurchase) {
          if (appliedCoupon && redemptionCreated) {
            await tx.couponRedemption
              .deleteMany({ where: { couponId: appliedCoupon.id, studentId } })
              .catch(() => undefined);
          }
          if (debitedNow && effectivePrice > 0) {
            await compensateEntry(tx, wallet.id, -effectivePrice, 'PURCHASE', purchaseId).catch(() => undefined);
          }
          if (appliedCoupon && couponBurned) {
            await tx.$executeRaw(
              Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
            ).catch(() => undefined);
          }
        }
        throw err;
      }
      await audit(tx, {
        actorUserId: studentId,
        action: 'COURSE_PURCHASED',
        entityType: 'Purchase',
        entityId: purchase.id,
        metadata: {
          courseId: plan.course.id,
          pricePiastres: effectivePrice,
          originalPricePiastres: plan.currentPricePiastres,
          ...(appliedCoupon
            ? { couponCode: appliedCoupon.code, discountPiastres: appliedCoupon.discountPiastres }
            : {}),
          ...(confirmedMismatch
            ? {
                gradeMismatchConfirmed: true,
                studentGrade: confirmedMismatch.studentGrade,
                courseGrade: confirmedMismatch.courseGrade,
              }
            : {}),
          durationDays: plan.durationDays,
        },
      });
      return { purchase, subscription };
    }),
    );
    const purchaseRow = result.purchase as unknown as Record<string, unknown>;
    const paidPiastres =
      typeof purchaseRow['pricePiastres'] === 'number' ? purchaseRow['pricePiastres'] : 0;
    const purchaseRecordId =
      typeof purchaseRow['id'] === 'string' ? purchaseRow['id'] : '';
    if (purchaseRecordId && paidPiastres > 0) {
      await grantReferralRewardIfEligible(
        prisma,
        studentId,
        purchaseRecordId,
        paidPiastres,
      ).catch((err) =>
        getLogger().error(
          { err, studentId, purchaseId: purchaseRecordId },
          'referral_reward_grant_failed',
        ),
      );
    }
    return toPurchaseView(
      purchaseRow,
      result.subscription as unknown as Record<string, unknown>,
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      // A concurrent identical request may have committed first. Converge on
      // that result; only a mismatched plan is an idempotency conflict.
      const winner = await prisma.purchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
      });
      if (winner) {
        if (winner.planId !== planId) {
          throw new ApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key was already used for a different plan.',
          );
        }
        const sub = await ensurePurchaseSubscription(prisma, studentId, winner);
        return toPurchaseView(
          winner as unknown as Record<string, unknown>,
          sub as unknown as Record<string, unknown>,
        );
      }
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This purchase was already submitted.');
    }
    throw err;
  }
}

export async function listMyPurchases(prisma: PrismaClient, studentId: string, limit = 100, skip = 0) {
  const rows = await prisma.purchase.findMany({
    where: { studentId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit, skip,
  });
  const subs: Awaited<ReturnType<typeof prisma.subscription.findMany>> = [];
  for (const idChunk of chunkForIn(rows.map((p) => p.id), 2)) {
    const found = await prisma.subscription.findMany({
      where: { studentId, revokedAt: null, purchaseId: { in: idChunk } },
    });
    subs.push(...found);
  }
  const byPurchase = new Map(subs.map((s) => [s.purchaseId, s]));
  return rows.map((p) => {
    const sub = byPurchase.get(p.id);
    return {
      id: p.id,
      planId: p.planId,
      courseId: p.courseId,
      subjectId: p.subjectId,
      subjectNameAr: p.subjectNameAr,
      subjectNameEn: p.subjectNameEn,
      teacherId: p.teacherId,
      teacherNameAr: p.teacherNameAr,
      teacherNameEn: p.teacherNameEn,
      pricePiastres: p.pricePiastres,
      durationDays: p.durationDays,
      accessMode: p.accessMode,
      accessEndsAt: p.accessEndsAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      subscription: sub
        ? {
            id: sub.id,
            startsAt: sub.startsAt.toISOString(),
            expiresAt: sub.expiresAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}

export async function listMySubscriptions(
  prisma: PrismaClient,
  studentId: string,
  limit = 100,
  skip = 0,
) {
  const rows = await prisma.subscription.findMany({
    where: { studentId, revokedAt: null },
    orderBy: [{ expiresAt: 'desc' }, { id: 'desc' }],
    take: limit,
    skip,
  });
  return rows.map((s) => ({
    id: s.id,
    courseId: s.courseId,
    purchaseId: s.purchaseId,
    packagePurchaseId: s.packagePurchaseId,
    startsAt: s.startsAt.toISOString(),
    expiresAt: s.expiresAt?.toISOString() ?? null,
  }));
}
