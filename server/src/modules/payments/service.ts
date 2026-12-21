import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { getLogger } from '../../logger.js';
import { ApiError } from '../identity/errors.js';
import { verifyPassword } from '../identity/password.js';
import { auditBestEffort } from '../catalog/audit.js';
import { rejectUnknownFields } from '../catalog/validation.js';
import { loadPackageWithMembers } from '../catalog/packages.js';
import { effectiveSlotTuple, isSlotBindingValid } from '../catalog/packages-eligibility.js';
import { fulfillItem } from '../catalog/packages-hooks.js';
import {
  checkGradeMismatch,
  loadStudentSchoolYear,
  type CanonicalGrade,
} from '../wallet/purchase/grade-match.js';
import { evaluateCoverage } from '../wallet/purchase/packages.js';
import { computeCouponDiscount, deterministicPurchaseId } from '../wallet/purchase/service.js';
import { grantReferralRewardIfEligible } from '../platform-ops/referrals.js';
import type { PaymobConfig } from './config.js';
import {
  createPaymobIntention,
  refundPaymobTransaction,
  voidPaymobTransaction,
  type PaymobFetch,
} from './client.js';
import { verifyPaymobTransactionHmac } from './hmac.js';

const DAY_MS = 86_400_000;
const START_PAYMOB_FIELDS = new Set([
  'targetType',
  'targetId',
  'couponCode',
  'confirmGradeMismatch',
]);

export interface StartPaymobCheckoutInput {
  targetType: 'COURSE_PLAN' | 'PACKAGE';
  targetId: string;
  couponCode?: string;
  confirmGradeMismatch?: boolean;
}

function splitName(displayName: string): { firstName: string; lastName: string } {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Student', lastName: 'FAYQ' };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: 'FAYQ' };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(' ') };
}

async function resolveDiscount(
  prisma: PrismaClient,
  studentId: string,
  basePricePiastres: number,
  courseId: string | null,
  couponCode: string | null,
  now: Date,
): Promise<{ couponId: string; code: string; discountPiastres: number; effectivePrice: number } | null> {
  if (!couponCode) return null;
  const coupon = await prisma.coupon.findUnique({ where: { code: couponCode } });
  if (
    !coupon ||
    !coupon.active ||
    (coupon.expiresAt !== null && coupon.expiresAt <= now) ||
    (coupon.courseId !== null && courseId !== null && coupon.courseId !== courseId) ||
    (coupon.courseId !== null && courseId === null)
  ) {
    throw new ApiError(400, 'COUPON_INVALID', 'Coupon code is invalid or expired.');
  }
  if (coupon.discountType === 'WALLET_CREDIT_PIASTRES') {
    throw new ApiError(400, 'COUPON_WALLET_ONLY', 'This code is a wallet recharge voucher.');
  }
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
    throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
  }
  const alreadyUsed = await prisma.couponRedemption.findUnique({
    where: { couponId_studentId: { couponId: coupon.id, studentId } },
  });
  if (alreadyUsed) {
    throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
  }
  const discountPiastres = computeCouponDiscount(
    basePricePiastres,
    coupon.discountType,
    coupon.discountValue,
  );
  return {
    couponId: coupon.id,
    code: coupon.code,
    discountPiastres,
    effectivePrice: Math.max(0, basePricePiastres - discountPiastres),
  };
}

export async function startPaymobCheckout(
  prisma: PrismaClient,
  cfg: PaymobConfig,
  studentId: string,
  input: StartPaymobCheckoutInput,
  fetchFn?: PaymobFetch,
) {
  if (!cfg.enabled) {
    throw new ApiError(503, 'PAYMOB_NOT_CONFIGURED', 'Online card & wallet payments are not active yet.');
  }
  rejectUnknownFields(input, START_PAYMOB_FIELDS);
  if (input.targetType !== 'COURSE_PLAN' && input.targetType !== 'PACKAGE') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid checkout target type.');
  }
  const targetId = typeof input.targetId === 'string' ? input.targetId.trim() : '';
  if (!targetId || targetId.length > 64) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid checkout target ID.');
  }
  if (input.confirmGradeMismatch !== undefined && typeof input.confirmGradeMismatch !== 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'confirmGradeMismatch must be a boolean.', {
      field: 'confirmGradeMismatch',
    });
  }
  const confirmGradeMismatch = input.confirmGradeMismatch === true;
  const couponCode =
    typeof input.couponCode === 'string' && input.couponCode.trim().length > 0
      ? input.couponCode.trim().toUpperCase()
      : null;

  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, email: true, phone: true, displayName: true, disabledAt: true },
  });
  if (!student || student.disabledAt) {
    throw new ApiError(403, 'FORBIDDEN', 'Account is not active.');
  }

  const now = new Date();
  const studentSchoolYear = await loadStudentSchoolYear(prisma, studentId);
  const checkoutLockKey = `paymob-checkout:${studentId}:${input.targetType}:${targetId}`;
  const PENDING_COOLDOWN_MS = 20_000;

  return withEntityLocks([checkoutLockKey], async () => {
    let amountPiastres = 0;
    let itemName = '';
    let itemDescription = '';

    if (input.targetType === 'COURSE_PLAN') {
      const plan = await prisma.subscriptionPlan.findUnique({
        where: { id: targetId },
        include: {
          course: {
            select: {
              id: true,
              titleEn: true,
              titleAr: true,
              grade: true,
              status: true,
              deletionRequestedAt: true,
            },
          },
        },
      });
      if (!plan || plan.course.status !== 'PUBLISHED' || plan.course.deletionRequestedAt !== null) {
        throw new ApiError(404, 'NOT_FOUND', 'This plan is not available for purchase.');
      }
      if (['TERM_END', 'YEAR_END'].includes(plan.accessMode) && (!plan.accessEndsAt || plan.accessEndsAt <= now)) {
        throw new ApiError(409, 'OFFER_EXPIRED', 'The access deadline has passed.');
      }
      const existingSub = await prisma.subscription.findFirst({
        where: {
          studentId,
          courseId: plan.course.id,
          revokedAt: null,
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        select: { id: true },
      });
      if (existingSub) {
        throw new ApiError(409, 'COURSE_ALREADY_SUBSCRIBED', 'You already have access to this course.');
      }
      const gradeCheck = checkGradeMismatch(studentSchoolYear, plan.course.grade);
      if (gradeCheck.mismatch && !confirmGradeMismatch) {
        throw new ApiError(
          409,
          'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
          'This course belongs to a different grade than your registered grade. Explicit confirmation is required.',
          { studentGrade: gradeCheck.studentGrade, courseGrade: gradeCheck.targetGrade },
        );
      }
      const discount = await resolveDiscount(
        prisma,
        studentId,
        plan.currentPricePiastres,
        plan.course.id,
        couponCode,
        now,
      );
      amountPiastres = discount ? discount.effectivePrice : plan.currentPricePiastres;
      itemName = plan.course.titleEn || plan.course.titleAr;
      itemDescription = `FAYQ Course Access (${plan.accessMode})`;
    } else {
      const pkg = await loadPackageWithMembers(prisma, targetId);
      if (!pkg || pkg.status !== 'PUBLISHED' || pkg.endsAt <= now) {
        throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'This package is not available.');
      }
      // Check both active subscriptions and prior covering presale PackagePurchase rows.
      const coverage = await evaluateCoverage(prisma, studentId, pkg, now);
      if (!coverage.purchasable) {
        throw new ApiError(
          409,
          'ALREADY_SUBSCRIBED',
          'You already have active access to all courses in this package.',
        );
      }
      const gradesToCheck: Array<string | null | undefined> = [pkg.grade];
      for (const m of pkg.members) {
        if (isSlotBindingValid(pkg, m, m.course)) {
          gradesToCheck.push(m.course?.grade);
        }
      }
      const mismatchedGrades: CanonicalGrade[] = [];
      let mismatchStudentGrade: CanonicalGrade | null = null;
      for (const grade of gradesToCheck) {
        const check = checkGradeMismatch(studentSchoolYear, grade);
        if (check.mismatch) {
          mismatchStudentGrade = check.studentGrade;
          if (!mismatchedGrades.includes(check.targetGrade)) {
            mismatchedGrades.push(check.targetGrade);
          }
        }
      }
      if (mismatchStudentGrade && mismatchedGrades.length > 0 && !confirmGradeMismatch) {
        throw new ApiError(
          409,
          'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
          'This package belongs to a different grade than your registered grade. Explicit confirmation is required.',
          {
            studentGrade: mismatchStudentGrade,
            packageGrade: mismatchedGrades[0]!,
            ...(mismatchedGrades.length > 1 ? { mismatchedGrades } : {}),
          },
        );
      }
      const discount = await resolveDiscount(
        prisma,
        studentId,
        pkg.pricePiastres,
        null,
        couponCode,
        now,
      );
      amountPiastres = discount ? discount.effectivePrice : pkg.pricePiastres;
      itemName = pkg.titleEn || pkg.titleAr;
      itemDescription = 'FAYQ 3-Course Study Package';
    }

    if (!Number.isSafeInteger(amountPiastres) || amountPiastres <= 0) {
      throw new ApiError(
        400,
        'PAYMOB_ZERO_AMOUNT',
        'Use wallet checkout for free or 100%-discounted items.',
      );
    }

    // CHAOS-1: block rapid button-spam / multi-tab duplicate intentions; expire abandoned older ones.
    const pendingRows = await prisma.paymobPayment.findMany({
      where: {
        studentId,
        targetType: input.targetType,
        targetId,
        status: 'PENDING',
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });
    const newestPending = pendingRows[0];
    if (newestPending && now.getTime() - newestPending.createdAt.getTime() < PENDING_COOLDOWN_MS) {
      throw new ApiError(
        409,
        'CHECKOUT_ALREADY_IN_PROGRESS',
        'A checkout session for this item was just started. Please wait a few seconds or continue in your open payment tab.',
      );
    }
    if (pendingRows.length > 0) {
      await prisma.paymobPayment.updateMany({
        where: { id: { in: pendingRows.map((p) => p.id) }, status: 'PENDING' },
        data: { status: 'EXPIRED', failureReason: 'SUPERSEDED_BY_NEW_CHECKOUT' },
      });
    }

    const merchantOrderId = `fayq-${randomUUID()}`;
    const payment = await prisma.paymobPayment.create({
      data: {
        merchantOrderId,
        studentId,
        targetType: input.targetType,
        targetId,
        couponCode,
        amountPiastres,
        currency: 'EGP',
        status: 'PENDING',
      },
    });

    const { firstName, lastName } = splitName(student.displayName);
    const intention = await createPaymobIntention(
      cfg,
      {
        amountPiastres,
        currency: 'EGP',
        merchantOrderId,
        itemName,
        itemDescription,
        customer: {
          firstName,
          lastName,
          email: student.email,
          phone: student.phone,
        },
        redirectionUrl: `${cfg.appPublicUrl}/#/checkout/result?merchant_order_id=${encodeURIComponent(merchantOrderId)}`,
        notificationUrl: `${cfg.appPublicUrl}/api/payments/paymob/webhook`,
      },
      fetchFn,
    ).catch(async (err) => {
      await prisma.paymobPayment
        .update({
          where: { id: payment.id },
          data: { status: 'FAILED', failureReason: 'INTENTION_ERROR' },
        })
        .catch(() => undefined);
      throw err;
    });

    await prisma.paymobPayment.update({
      where: { id: payment.id },
      data: { intentionId: intention.intentionId },
    });

    return {
      paymentId: payment.id,
      merchantOrderId,
      amountPiastres,
      currency: 'EGP' as const,
      checkoutUrl: intention.checkoutUrl,
    };
  });
}

function extractMerchantOrderId(obj: Record<string, unknown>): string | null {
  const order = obj['order'];
  if (order && typeof order === 'object') {
    const orderRecord = order as Record<string, unknown>;
    if (typeof orderRecord['merchant_order_id'] === 'string' && orderRecord['merchant_order_id'].trim()) {
      return orderRecord['merchant_order_id'].trim();
    }
  }
  if (typeof obj['special_reference'] === 'string' && obj['special_reference'].trim()) {
    return obj['special_reference'].trim();
  }
  return null;
}

async function fulfillPaidCoursePlan(
  prisma: PrismaClient,
  payment: {
    id: string;
    merchantOrderId: string;
    studentId: string;
    targetId: string;
    couponCode: string | null;
    amountPiastres: number;
  },
  now: Date,
): Promise<string> {
  const purchaseId = deterministicPurchaseId('purchase', payment.studentId, `paymob:${payment.merchantOrderId}`);
  const existing = await prisma.purchase.findUnique({ where: { id: purchaseId } });
  if (existing) {
    const existingSub = await prisma.subscription.findUnique({ where: { purchaseId: existing.id } });
    if (!existingSub) {
      await prisma.subscription.create({
        data: {
          studentId: payment.studentId,
          courseId: existing.courseId,
          purchaseId: existing.id,
          startsAt: existing.createdAt,
          expiresAt:
            existing.accessMode === 'DURATION'
              ? new Date(existing.createdAt.getTime() + (existing.durationDays ?? 0) * DAY_MS)
              : existing.accessEndsAt,
        },
      });
    }
    return existing.id;
  }

  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: payment.targetId },
    include: {
      course: {
        select: {
          id: true,
          subjectId: true,
          teacherId: true,
          subject: { select: { nameAr: true, nameEn: true } },
          teacher: { select: { nameAr: true, nameEn: true } },
        },
      },
    },
  });
  if (!plan) {
    throw new ApiError(404, 'NOT_FOUND', 'Target plan no longer exists.');
  }

  let appliedCoupon: { id: string; discountPiastres: number } | null = null;
  if (payment.couponCode) {
    const coupon = await prisma.coupon.findUnique({ where: { code: payment.couponCode } });
    if (coupon) {
      const discountPiastres = computeCouponDiscount(
        plan.currentPricePiastres,
        coupon.discountType,
        coupon.discountValue,
      );
      appliedCoupon = { id: coupon.id, discountPiastres };
    }
  }

  await prisma.purchase.create({
    data: {
      id: purchaseId,
      studentId: payment.studentId,
      planId: plan.id,
      courseId: plan.course.id,
      subjectId: plan.course.subjectId,
      subjectNameAr: plan.course.subject?.nameAr ?? null,
      subjectNameEn: plan.course.subject?.nameEn ?? null,
      teacherId: plan.course.teacherId,
      teacherNameAr: plan.course.teacher?.nameAr ?? null,
      teacherNameEn: plan.course.teacher?.nameEn ?? null,
      pricePiastres: payment.amountPiastres,
      durationDays: plan.durationDays,
      accessMode: plan.accessMode,
      accessEndsAt: plan.accessEndsAt,
      idempotencyKey: `paymob:${payment.merchantOrderId}`,
      createdAt: now,
    },
  });

  await prisma.subscription.create({
    data: {
      studentId: payment.studentId,
      courseId: plan.course.id,
      purchaseId,
      startsAt: now,
      expiresAt:
        plan.accessMode === 'DURATION'
          ? new Date(now.getTime() + (plan.durationDays ?? 0) * DAY_MS)
          : plan.accessEndsAt,
    },
  });

  // Increment Coupon.redeemedCount only after purchase exists and no redemption row exists (SEC-04).
  if (appliedCoupon) {
    const existingRedemption = await prisma.couponRedemption.findFirst({
      where: { purchaseId },
      select: { id: true },
    });
    if (!existingRedemption) {
      await prisma.$executeRaw(
        Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${appliedCoupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
      );
      await prisma.couponRedemption
        .create({
          data: {
            couponId: appliedCoupon.id,
            studentId: payment.studentId,
            purchaseId,
            discountPiastres: appliedCoupon.discountPiastres,
          },
        })
        .catch(() => undefined);
    }
  }

  return purchaseId;
}

async function fulfillPaidPackage(
  prisma: PrismaClient,
  payment: {
    id: string;
    merchantOrderId: string;
    studentId: string;
    targetId: string;
    couponCode: string | null;
    amountPiastres: number;
  },
  now: Date,
): Promise<string> {
  const purchaseId = deterministicPurchaseId(
    'package-purchase',
    payment.studentId,
    `paymob:${payment.merchantOrderId}`,
  );
  const existing = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    include: { items: true },
  });

  let boundItems: Array<{ position: number; courseId: string }> = [];
  let purchaseRow = existing;
  if (!purchaseRow) {
    const pkg = await loadPackageWithMembers(prisma, payment.targetId);
    if (!pkg) throw new ApiError(404, 'NOT_FOUND', 'Target package no longer exists.');

    purchaseRow = await prisma.packagePurchase.create({
      data: {
        id: purchaseId,
        studentId: payment.studentId,
        packageId: pkg.id,
        version: pkg.version,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: payment.amountPiastres,
        endsAt: pkg.endsAt,
        idempotencyKey: `paymob:${payment.merchantOrderId}`,
        completedAt: null,
        createdAt: now,
      },
      include: { items: true },
    });
  }

  // Crash-safe D1 recovery: always ensure all 3 PackagePurchaseItem rows exist
  // before stamping completedAt, so a crash mid-insert resumes cleanly on retry.
  const existingPositions = new Set(purchaseRow.items.map((it) => it.position));
  let pkgForCoupon: Awaited<ReturnType<typeof loadPackageWithMembers>> | null = null;
  if (existingPositions.size < 3) {
    const pkg = await loadPackageWithMembers(prisma, payment.targetId);
    if (!pkg) throw new ApiError(404, 'NOT_FOUND', 'Target package no longer exists.');
    pkgForCoupon = pkg;
    for (const m of pkg.members) {
      if (existingPositions.has(m.position)) continue;
      const valid = isSlotBindingValid(pkg, m, m.course);
      const effTuple = effectiveSlotTuple(pkg, m);
      await prisma.packagePurchaseItem.create({
        data: {
          purchaseId,
          position: m.position,
          courseId: valid ? m.courseId : null,
          titleAr: valid && m.course ? m.course.titleAr : null,
          titleEn: valid && m.course ? m.course.titleEn : null,
          grade: effTuple?.grade ?? pkg.grade,
          subjectId: effTuple?.subjectId ?? pkg.subjectId,
          subjectNameAr: m.course?.subject?.nameAr ?? pkg.subject?.nameAr ?? null,
          subjectNameEn: m.course?.subject?.nameEn ?? pkg.subject?.nameEn ?? null,
          teacherId: effTuple?.teacherId ?? pkg.teacherId,
          teacherNameAr: m.course?.teacher?.nameAr ?? pkg.teacher?.nameAr ?? null,
          teacherNameEn: m.course?.teacher?.nameEn ?? pkg.teacher?.nameEn ?? null,
          academicYear: effTuple?.academicYear ?? pkg.academicYear,
          term: effTuple?.term ?? pkg.term,
          teachingMonth: m.teachingMonth,
        },
      });
    }
  }

  if (payment.couponCode) {
    const existingRedemption = await prisma.couponRedemption.findFirst({
      where: { purchaseId },
      select: { id: true },
    });
    if (!existingRedemption) {
      const coupon = await prisma.coupon.findUnique({ where: { code: payment.couponCode } });
      if (coupon) {
        const pkg = pkgForCoupon ?? (await loadPackageWithMembers(prisma, payment.targetId));
        const basePrice = pkg ? pkg.pricePiastres : payment.amountPiastres;
        const discountPiastres = computeCouponDiscount(
          basePrice,
          coupon.discountType,
          coupon.discountValue,
        );
        await prisma.$executeRaw(
          Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${coupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
        );
        await prisma.couponRedemption
          .create({
            data: {
              couponId: coupon.id,
              studentId: payment.studentId,
              purchaseId,
              discountPiastres,
            },
          })
          .catch(() => undefined);
      }
    }
  }

  await prisma.packagePurchase.updateMany({
    where: { id: purchaseId, completedAt: null },
    data: { completedAt: now },
  });

  const completed = await prisma.packagePurchase.findUniqueOrThrow({
    where: { id: purchaseId },
    include: { items: true },
  });
  boundItems = completed.items
    .filter((it) => it.courseId !== null && it.fulfilledAt === null && it.skipReason === null)
    .map((it) => ({ position: it.position, courseId: it.courseId! }));

  for (const bound of boundItems) {
    await fulfillItem(prisma, purchaseId, bound.position, bound.courseId, {
      trigger: 'save',
      startsAt: completed.createdAt,
      now,
    });
  }

  return purchaseId;
}

export async function handlePaymobWebhook(
  prisma: PrismaClient,
  cfg: PaymobConfig,
  queryHmac: unknown,
  body: unknown,
) {
  if (!cfg.hmacSecret) {
    throw new ApiError(503, 'PAYMOB_NOT_CONFIGURED', 'Paymob webhook secret is not configured.');
  }
  const envelope = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const receivedHmac =
    typeof queryHmac === 'string' && queryHmac.trim()
      ? queryHmac.trim()
      : typeof envelope['hmac'] === 'string'
        ? envelope['hmac'].trim()
        : '';

  if (envelope['type'] !== undefined && envelope['type'] !== 'TRANSACTION') {
    return { ok: true, ignored: true, reason: 'NON_TRANSACTION' };
  }

  const txObj = (envelope['obj'] && typeof envelope['obj'] === 'object'
    ? envelope['obj']
    : null) as Record<string, unknown> | null;

  if (!txObj || !verifyPaymobTransactionHmac(txObj, receivedHmac, cfg.hmacSecret)) {
    throw new ApiError(401, 'INVALID_PAYMOB_HMAC', 'Invalid Paymob webhook signature.');
  }

  if (txObj['pending'] === true) {
    return { ok: true, ignored: true, reason: 'PENDING' };
  }

  const merchantOrderId = extractMerchantOrderId(txObj);
  if (!merchantOrderId) {
    return { ok: true, ignored: true, reason: 'MISSING_MERCHANT_ORDER_ID' };
  }

  const paymobTxId = txObj['id'] !== undefined && txObj['id'] !== null ? String(txObj['id']) : null;
  const amountCents = Number(txObj['amount_cents']);
  const currency = typeof txObj['currency'] === 'string' ? txObj['currency'].toUpperCase() : '';
  const success =
    txObj['success'] === true &&
    txObj['error_occured'] !== true &&
    txObj['is_voided'] !== true &&
    txObj['is_refunded'] !== true;

  const initial = await prisma.paymobPayment.findUnique({
    where: { merchantOrderId },
    select: { id: true, studentId: true },
  });
  if (!initial) {
    getLogger().warn({ merchantOrderId }, 'paymob_webhook_unknown_order');
    return { ok: true, ignored: true, reason: 'UNKNOWN_ORDER' };
  }

  // CHAOS-2: lock both the order and student fulfillment to serialize cross-order captures.
  return withEntityLocks([`paymob:${merchantOrderId}`, `student-fulfill:${initial.studentId}`], async () => {
    const payment = await prisma.paymobPayment.findUnique({ where: { merchantOrderId } });
    if (!payment) {
      getLogger().warn({ merchantOrderId }, 'paymob_webhook_unknown_order');
      return { ok: true, ignored: true, reason: 'UNKNOWN_ORDER' };
    }
    if (payment.status === 'REFUNDED' || payment.status === 'VOIDED') {
      return { ok: true, idempotent: true, status: payment.status };
    }
    if (payment.status === 'PAID') {
      const isRefunded = txObj['is_refunded'] === true;
      const isVoided = txObj['is_voided'] === true;
      if (isRefunded || isVoided) {
        if (txObj['success'] !== true || txObj['error_occured'] === true) {
          getLogger().warn(
            {
              merchantOrderId: payment.merchantOrderId,
              paymobTransactionId: paymobTxId,
              isRefunded,
              isVoided,
              success: txObj['success'],
              errorOccured: txObj['error_occured'],
            },
            'paymob_failed_refund_or_void_ignored',
          );
          return {
            ok: true,
            ignored: true,
            status: 'PAID',
            reason: 'REFUND_OR_VOID_NOT_SUCCESSFUL',
          };
        }
        const postPaidEvent = isRefunded ? 'REFUNDED' : 'VOIDED';
        const reason = isRefunded ? 'Paymob refund webhook' : 'Paymob void webhook';
        const now = new Date();
        const refundedAmountPiastres =
          Number.isSafeInteger(amountCents) && amountCents > 0
            ? amountCents
            : payment.amountPiastres;
        getLogger().warn(
          {
            merchantOrderId: payment.merchantOrderId,
            paymobTransactionId: paymobTxId,
            purchaseId: payment.purchaseId,
            postPaidEvent,
            refundedAmountPiastres,
          },
          'paymob_post_paid_refund_or_void',
        );
        // Crash-safe order (BUG-3): revoke entitlements BEFORE flipping status so retries finish on D1 failure.
        const revoked = await revokeRefundedEntitlements(prisma, payment, {
          revokedByUserId: null,
          reason,
          now,
        });
        await prisma.paymobPayment.update({
          where: { id: payment.id },
          data: {
            status: postPaidEvent,
            refundedAt: now,
            refundedAmountPiastres,
            refundTransactionId: paymobTxId,
            refundReason: isRefunded ? 'PAYMOB_WEBHOOK_REFUND' : 'PAYMOB_WEBHOOK_VOID',
            failureReason: null,
          },
        });
        await auditBestEffort(prisma, {
          actorUserId: payment.studentId,
          action: 'PAYMOB_PAYMENT_REFUNDED_OR_VOIDED',
          entityType: 'PaymobPayment',
          entityId: payment.id,
          metadata: {
            merchantOrderId: payment.merchantOrderId,
            paymobTransactionId: paymobTxId,
            purchaseId: payment.purchaseId,
            refundedAmountPiastres,
            isRefunded,
            isVoided,
            ...revoked,
          },
        });
        return {
          ok: true,
          status: postPaidEvent,
          postPaidEvent,
          ...revoked,
        };
      }
      return { ok: true, idempotent: true, status: 'PAID' };
    }

    if (!success) {
      await prisma.paymobPayment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          paymobTransactionId: paymobTxId,
          failureReason: 'GATEWAY_DECLINED',
        },
      });
      return { ok: true, status: 'FAILED' };
    }

    if (amountCents !== payment.amountPiastres || currency !== payment.currency) {
      getLogger().error(
        { merchantOrderId, expected: payment.amountPiastres, received: amountCents, currency },
        'paymob_amount_currency_mismatch',
      );
      await prisma.paymobPayment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          paymobTransactionId: paymobTxId,
          failureReason: 'AMOUNT_OR_CURRENCY_MISMATCH',
        },
      });
      throw new ApiError(400, 'PAYMOB_AMOUNT_MISMATCH', 'Transaction amount or currency mismatch.');
    }

    const now = new Date();
    // CHAOS-2: prevent duplicate subscriptions if two separate orders captured for the same item.
    const ownPurchaseId = deterministicPurchaseId(
      payment.targetType === 'COURSE_PLAN' ? 'purchase' : 'package-purchase',
      payment.studentId,
      `paymob:${payment.merchantOrderId}`,
    );
    let duplicateCapture = false;
    if (payment.targetType === 'COURSE_PLAN') {
      const plan = await prisma.subscriptionPlan.findUnique({
        where: { id: payment.targetId },
        select: { courseId: true },
      });
      if (plan) {
        const otherActiveSub = await prisma.subscription.findFirst({
          where: {
            studentId: payment.studentId,
            courseId: plan.courseId,
            revokedAt: null,
            startsAt: { lte: now },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            NOT: { purchaseId: ownPurchaseId },
          },
          select: { id: true },
        });
        if (otherActiveSub) duplicateCapture = true;
      }
    } else {
      const existingOwnPkg = await prisma.packagePurchase.findUnique({
        where: { id: ownPurchaseId },
        select: { id: true },
      });
      if (!existingOwnPkg) {
        const pkg = await loadPackageWithMembers(prisma, payment.targetId);
        if (pkg) {
          const coverage = await evaluateCoverage(prisma, payment.studentId, pkg, now);
          if (!coverage.purchasable) duplicateCapture = true;
        }
      }
    }

    if (duplicateCapture) {
      getLogger().error(
        {
          merchantOrderId: payment.merchantOrderId,
          paymobTransactionId: paymobTxId,
          studentId: payment.studentId,
          targetType: payment.targetType,
          targetId: payment.targetId,
        },
        'paymob_duplicate_payment_captured',
      );
      await prisma.paymobPayment.update({
        where: { id: payment.id },
        data: {
          status: 'PAID',
          paymobTransactionId: paymobTxId,
          purchaseId: null,
          paidAt: now,
          failureReason: 'DUPLICATE_PAYMENT_NEEDS_REFUND',
        },
      });
      await auditBestEffort(prisma, {
        actorUserId: payment.studentId,
        action: 'PAYMOB_DUPLICATE_PAYMENT_CAPTURED',
        entityType: 'PaymobPayment',
        entityId: payment.id,
        metadata: {
          merchantOrderId: payment.merchantOrderId,
          paymobTransactionId: paymobTxId,
          targetType: payment.targetType,
          targetId: payment.targetId,
          amountPiastres: payment.amountPiastres,
        },
      });
      return { ok: true, status: 'PAID', duplicatePayment: true };
    }

    const purchaseId =
      payment.targetType === 'COURSE_PLAN'
        ? await fulfillPaidCoursePlan(prisma, payment, now)
        : await fulfillPaidPackage(prisma, payment, now);

    await prisma.paymobPayment.update({
      where: { id: payment.id },
      data: {
        status: 'PAID',
        paymobTransactionId: paymobTxId,
        purchaseId,
        paidAt: now,
        failureReason: null,
      },
    });

    await auditBestEffort(prisma, {
      actorUserId: payment.studentId,
      action: 'PAYMOB_PAYMENT_CONFIRMED',
      entityType: 'PaymobPayment',
      entityId: payment.id,
      metadata: {
        merchantOrderId: payment.merchantOrderId,
        targetType: payment.targetType,
        targetId: payment.targetId,
        amountPiastres: payment.amountPiastres,
        purchaseId,
      },
    });

    // Best-effort referral reward parity with wallet purchases.
    await grantReferralRewardIfEligible(
      prisma,
      payment.studentId,
      purchaseId,
      payment.amountPiastres,
      now,
    ).catch((err) => {
      getLogger().warn(
        { err, studentId: payment.studentId, purchaseId },
        'referral_reward_grant_failed',
      );
    });

    return { ok: true, status: 'PAID', purchaseId };
  });
}

export async function getPaymobPaymentStatus(
  prisma: PrismaClient,
  studentId: string,
  merchantOrderId: string,
) {
  const cleanId = merchantOrderId.trim();
  if (!cleanId || cleanId.length > 80) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid order reference.');
  }
  const payment = await prisma.paymobPayment.findUnique({
    where: { merchantOrderId: cleanId },
    select: {
      merchantOrderId: true,
      studentId: true,
      targetType: true,
      targetId: true,
      amountPiastres: true,
      currency: true,
      status: true,
      purchaseId: true,
      failureReason: true,
      paidAt: true,
      createdAt: true,
    },
  });
  if (!payment || payment.studentId !== studentId) {
    throw new ApiError(404, 'NOT_FOUND', 'Payment order not found.');
  }
  return {
    merchantOrderId: payment.merchantOrderId,
    targetType: payment.targetType,
    targetId: payment.targetId,
    amountPiastres: payment.amountPiastres,
    currency: payment.currency,
    status: payment.status,
    purchaseId: payment.purchaseId,
    failureReason: payment.failureReason,
    paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
    createdAt: payment.createdAt.toISOString(),
  };
}

const ADMIN_REFUND_FIELDS = new Set(['adminPassword', 'reason', 'mode']);
const ADMIN_PAYMENT_STATUSES = new Set(['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'VOIDED']);

/**
 * Idempotently revokes active subscriptions and marks any unfulfilled presale
 * PackagePurchaseItem slots as REFUNDED so future published courses never auto-unlock.
 */
export async function revokeRefundedEntitlements(
  prisma: PrismaClient,
  payment: { targetType: string; purchaseId: string | null },
  options: { revokedByUserId: string | null; reason: string; now: Date },
): Promise<{ revokedSubscriptionsCount: number; cancelledUpcomingSlotsCount: number }> {
  if (!payment.purchaseId) {
    return { revokedSubscriptionsCount: 0, cancelledUpcomingSlotsCount: 0 };
  }
  const safeReason = options.reason.trim().slice(0, 240) || 'Refunded';
  if (payment.targetType === 'COURSE_PLAN') {
    const subs = await prisma.subscription.updateMany({
      where: { purchaseId: payment.purchaseId, revokedAt: null },
      data: {
        revokedAt: options.now,
        revokedByUserId: options.revokedByUserId,
        revokedReason: safeReason,
      },
    });
    return { revokedSubscriptionsCount: subs.count, cancelledUpcomingSlotsCount: 0 };
  }
  const subs = await prisma.subscription.updateMany({
    where: { packagePurchaseId: payment.purchaseId, revokedAt: null },
    data: {
      revokedAt: options.now,
      revokedByUserId: options.revokedByUserId,
      revokedReason: safeReason,
    },
  });
  const upcomingCount = await prisma.packagePurchaseItem.count({
    where: {
      purchaseId: payment.purchaseId,
      fulfilledAt: null,
      skipReason: null,
    },
  });
  // BUG-1: mark ALL items (fulfilled + upcoming) REFUNDED so evaluateCoverage no longer blocks re-purchase.
  await prisma.packagePurchaseItem.updateMany({
    where: {
      purchaseId: payment.purchaseId,
      skipReason: null,
    },
    data: { skipReason: 'REFUNDED' },
  });
  return {
    revokedSubscriptionsCount: subs.count,
    cancelledUpcomingSlotsCount: upcomingCount,
  };
}

export async function listStudentPaymobPayments(
  prisma: PrismaClient,
  studentId: string,
  limit = 20,
) {
  const take = Math.min(50, Math.max(1, Math.trunc(limit)));
  const rows = await prisma.paymobPayment.findMany({
    where: { studentId },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      merchantOrderId: true,
      targetType: true,
      targetId: true,
      amountPiastres: true,
      currency: true,
      status: true,
      purchaseId: true,
      failureReason: true,
      paidAt: true,
      refundedAt: true,
      refundReason: true,
      createdAt: true,
    },
  });
  return rows.map((p) => ({
    merchantOrderId: p.merchantOrderId,
    targetType: p.targetType,
    targetId: p.targetId,
    amountPiastres: p.amountPiastres,
    currency: p.currency,
    status: p.status,
    purchaseId: p.purchaseId,
    failureReason: p.failureReason,
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    refundedAt: p.refundedAt ? p.refundedAt.toISOString() : null,
    refundReason: p.refundReason,
    createdAt: p.createdAt.toISOString(),
  }));
}

export async function listAdminPaymobPayments(
  prisma: PrismaClient,
  query: { status?: string; search?: string; page?: number; pageSize?: number },
) {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Math.trunc(query.pageSize ?? 20)));
  const rawStatus = typeof query.status === 'string' ? query.status.trim().toUpperCase() : '';
  const rawSearch = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  const where: Prisma.PaymobPaymentWhereInput = {
    ...(rawStatus && ADMIN_PAYMENT_STATUSES.has(rawStatus) ? { status: rawStatus } : {}),
    ...(rawSearch
      ? {
          OR: [
            { merchantOrderId: { contains: rawSearch } },
            { paymobTransactionId: { contains: rawSearch } },
            { refundTransactionId: { contains: rawSearch } },
            { student: { email: { contains: rawSearch } } },
            { student: { phone: { contains: rawSearch } } },
            { student: { displayName: { contains: rawSearch } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.paymobPayment.count({ where }),
    prisma.paymobPayment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        student: {
          select: { id: true, displayName: true, email: true, phone: true },
        },
      },
    }),
  ]);

  return {
    payments: rows.map((p) => ({
      id: p.id,
      merchantOrderId: p.merchantOrderId,
      targetType: p.targetType,
      targetId: p.targetId,
      couponCode: p.couponCode,
      amountPiastres: p.amountPiastres,
      currency: p.currency,
      status: p.status,
      paymobTransactionId: p.paymobTransactionId,
      purchaseId: p.purchaseId,
      failureReason: p.failureReason,
      paidAt: p.paidAt ? p.paidAt.toISOString() : null,
      refundedAt: p.refundedAt ? p.refundedAt.toISOString() : null,
      refundedAmountPiastres: p.refundedAmountPiastres,
      refundTransactionId: p.refundTransactionId,
      refundReason: p.refundReason,
      refundedByUserId: p.refundedByUserId,
      createdAt: p.createdAt.toISOString(),
      student: p.student,
    })),
    pagination: { page, pageSize, total },
  };
}

export async function adminRefundPaymobPayment(
  prisma: PrismaClient,
  cfg: PaymobConfig,
  input: {
    paymentId: string;
    adminUserId: string;
    body: unknown;
    passwordPepper?: string;
  },
  fetchFn?: PaymobFetch,
) {
  rejectUnknownFields(input.body, ADMIN_REFUND_FIELDS);
  const body = (input.body ?? {}) as Record<string, unknown>;
  const adminPassword = body['adminPassword'];
  const rawReason = body['reason'];
  const rawMode = body['mode'];

  if (typeof adminPassword !== 'string' || adminPassword.length === 0 || adminPassword.length > 256) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Admin password is required.');
  }
  const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
  if (!reason || reason.length > 240) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'A refund reason (1-240 chars) is required.', {
      field: 'reason',
    });
  }
  const mode: 'REFUND' | 'VOID' = rawMode === 'VOID' ? 'VOID' : rawMode === undefined || rawMode === 'REFUND' ? 'REFUND' : (() => {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Mode must be REFUND or VOID.', { field: 'mode' });
  })();

  const admin = await prisma.user.findUnique({
    where: { id: input.adminUserId },
    select: { id: true, role: true, disabledAt: true, passwordHash: true },
  });
  if (!admin || admin.role !== 'ADMIN' || admin.disabledAt !== null) {
    throw new ApiError(403, 'FORBIDDEN', 'Admin access is required.');
  }
  const passwordOk = await verifyPassword(admin.passwordHash, adminPassword, input.passwordPepper);
  if (!passwordOk) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Admin password is incorrect.');
  }

  const cleanPaymentId = input.paymentId.trim();
  if (!cleanPaymentId || cleanPaymentId.length > 80) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid payment ID.');
  }
  const initial = await prisma.paymobPayment.findUnique({ where: { id: cleanPaymentId } });
  if (!initial) {
    throw new ApiError(404, 'NOT_FOUND', 'Paymob payment not found.');
  }

  return withEntityLocks([`paymob:${initial.merchantOrderId}`], async () => {
    const payment = await prisma.paymobPayment.findUnique({ where: { id: cleanPaymentId } });
    if (!payment) {
      throw new ApiError(404, 'NOT_FOUND', 'Paymob payment not found.');
    }
    if (payment.status === 'REFUNDED' || payment.status === 'VOIDED') {
      return {
        alreadyRefunded: true,
        paymentId: payment.id,
        merchantOrderId: payment.merchantOrderId,
        status: payment.status,
        refundedAmountPiastres: payment.refundedAmountPiastres,
        refundTransactionId: payment.refundTransactionId,
        refundedAt: payment.refundedAt ? payment.refundedAt.toISOString() : null,
        revokedSubscriptionsCount: 0,
        cancelledUpcomingSlotsCount: 0,
      };
    }
    if (payment.status !== 'PAID') {
      throw new ApiError(409, 'PAYMENT_NOT_REFUNDABLE', 'Only PAID Paymob payments can be refunded or voided.');
    }
    if (!payment.paymobTransactionId) {
      throw new ApiError(409, 'MISSING_PAYMOB_TRANSACTION_ID', 'This payment has no recorded Paymob transaction ID.');
    }
    if (!cfg.secretKey) {
      throw new ApiError(503, 'PAYMOB_NOT_CONFIGURED', 'Paymob secret key is not configured.');
    }

    const gatewayResult =
      mode === 'VOID'
        ? await voidPaymobTransaction(cfg, { transactionId: payment.paymobTransactionId }, fetchFn)
        : await refundPaymobTransaction(
            cfg,
            { transactionId: payment.paymobTransactionId, amountPiastres: payment.amountPiastres },
            fetchFn,
          );

    const now = new Date();
    const nextStatus = mode === 'VOID' ? 'VOIDED' : 'REFUNDED';
    // Crash-safe order (BUG-3): revoke entitlements BEFORE flipping status so retries finish on D1 failure.
    const revoked = await revokeRefundedEntitlements(prisma, payment, {
      revokedByUserId: input.adminUserId,
      reason,
      now,
    });
    await prisma.paymobPayment.update({
      where: { id: payment.id },
      data: {
        status: nextStatus,
        refundedAt: now,
        refundedAmountPiastres: payment.amountPiastres,
        refundTransactionId: gatewayResult.transactionId,
        refundReason: reason,
        refundedByUserId: input.adminUserId,
        failureReason: null,
      },
    });

    await auditBestEffort(prisma, {
      actorUserId: input.adminUserId,
      action: 'ADMIN_PAYMOB_REFUND_ISSUED',
      entityType: 'PaymobPayment',
      entityId: payment.id,
      metadata: {
        merchantOrderId: payment.merchantOrderId,
        paymobTransactionId: payment.paymobTransactionId,
        refundTransactionId: gatewayResult.transactionId,
        purchaseId: payment.purchaseId,
        amountPiastres: payment.amountPiastres,
        mode,
        reason,
        ...revoked,
      },
    });

    return {
      alreadyRefunded: false,
      paymentId: payment.id,
      merchantOrderId: payment.merchantOrderId,
      status: nextStatus,
      refundedAmountPiastres: payment.amountPiastres,
      refundTransactionId: gatewayResult.transactionId,
      refundedAt: now.toISOString(),
      ...revoked,
    };
  });
}
