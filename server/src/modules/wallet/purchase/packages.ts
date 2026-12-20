import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ApiError } from '../../identity/errors.js';
import { assertUuid, rejectUnknownFields } from '../../catalog/validation.js';
import { lockedMembers, lockPackage } from '../../catalog/packages.js';
import { audit } from '../../catalog/audit.js';
import { compensateEntry, lockWallet, postEntry } from '../ledger.js';
import { assertIdempotencyKey } from '../money.js';
import { computeCouponDiscount, deterministicPurchaseId } from './service.js';

const purchaseInclude = { items: { orderBy: { position: 'asc' as const } }, subscriptions: true };
export async function requireStudent(prisma: PrismaClient, studentId: string) {
  const user = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true } });
  if (user?.role !== 'STUDENT') throw new ApiError(403, 'FORBIDDEN', 'Student access required.');
}

export async function packageReview(prisma: PrismaClient, studentId: string, packageId: string) {
  await requireStudent(prisma, studentId);
  assertUuid(packageId);
  const row = await prisma.coursePackage.findUnique({
    where: { id: packageId },
    include: { members: true },
  });
  if (!row || row.status !== 'PUBLISHED')
    throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
  const now = new Date();
  const existing = await prisma.subscription.findMany({
    where: {
      studentId,
      courseId: { in: row.members.map((m) => m.courseId) },
      revokedAt: null,
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { courseId: true, expiresAt: true },
  });
  return {
    packageId,
    version: row.version,
    pricePiastres: row.pricePiastres,
    endsAt: row.endsAt.toISOString(),
    warnings: existing.length
      ? [{ code: 'EXISTING_ACCESS', courseIds: [...new Set(existing.map((s) => s.courseId))] }]
      : [],
  };
}

export async function purchasePackage(prisma: PrismaClient, studentId: string, raw: unknown) {
  await requireStudent(prisma, studentId);
  rejectUnknownFields(raw, new Set(['packageId', 'expectedVersion', 'idempotencyKey', 'couponCode']));
  const body = raw as Record<string, unknown>;
  const packageId = assertUuid(body.packageId, 'packageId');
  const key = assertIdempotencyKey(body.idempotencyKey);
  const couponCode =
    typeof body.couponCode === 'string' && body.couponCode.trim().length > 0
      ? body.couponCode.trim().toUpperCase()
      : null;
  if (
    typeof body.expectedVersion !== 'number' ||
    !Number.isInteger(body.expectedVersion) ||
    body.expectedVersion < 1
  )
    throw new ApiError(400, 'VALIDATION_ERROR', 'expectedVersion is required.');
  const replay = await prisma.packagePurchase.findUnique({
    where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
    include: purchaseInclude,
  });
  if (replay) {
    if (replay.packageId !== packageId)
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
    // Only fast-return when all 3 items and 3 subscriptions are present; otherwise
    // fall through into the lock to repair a crash-partial nested create.
    if (replay.items.length >= 3 && replay.subscriptions.length >= 3) {
      return replay;
    }
  }
  const initialMemberCourseIds = (
    await prisma.packageMember.findMany({
      where: { packageId },
      select: { courseId: true },
    })
  ).map((m) => m.courseId);
  const buildLockKeys = (courseIds: string[]) => [
    `package:${packageId}`,
    `wallet:${studentId}`,
    ...courseIds.map((cid) => `course:${cid}`),
    ...(couponCode ? [`coupon:${couponCode}`] : []),
  ];
  const executePurchase = async (
    lockedCourseIds: string[],
    allowRelock: boolean,
  ): Promise<NonNullable<typeof replay> | { __relock: string[] }> =>
    withEntityLocks(buildLockKeys(lockedCourseIds), (signal) =>
      prisma.$transaction(async (tx) => {
      if (signal.aborted) {
        throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
      }
      const pkg = await lockPackage(tx, packageId);
      const repairIfIncomplete = async (
        existing: NonNullable<typeof replay>,
      ): Promise<NonNullable<typeof replay>> => {
        // Prefer snapshotted existing.items over live pkg.members once all slots are
        // snapshotted; if crashed mid-item-creation, fill remaining slots from pkg.members.
        const snapshottedCourseIds = existing.items.map((it) => it.courseId);
        const targetCourseIds =
          snapshottedCourseIds.length >= pkg.members.length
            ? snapshottedCourseIds
            : [
                ...snapshottedCourseIds,
                ...pkg.members
                  .map((m) => m.courseId)
                  .filter((cid) => !snapshottedCourseIds.includes(cid)),
              ];
        const existingItemCourses = new Set(existing.items.map((it) => it.courseId));
        const existingSubCourses = new Set(existing.subscriptions.map((s) => s.courseId));
        const missingItems = targetCourseIds.filter((cid) => !existingItemCourses.has(cid));
        const missingSubs = targetCourseIds.filter((cid) => !existingSubCourses.has(cid));
        if (missingItems.length === 0 && missingSubs.length === 0) return existing;

        const rawCourses = await tx.course.findMany({
          where: { id: { in: targetCourseIds } },
          include: {
            subject: { select: { nameAr: true, nameEn: true } },
            teacher: { select: { nameAr: true, nameEn: true } },
          },
        });
        const byCourseId = new Map(rawCourses.map((c) => [c.id, c]));
        const memberCourses = targetCourseIds
          .map((cid) => byCourseId.get(cid))
          .filter((c): c is NonNullable<typeof c> => Boolean(c));
        if (missingItems.length > 0) {
          for (let i = 0; i < memberCourses.length; i += 1) {
            const c = memberCourses[i]!;
            if (existingItemCourses.has(c.id)) continue;
            await tx.packagePurchaseItem
              .create({
                data: {
                  purchaseId: existing.id,
                  courseId: c.id,
                  titleAr: c.titleAr,
                  titleEn: c.titleEn,
                  position: i + 1,
                  subjectId: c.subjectId,
                  subjectNameAr: c.subject?.nameAr ?? null,
                  subjectNameEn: c.subject?.nameEn ?? null,
                  teacherId: c.teacherId,
                  teacherNameAr: c.teacher?.nameAr ?? null,
                  teacherNameEn: c.teacher?.nameEn ?? null,
                },
              })
              .catch(() => undefined);
          }
        }
        if (missingSubs.length > 0) {
          for (const c of memberCourses) {
            if (existingSubCourses.has(c.id)) continue;
            await tx.subscription
              .create({
                data: {
                  studentId,
                  courseId: c.id,
                  packagePurchaseId: existing.id,
                  startsAt: existing.createdAt,
                  expiresAt: existing.endsAt,
                },
              })
              .catch(() => undefined);
          }
        }
        return tx.packagePurchase.findUniqueOrThrow({
          where: { id: existing.id },
          include: purchaseInclude,
        });
      };
      const afterLock = await tx.packagePurchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
        include: purchaseInclude,
      });
      if (afterLock) {
        if (afterLock.packageId !== packageId)
          throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
        return repairIfIncomplete(afterLock);
      }
      const actualCourseIds = pkg.members.map((m) => m.courseId);
      const lockedSet = new Set(lockedCourseIds);
      if (actualCourseIds.some((cid) => !lockedSet.has(cid))) {
        if (allowRelock) {
          return { __relock: actualCourseIds } as const;
        }
        throw new ApiError(409, 'OFFER_CHANGED', 'Package members changed; please retry.');
      }
      const courses = await lockedMembers(tx, actualCourseIds, false);
    const wallet = await lockWallet(tx, studentId);
    const settled = await tx.packagePurchase.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      include: purchaseInclude,
    });
    if (settled) {
      if (settled.packageId !== packageId)
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
      return repairIfIncomplete(settled);
    }
    if (
      await tx.purchase.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      })
    )
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for a course.');
    const now = new Date();
    if (pkg.status !== 'PUBLISHED')
      throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Package is not published.');
    if (pkg.version !== body.expectedVersion)
      throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest terms.');
    if (pkg.endsAt <= now)
      throw new ApiError(409, 'OFFER_EXPIRED', 'The package deadline has passed.');
    const activeSubs = await tx.subscription.findMany({
      where: {
        studentId,
        courseId: { in: actualCourseIds },
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { courseId: true },
    });
    const ownedCourses = new Set(activeSubs.map((s) => s.courseId));
    if (actualCourseIds.every((cid) => ownedCourses.has(cid))) {
      throw new ApiError(
        409,
        'ALREADY_SUBSCRIBED',
        'You already have active access to all courses in this package. No payment was taken.',
      );
    }
    let appliedCoupon: { id: string; code: string; discountPiastres: number } | null = null;
    let effectivePrice = pkg.pricePiastres;
    if (couponCode) {
      const coupon = await tx.coupon.findUnique({ where: { code: couponCode } });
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
      const alreadyUsed = await tx.couponRedemption.findUnique({
        where: { couponId_studentId: { couponId: coupon.id, studentId } },
      });
      if (alreadyUsed) {
        throw new ApiError(409, 'COUPON_ALREADY_USED', 'You have already used this coupon.');
      }
      const discountPiastres = computeCouponDiscount(
        pkg.pricePiastres,
        coupon.discountType,
        coupon.discountValue,
      );
      effectivePrice = Math.max(0, pkg.pricePiastres - discountPiastres);
      appliedCoupon = { id: coupon.id, code: coupon.code, discountPiastres };
    }
    if (wallet.balancePiastres < effectivePrice)
      throw new ApiError(402, 'INSUFFICIENT_FUNDS', 'Wallet balance is insufficient.');
    const purchaseId = deterministicPurchaseId('package-purchase', studentId, key);
    const existingDebit = await tx.walletLedgerEntry.findUnique({
      where: { refType_refId: { refType: 'PACKAGE_PURCHASE', refId: purchaseId } },
      select: { id: true, amountPiastres: true },
    });
    let alreadyDebited = Boolean(
      effectivePrice > 0 && existingDebit && existingDebit.amountPiastres === -effectivePrice,
    );
    if (existingDebit && !alreadyDebited) {
      await compensateEntry(tx, wallet.id, existingDebit.amountPiastres, 'PACKAGE_PURCHASE', purchaseId);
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
            'PACKAGE_PURCHASE',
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
        await compensateEntry(tx, wallet.id, -effectivePrice, 'PACKAGE_PURCHASE', purchaseId).catch(() => undefined);
      }
      if (appliedCoupon && couponBurned) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
        ).catch(() => undefined);
      }
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Purchase lock expired; please retry.');
    }
    let purchase;
    let redemptionCreated = false;
    try {
      purchase = await tx.packagePurchase.create({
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
          items: {
            create: courses.map((c, i) => ({
              courseId: c.id,
              titleAr: c.titleAr,
              titleEn: c.titleEn,
              position: i + 1,
              subjectId: c.subjectId,
              subjectNameAr: c.subject?.nameAr ?? null,
              subjectNameEn: c.subject?.nameEn ?? null,
              teacherId: c.teacherId,
              teacherNameAr: c.teacher?.nameAr ?? null,
              teacherNameEn: c.teacher?.nameEn ?? null,
            })),
          },
          subscriptions: {
            create: courses.map((c) => ({
              studentId,
              courseId: c.id,
              startsAt: now,
              expiresAt: pkg.endsAt,
            })),
          },
        },
        include: purchaseInclude,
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
    } catch (err) {
      // Compensate partial nested create + debit + coupon ONLY if packagePurchase is confirmed absent.
      await tx.subscription.deleteMany({ where: { packagePurchaseId: purchaseId } }).catch(() => undefined);
      await tx.packagePurchaseItem.deleteMany({ where: { purchaseId } }).catch(() => undefined);
      await tx.packagePurchase.deleteMany({ where: { id: purchaseId } }).catch(() => undefined);
      const surviving = await tx.packagePurchase
        .findUnique({ where: { id: purchaseId }, select: { id: true } })
        .catch(() => ({ id: purchaseId }));
      if (!surviving) {
        if (appliedCoupon && redemptionCreated) {
          await tx.couponRedemption
            .deleteMany({ where: { couponId: appliedCoupon.id, studentId } })
            .catch(() => undefined);
        }
        if (debitedNow && effectivePrice > 0) {
          await compensateEntry(tx, wallet.id, -effectivePrice, 'PACKAGE_PURCHASE', purchaseId).catch(() => undefined);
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
      action: 'PACKAGE_PURCHASED',
      entityType: 'PackagePurchase',
      entityId: purchase.id,
      metadata: {
        packageId: pkg.id,
        version: pkg.version,
        pricePiastres: effectivePrice,
        originalPricePiastres: pkg.pricePiastres,
        ...(appliedCoupon
          ? { couponCode: appliedCoupon.code, discountPiastres: appliedCoupon.discountPiastres }
          : {}),
        courseIds: courses.map((c) => c.id),
      },
    });
    return purchase;
  }),
  );
  const firstAttempt = await executePurchase(initialMemberCourseIds, true);
  if ('__relock' in firstAttempt) {
    const secondAttempt = await executePurchase(firstAttempt.__relock, false);
    if ('__relock' in secondAttempt) {
      throw new ApiError(409, 'OFFER_CHANGED', 'Package members changed; please retry.');
    }
    return secondAttempt;
  }
  return firstAttempt;
}

export async function listPackagePurchases(prisma: PrismaClient, studentId: string, limit = 100, skip = 0) {
  await requireStudent(prisma, studentId);
  return prisma.packagePurchase.findMany({
    where: { studentId },
    include: purchaseInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit, skip,
  });
}
