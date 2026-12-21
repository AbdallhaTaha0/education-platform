import { Prisma, type PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { getLogger } from '../../../logger.js';
import { ApiError } from '../../identity/errors.js';
import { assertUuid, rejectUnknownFields } from '../../catalog/validation.js';
import { auditBestEffort } from '../../catalog/audit.js';
import { grantReferralRewardIfEligible } from '../../platform-ops/referrals.js';
import { memberInclude, loadPackageWithMembers } from '../../catalog/packages.js';
import { effectiveSlotTuple, hasCompleteScope, isSlotBindingValid } from '../../catalog/packages-eligibility.js';
import { publicSlotView, type PublicSlotView } from '../../catalog/packages-public.js';
import { fulfillItem } from '../../catalog/packages-hooks.js';
import { compensateEntry, lockWallet, postEntry } from '../ledger.js';
import { assertIdempotencyKey } from '../money.js';
import { checkGradeMismatch, loadStudentSchoolYear, type CanonicalGrade } from './grade-match.js';
import { computeCouponDiscount, deterministicPurchaseId } from './service.js';

const purchaseInclude = {
  items: { orderBy: { position: 'asc' as const } },
  subscriptions: true,
};

export interface PackagePurchaseItemView {
  position: number;
  teachingMonth: string | null;
  state: 'FULFILLED' | 'PENDING' | 'EXPIRED';
  courseId: string | null;
  slug: string | null;
  titleAr: string | null;
  titleEn: string | null;
  subjectNameAr: string | null;
  subjectNameEn: string | null;
  teacherNameAr: string | null;
  teacherNameEn: string | null;
  fulfilledAt: Date | null;
}

export interface PackagePurchaseReceipt {
  id: string;
  packageId: string;
  version: number;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  endsAt: Date;
  createdAt: Date;
  completedAt: Date | null;
  items: PackagePurchaseItemView[];
  subscriptions: Array<{
    id: string;
    studentId: string;
    courseId: string;
    packagePurchaseId: string | null;
    startsAt: Date;
    expiresAt: Date | null;
    revokedAt: Date | null;
  }>;
}

function deriveItemState(
  item: { courseId: string | null; fulfilledAt: Date | null },
  endsAt: Date,
  now: Date,
): 'FULFILLED' | 'PENDING' | 'EXPIRED' {
  if (item.courseId !== null && item.fulfilledAt !== null) return 'FULFILLED';
  if (endsAt > now) return 'PENDING';
  return 'EXPIRED';
}

type RawPurchaseRow = {
  id: string;
  packageId: string;
  version: number;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  endsAt: Date;
  createdAt: Date;
  completedAt: Date | null;
  items: Array<{
    position: number;
    courseId: string | null;
    titleAr: string | null;
    titleEn: string | null;
    subjectNameAr: string | null;
    subjectNameEn: string | null;
    teacherNameAr: string | null;
    teacherNameEn: string | null;
    teachingMonth: string | null;
    fulfilledAt: Date | null;
  }>;
  subscriptions: Array<{
    id: string;
    studentId: string;
    courseId: string;
    packagePurchaseId: string | null;
    startsAt: Date;
    expiresAt: Date | null;
    revokedAt: Date | null;
  }>;
};

async function loadCourseSlugMap(
  prisma: PrismaClient,
  rows: readonly RawPurchaseRow[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (typeof prisma.course?.findMany !== 'function') return map;
  const courseIds = [
    ...new Set(
      rows.flatMap((r) => r.items.map((it) => it.courseId).filter((id): id is string => Boolean(id))),
    ),
  ];
  for (const idChunk of chunkForIn(courseIds, 2)) {
    const found = await prisma.course.findMany({
      where: { id: { in: idChunk } },
      select: { id: true, slug: true },
    });
    for (const c of found) map.set(c.id, c.slug);
  }
  return map;
}

/** Explicit student-safe receipt projection (SEC-MIN-02 / CR-09(b): omits internal skipReason & tuple IDs; includes course slug). */
function formatPurchaseRow(
  row: RawPurchaseRow,
  slugByCourseId: ReadonlyMap<string, string>,
  now: Date = new Date(),
): PackagePurchaseReceipt {
  return {
    id: row.id,
    packageId: row.packageId,
    version: row.version,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    pricePiastres: row.pricePiastres,
    endsAt: row.endsAt,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((it) => ({
        position: it.position,
        teachingMonth: it.teachingMonth,
        state: deriveItemState(it, row.endsAt, now),
        courseId: it.courseId,
        slug: it.courseId ? (slugByCourseId.get(it.courseId) ?? null) : null,
        titleAr: it.titleAr,
        titleEn: it.titleEn,
        subjectNameAr: it.subjectNameAr,
        subjectNameEn: it.subjectNameEn,
        teacherNameAr: it.teacherNameAr,
        teacherNameEn: it.teacherNameEn,
        fulfilledAt: it.fulfilledAt,
      })),
    subscriptions: row.subscriptions,
  };
}

export async function requireStudent(prisma: PrismaClient, studentId: string) {
  const user = await prisma.user.findUnique({
    where: { id: studentId },
    select: { role: true, disabledAt: true },
  });
  if (user?.role !== 'STUDENT') throw new ApiError(403, 'FORBIDDEN', 'Student access required.');
  if (user.disabledAt != null) {
    throw new ApiError(403, 'ACCOUNT_DISABLED', 'Account is disabled.');
  }
}

interface CoverageResult {
  ownedCourseIds: string[];
  coveredSlotPositions: number[];
  purchasable: boolean;
}

export async function evaluateCoverage(
  prisma: PrismaClient,
  studentId: string,
  pkg: Awaited<ReturnType<typeof loadPackageWithMembers>>,
  now: Date,
): Promise<CoverageResult> {
  const ordered = [...pkg.members].sort((a, b) => a.position - b.position);
  const validBoundCourseIds = ordered
    .filter((m) => isSlotBindingValid(pkg, m, m.course))
    .map((m) => m.courseId!)
    .filter(Boolean);

  const [activeSubs, coveringPurchases] = await Promise.all([
    validBoundCourseIds.length > 0
      ? prisma.subscription.findMany({
          where: {
            studentId,
            courseId: { in: validBoundCourseIds },
            revokedAt: null,
            startsAt: { lte: now },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          select: { courseId: true },
        })
      : Promise.resolve([]),
    typeof prisma.packagePurchaseItem?.findMany === 'function'
      ? prisma.packagePurchaseItem.findMany({
          where: {
            skipReason: null,
            purchase: {
              studentId,
              completedAt: { not: null },
              endsAt: { gt: now, gte: pkg.endsAt },
            },
          },
          select: {
            grade: true,
            subjectId: true,
            teacherId: true,
            academicYear: true,
            term: true,
            teachingMonth: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const ownedSet = new Set(activeSubs.map((s) => s.courseId));
  const coveredTupleKeys = new Set(
    coveringPurchases
      .map((it) =>
        it.grade && it.subjectId && it.teacherId && it.academicYear && it.term !== null && it.teachingMonth
          ? `${it.grade}|${it.subjectId}|${it.teacherId}|${it.academicYear}|${it.term}|${it.teachingMonth}`
          : null,
      )
      .filter((k): k is string => k !== null),
  );

  const coveredSlotPositions: number[] = [];
  for (const m of ordered) {
    const valid = isSlotBindingValid(pkg, m, m.course);
    const owned = valid && m.courseId !== null && ownedSet.has(m.courseId);
    // CR-10: honor legacy* tuple on scopeException slots consistently with isSlotBindingValid.
    const tuple = effectiveSlotTuple(pkg, m);
    const tupleKey = tuple
      ? `${tuple.grade}|${tuple.subjectId}|${tuple.teacherId}|${tuple.academicYear}|${tuple.term}|${tuple.teachingMonth}`
      : null;
    const coveredByPurchase = tupleKey !== null && coveredTupleKeys.has(tupleKey);
    if (owned || coveredByPurchase) {
      coveredSlotPositions.push(m.position);
    }
  }

  return {
    ownedCourseIds: [...ownedSet],
    coveredSlotPositions,
    purchasable: ordered.length === 3 ? coveredSlotPositions.length < 3 : true,
  };
}

async function validateCouponForPackage(
  prisma: PrismaClient,
  studentId: string,
  pricePiastres: number,
  couponCode: string,
  now: Date,
): Promise<{ id: string; code: string; discountPiastres: number; effectivePrice: number }> {
  const coupon = await prisma.coupon.findUnique({ where: { code: couponCode } });
  if (
    !coupon ||
    !coupon.active ||
    (coupon.expiresAt !== null && coupon.expiresAt <= now) ||
    coupon.courseId !== null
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
  const alreadyUsed = await prisma.couponRedemption.findUnique({
    where: { couponId_studentId: { couponId: coupon.id, studentId } },
  });
  if (alreadyUsed) {
    throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
  }
  const discountPiastres = computeCouponDiscount(pricePiastres, coupon.discountType, coupon.discountValue);
  return {
    id: coupon.id,
    code: coupon.code,
    discountPiastres,
    effectivePrice: Math.max(0, pricePiastres - discountPiastres),
  };
}

export async function packageReview(
  prisma: PrismaClient,
  studentId: string,
  packageId: string,
  rawCouponCode?: string | null,
) {
  await requireStudent(prisma, studentId);
  assertUuid(packageId);
  const row = await prisma.coursePackage.findUnique({
    where: { id: packageId },
    include: memberInclude,
  });
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
  if (row.status !== 'PUBLISHED') {
    throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Package is not published.');
  }
  const now = new Date();
  if (row.endsAt <= now) {
    throw new ApiError(409, 'OFFER_EXPIRED', 'The package deadline has passed.');
  }

  const coverage = await evaluateCoverage(prisma, studentId, row, now);
  if (!coverage.purchasable) {
    throw new ApiError(
      409,
      'ALREADY_SUBSCRIBED',
      'You already have active access to all courses in this package. No payment was taken.',
    );
  }

  const couponCode =
    typeof rawCouponCode === 'string' && rawCouponCode.trim().length > 0
      ? rawCouponCode.trim().toUpperCase()
      : null;
  let discountPiastres = 0;
  let effectivePricePiastres = row.pricePiastres;
  if (couponCode) {
    const applied = await validateCouponForPackage(prisma, studentId, row.pricePiastres, couponCode, now);
    discountPiastres = applied.discountPiastres;
    effectivePricePiastres = applied.effectivePrice;
  }

  const slots: PublicSlotView[] = [...row.members]
    .sort((a, b) => a.position - b.position)
    .map((m) => publicSlotView(row, m));
  const presale = slots.some((s) => s.state === 'COMING_SOON');

  return {
    packageId,
    version: row.version,
    pricePiastres: row.pricePiastres,
    effectivePricePiastres,
    discountPiastres,
    endsAt: row.endsAt.toISOString(),
    presale,
    slots,
    existingAccess: { courseIds: coverage.ownedCourseIds },
    coveredSlotPositions: coverage.coveredSlotPositions,
    warnings: coverage.ownedCourseIds.length
      ? [{ code: 'EXISTING_ACCESS', courseIds: coverage.ownedCourseIds }]
      : [],
  };
}

/**
 * Purchase a 3-month presale package (ADR-0002 v1.1 §2.2–§2.3).
 * Outer lock: `['coupon:{code}?', 'package:{packageId}', 'user:{studentId}', 'wallet:{studentId}']` (<= 4 keys).
 * Releases outer lock AFTER stamping `completedAt`, then calls `fulfillItem` sequentially per bound slot
 * under `['sub:{studentId}:{courseId}', 'user:{studentId}']`.
 */
export async function purchasePackage(
  prisma: PrismaClient,
  studentId: string,
  raw: unknown,
): Promise<PackagePurchaseReceipt> {
  await requireStudent(prisma, studentId);
  rejectUnknownFields(raw, new Set(['packageId', 'expectedVersion', 'idempotencyKey', 'couponCode', 'confirmGradeMismatch']));
  const body = raw as Record<string, unknown>;
  const packageId = assertUuid(body.packageId, 'packageId');
  const key = assertIdempotencyKey(body.idempotencyKey);
  if (body.confirmGradeMismatch !== undefined && typeof body.confirmGradeMismatch !== 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'confirmGradeMismatch must be a boolean.', {
      field: 'confirmGradeMismatch',
    });
  }
  const confirmGradeMismatch = body.confirmGradeMismatch === true;
  const couponCode =
    typeof body.couponCode === 'string' && body.couponCode.trim().length > 0
      ? body.couponCode.trim().toUpperCase()
      : null;
  if (
    typeof body.expectedVersion !== 'number' ||
    !Number.isInteger(body.expectedVersion) ||
    body.expectedVersion < 1
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'expectedVersion is required.');
  }

  // Pre-lock idempotency fast-path (no DO lock acquisition on replay).
  const replay = await prisma.packagePurchase.findUnique({
    where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
    include: purchaseInclude,
  });
  if (replay) {
    if (replay.packageId !== packageId) {
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
    }
    if (replay.completedAt !== null) {
      const slugs = await loadCourseSlugMap(prisma, [replay]);
      return formatPurchaseRow(replay, slugs);
    }
  }

  // Canonical sorted outer lock set (max 4 keys; zero sub:* keys inside outer lock).
  const lockKeys = [
    `package:${packageId}`,
    `user:${studentId}`,
    `wallet:${studentId}`,
    ...(couponCode ? [`coupon:${couponCode}`] : []),
  ];

  const outerResult = await withEntityLocks(lockKeys, async (signal) => {
    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }
    const now = new Date();

    // Re-check account state under user:{studentId} lock.
    const buyer = await prisma.user.findUnique({
      where: { id: studentId },
      select: { role: true, disabledAt: true },
    });
    if (buyer?.role !== 'STUDENT') throw new ApiError(403, 'FORBIDDEN', 'Student access required.');
    if (buyer.disabledAt != null) {
      throw new ApiError(403, 'ACCOUNT_DISABLED', 'Account is disabled.');
    }

    const existing = await prisma.packagePurchase.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      include: purchaseInclude,
    });
    if (existing) {
      if (existing.packageId !== packageId) {
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
      }
      if (existing.completedAt !== null) {
        return { kind: 'REPLAY' as const, purchase: existing, boundItems: [] as Array<{ position: number; courseId: string }>, createdNow: false };
      }
    }

    if (
      await prisma.purchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      })
    ) {
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for a course.');
    }

    const pkg = await loadPackageWithMembers(prisma, packageId);
    const orderedSlots = [...pkg.members].sort((a, b) => a.position - b.position);
    // M1: evaluate package scope grade AND every slot's effective legacy/bound grade.
    // M2: compute confirmedMismatch outside `if (!existing)` so crash-resume still audits it.
    const studentSchoolYear = await loadStudentSchoolYear(prisma, studentId);
    const candidateGrades = [
      pkg.grade,
      ...orderedSlots.map((m) => effectiveSlotTuple(pkg, m)?.grade ?? m.course?.grade ?? null),
    ];
    let confirmedMismatch: {
      studentGrade: CanonicalGrade;
      packageGrade: CanonicalGrade;
      mismatchedGrades?: CanonicalGrade[];
    } | null = null;
    const mismatchedGrades: CanonicalGrade[] = [];
    let mismatchStudentGrade: CanonicalGrade | null = null;
    for (const candidate of candidateGrades) {
      const check = checkGradeMismatch(studentSchoolYear, candidate);
      if (check.mismatch) {
        mismatchStudentGrade = check.studentGrade;
        if (!mismatchedGrades.includes(check.targetGrade)) {
          mismatchedGrades.push(check.targetGrade);
        }
      }
    }
    if (mismatchStudentGrade && mismatchedGrades.length > 0) {
      confirmedMismatch = {
        studentGrade: mismatchStudentGrade,
        packageGrade: mismatchedGrades[0]!,
        ...(mismatchedGrades.length > 1 ? { mismatchedGrades } : {}),
      };
    }

    if (!existing) {
      if (pkg.status !== 'PUBLISHED') {
        throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Package is not published.');
      }
      if (pkg.version !== body.expectedVersion) {
        throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest terms.');
      }
      if (pkg.endsAt <= now) {
        throw new ApiError(409, 'OFFER_EXPIRED', 'The package deadline has passed.');
      }
      if (!hasCompleteScope(pkg) || pkg.members.length !== 3) {
        throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Package configuration is incomplete.');
      }
      const coverage = await evaluateCoverage(prisma, studentId, pkg, now);
      if (!coverage.purchasable) {
        throw new ApiError(
          409,
          'ALREADY_SUBSCRIBED',
          'You already have active access to all courses in this package. No payment was taken.',
        );
      }
      if (confirmedMismatch && !confirmGradeMismatch) {
        throw new ApiError(
          409,
          'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
          'This package belongs to a different grade than your registered grade. Explicit confirmation is required.',
          {
            studentGrade: confirmedMismatch.studentGrade,
            packageGrade: confirmedMismatch.packageGrade,
            ...(confirmedMismatch.mismatchedGrades ? { mismatchedGrades: confirmedMismatch.mismatchedGrades } : {}),
          },
        );
      }
    }

    const snapshotItems = orderedSlots.map((m) => {
      const valid = isSlotBindingValid(pkg, m, m.course);
      // CR-01: snapshot effectiveSlotTuple(pkg, m) so legacy scopeException courses pass fulfillItem's ELIGIBLE check.
      const effTuple = effectiveSlotTuple(pkg, m);
      return {
        position: m.position,
        courseId: valid && m.course ? m.course.id : null,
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
      };
    });

    // If resuming a crash-partial incomplete purchase, keep existing committed price/terms
    // and ensure a discounted/100%-coupon purchase cannot bypass coupon redemption (CR-08 / SEC-MIN-01).
    const purchaseId = existing?.id ?? deterministicPurchaseId('package-purchase', studentId, key);
    let appliedCoupon: { id: string; code: string; discountPiastres: number; effectivePrice: number } | null = null;
    let effectivePrice = existing ? existing.pricePiastres : pkg.pricePiastres;
    const wallet = await lockWallet(prisma, studentId);
    const existingDebit = await prisma.walletLedgerEntry.findUnique({
      where: { refType_refId: { refType: 'PACKAGE_PURCHASE', refId: purchaseId } },
      select: { id: true, amountPiastres: true },
    });
    const existingRedemption =
      typeof prisma.couponRedemption?.findFirst === 'function'
        ? await prisma.couponRedemption.findFirst({
            where: { purchaseId },
            select: { id: true, couponId: true },
          })
        : null;

    if (!existing && couponCode) {
      appliedCoupon = await validateCouponForPackage(prisma, studentId, pkg.pricePiastres, couponCode, now);
      effectivePrice = appliedCoupon.effectivePrice;
    } else if (existing && !existingRedemption && existing.pricePiastres < pkg.pricePiastres) {
      // Crash occurred between Step 2 (create purchase) and Step 4 (insert CouponRedemption).
      // Re-validate coupon if supplied and matches the discounted price; otherwise abort unpaid row or raise conflict.
      if (couponCode) {
        const candidate = await validateCouponForPackage(prisma, studentId, pkg.pricePiastres, couponCode, now);
        if (candidate.effectivePrice === existing.pricePiastres) {
          appliedCoupon = candidate;
        } else if (!existingDebit) {
          await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((err) => {
            getLogger().warn({ err, purchaseId }, 'package_purchase_item_cleanup_failed');
          });
          await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((err) => {
            getLogger().warn({ err, purchaseId }, 'package_purchase_cleanup_failed');
          });
          throw new ApiError(409, 'OFFER_CHANGED', 'Coupon discount changed; please retry checkout.');
        }
      } else if (!existingDebit) {
        await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((err) => {
          getLogger().warn({ err, purchaseId }, 'package_purchase_item_cleanup_failed');
        });
        await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((err) => {
          getLogger().warn({ err, purchaseId }, 'package_purchase_cleanup_failed');
        });
        throw new ApiError(409, 'OFFER_CHANGED', 'Incomplete discounted checkout requires the original coupon code.');
      }
    }

    let alreadyDebited = Boolean(
      effectivePrice > 0 && existingDebit && existingDebit.amountPiastres === -effectivePrice,
    );
    if (existingDebit && !alreadyDebited && !existing) {
      await compensateEntry(prisma, wallet.id, existingDebit.amountPiastres, 'PACKAGE_PURCHASE', purchaseId);
      alreadyDebited = false;
    }
    if (!alreadyDebited && wallet.balancePiastres < effectivePrice) {
      throw new ApiError(402, 'INSUFFICIENT_FUNDS', 'Wallet balance is insufficient.');
    }

    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }

    // Steps 1-2: Ensure PackagePurchase (completedAt = NULL) and all 3 immutable snapshot items exist.
    let purchaseRow = existing;
    if (!purchaseRow) {
      purchaseRow = await prisma.packagePurchase.create({
        data: {
          id: purchaseId,
          studentId,
          packageId: pkg.id,
          version: pkg.version,
          titleAr: pkg.titleAr,
          titleEn: pkg.titleEn,
          pricePiastres: effectivePrice,
          endsAt: pkg.endsAt,
          idempotencyKey: key,
          completedAt: null,
        },
        include: purchaseInclude,
      });
    }

    const existingPositions = new Set(purchaseRow.items.map((it) => it.position));
    try {
      for (const item of snapshotItems) {
        if (existingPositions.has(item.position)) continue;
        await prisma.packagePurchaseItem.create({
          data: {
            purchaseId,
            ...item,
          },
        });
      }
    } catch (err) {
      // Only void if neither debited nor coupon-redeemed.
      if (!alreadyDebited && !existingRedemption) {
        await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((cleanupErr) => {
          getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_item_cleanup_failed');
        });
        await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((cleanupErr) => {
          getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_cleanup_failed');
        });
      }
      throw err;
    }

    // Step 3: Conditional coupon increment + conditional wallet debit.
    // On resume of a debited purchase missing CouponRedemption (CR-08), still burn coupon & insert redemption.
    let couponBurned = false;
    let debitedNow = false;
    if (appliedCoupon && !existingRedemption) {
      const updatedCoupon = await prisma.$executeRaw(
        Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${appliedCoupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
      );
      if (updatedCoupon !== 1) {
        if (!alreadyDebited) {
          await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((cleanupErr) => {
            getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_item_cleanup_failed');
          });
          await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((cleanupErr) => {
            getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_cleanup_failed');
          });
        }
        throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
      }
      couponBurned = true;
    }
    if (!alreadyDebited && !existingRedemption && effectivePrice > 0) {
      try {
        await postEntry(prisma, wallet.id, -effectivePrice, 'DEBIT_PURCHASE', 'PACKAGE_PURCHASE', purchaseId);
        debitedNow = true;
      } catch (err) {
        if (appliedCoupon && couponBurned) {
          await prisma.$executeRaw(
            Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
          ).catch((cleanupErr) => {
            getLogger().warn({ err: cleanupErr, couponId: appliedCoupon!.id }, 'coupon_redeem_rollback_failed');
          });
        }
        await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((cleanupErr) => {
          getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_item_cleanup_failed');
        });
        await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((cleanupErr) => {
          getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_cleanup_failed');
        });
        throw err;
      }
    }

    // Step 4: Record CouponRedemption if applied.
    if (appliedCoupon && !existingRedemption) {
      try {
        await prisma.couponRedemption.create({
          data: {
            couponId: appliedCoupon.id,
            studentId,
            purchaseId,
            discountPiastres: appliedCoupon.discountPiastres,
          },
        });
      } catch (err) {
        if (!debitedNow && !alreadyDebited) {
          if (couponBurned) {
            await prisma.$executeRaw(
              Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
            ).catch((cleanupErr) => {
              getLogger().warn({ err: cleanupErr, couponId: appliedCoupon!.id }, 'coupon_redeem_rollback_failed');
            });
          }
          await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch((cleanupErr) => {
            getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_item_cleanup_failed');
          });
          await prisma.packagePurchase.deleteMany({ where: { id: purchaseId, completedAt: null } }).catch((cleanupErr) => {
            getLogger().warn({ err: cleanupErr, purchaseId }, 'package_purchase_cleanup_failed');
          });
        }
        throw err;
      }
    }

    if (signal.aborted) {
      // Purchase is already durably written with debit/coupon if applicable; let retry/cron complete it safely.
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }

    // Step 5: Conditional completion stamp.
    await prisma.packagePurchase.updateMany({
      where: { id: purchaseId, completedAt: null },
      data: { completedAt: now },
    });

    const completed = await prisma.packagePurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: purchaseInclude,
    });
    const boundItems = completed.items
      .filter((it) => it.courseId !== null && it.fulfilledAt === null && it.skipReason === null)
      .map((it) => ({ position: it.position, courseId: it.courseId! }));

    return {
      kind: 'COMPLETED' as const,
      purchase: completed,
      boundItems,
      createdNow: true,
      couponApplied: Boolean(appliedCoupon || existingRedemption),
      confirmedMismatch,
      now,
    };
  });

  if (outerResult.kind === 'REPLAY') {
    const slugs = await loadCourseSlugMap(prisma, [outerResult.purchase]);
    return formatPurchaseRow(outerResult.purchase, slugs);
  }

  // Step 6 (OUTSIDE outer purchase lock): fulfill each bound slot under its own 2-key lock.
  for (const bound of outerResult.boundItems) {
    await fulfillItem(prisma, outerResult.purchase.id, bound.position, bound.courseId, {
      trigger: 'save',
      startsAt: outerResult.purchase.createdAt,
      now: outerResult.now,
      emitNotification: false,
    });
  }

  const finalRow = await prisma.packagePurchase.findUniqueOrThrow({
    where: { id: outerResult.purchase.id },
    include: purchaseInclude,
  });

  // Strict allowlisted audit metadata (zero PII, zero coupon code).
  const boundCount = finalRow.items.filter((it) => it.courseId !== null).length;
  const pendingCount = finalRow.items.length - boundCount;
  await auditBestEffort(prisma, {
    actorUserId: studentId,
    action: 'PACKAGE_PURCHASED',
    entityType: 'PackagePurchase',
    entityId: finalRow.id,
    metadata: {
      packageId: finalRow.packageId,
      version: finalRow.version,
      pricePiastres: finalRow.pricePiastres,
      boundCount,
      pendingCount,
      couponApplied: outerResult.couponApplied,
      ...(outerResult.confirmedMismatch
        ? {
            gradeMismatchConfirmed: true,
            studentGrade: outerResult.confirmedMismatch.studentGrade,
            packageGrade: outerResult.confirmedMismatch.packageGrade,
            ...(outerResult.confirmedMismatch.mismatchedGrades
              ? { mismatchedGrades: outerResult.confirmedMismatch.mismatchedGrades }
              : {}),
          }
        : {}),
    },
  });

  await grantReferralRewardIfEligible(
    prisma,
    studentId,
    finalRow.id,
    finalRow.pricePiastres,
    outerResult.now,
  ).catch((err) =>
    getLogger().error(
      { err, studentId, purchaseId: finalRow.id },
      'referral_reward_grant_failed',
    ),
  );

  const slugs = await loadCourseSlugMap(prisma, [finalRow]);
  return formatPurchaseRow(finalRow, slugs, outerResult.now);
}

/** Strict ownership-scoped completed purchase history (APK-11). */
export async function listPackagePurchases(
  prisma: PrismaClient,
  studentId: string,
  limit = 100,
  skip = 0,
): Promise<PackagePurchaseReceipt[]> {
  await requireStudent(prisma, studentId);
  const rows = await prisma.packagePurchase.findMany({
    where: { studentId, completedAt: { not: null } },
    include: purchaseInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    skip,
  });
  const now = new Date();
  const slugs = await loadCourseSlugMap(prisma, rows);
  return rows.map((r) => formatPurchaseRow(r, slugs, now));
}
