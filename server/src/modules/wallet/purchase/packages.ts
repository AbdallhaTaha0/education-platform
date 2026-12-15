import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ApiError } from '../../identity/errors.js';
import { assertUuid, rejectUnknownFields } from '../../catalog/validation.js';
import { lockedMembers, lockPackage } from '../../catalog/packages.js';
import { audit } from '../../catalog/audit.js';
import { lockWallet, postEntry } from '../ledger.js';
import { assertIdempotencyKey } from '../money.js';
import { computeCouponDiscount } from './service.js';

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
    return replay;
  }
  const memberCourseIds = (
    await prisma.packageMember.findMany({
      where: { packageId },
      select: { courseId: true },
    })
  ).map((m) => `course:${m.courseId}`);
  const lockKeys = [
    `package:${packageId}`,
    `wallet:${studentId}`,
    ...memberCourseIds,
    ...(couponCode ? [`coupon:${couponCode}`] : []),
  ];
  return withEntityLocks(lockKeys, () =>
    prisma.$transaction(async (tx) => {
    const pkg = await lockPackage(tx, packageId);
    const afterLock = await tx.packagePurchase.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      include: purchaseInclude,
    });
    if (afterLock) {
      if (afterLock.packageId !== packageId)
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
      return afterLock;
    }
    const courses = await lockedMembers(
      tx,
      pkg.members.map((m) => m.courseId),
      false,
    );
    const wallet = await lockWallet(tx, studentId);
    const settled = await tx.packagePurchase.findUnique({
      where: { studentId_idempotencyKey: { studentId, idempotencyKey: key } },
      include: purchaseInclude,
    });
    if (settled) {
      if (settled.packageId !== packageId)
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key used for another package.');
      return settled;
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
    const purchaseId = randomUUID();
    if (appliedCoupon) {
      const updatedCoupon = await tx.$executeRaw(
        Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = "redeemedCount" + 1, "updatedAt" = ${now} WHERE "id" = ${appliedCoupon.id} AND ("maxRedemptions" IS NULL OR "redeemedCount" < "maxRedemptions")`,
      );
      if (updatedCoupon !== 1) {
        throw new ApiError(409, 'COUPON_EXHAUSTED', 'This coupon has reached its usage limit.');
      }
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
      } catch (err) {
        if (appliedCoupon) {
          await tx.$executeRaw(
            Prisma.sql`UPDATE "Coupon" SET "redeemedCount" = MAX(0, "redeemedCount" - 1) WHERE "id" = ${appliedCoupon.id}`,
          ).catch(() => undefined);
        }
        throw err;
      }
    }
    const purchase = await tx.packagePurchase.create({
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
