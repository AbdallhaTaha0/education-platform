import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { getLogger } from '../../../logger.js';
import { auditBestEffort } from '../audit.js';
import {
  COURSE_ELIGIBLE_SELECT,
  effectiveSlotTuple,
  hasCompleteScope,
  isSlotBindingValid,
} from '../packages-eligibility.js';
import {
  FULFILL_PAGE_SIZE,
  INCOMPLETE_PURCHASE_GRACE_MS,
  SYSTEM_ACTOR,
  isUniqueError,
} from './shared.js';

export interface ReconcilePackagesSummary {
  slotsReconciled: number;
  itemsFulfilled: number;
  itemsSkipped: number;
  incompleteCompleted: number;
  incompleteVoided: number;
}

/**
 * Step 2b: Mark terminally skipped items (EXPIRED or ANONYMIZED, bound OR unbound) so cron never re-scans them.
 * Audit only when CAS count > 0 (SEC-MIN-03).
 */
export async function sweepTerminalSkips(
  prisma: PrismaClient,
  signal: AbortSignal,
  deadlineMs: number,
  now: Date,
  summary: ReconcilePackagesSummary,
): Promise<void> {
  if (!signal.aborted && Date.now() < deadlineMs) {
    const expiredItems = await prisma.packagePurchaseItem.findMany({
      where: {
        fulfilledAt: null,
        skipReason: null,
        purchase: { completedAt: { not: null }, endsAt: { lte: now } },
      },
      select: { purchaseId: true, position: true, purchase: { select: { studentId: true } } },
      take: FULFILL_PAGE_SIZE,
    });
    for (const item of expiredItems) {
      if (signal.aborted || Date.now() >= deadlineMs) break;
      const cas = await prisma.packagePurchaseItem.updateMany({
        where: { purchaseId: item.purchaseId, position: item.position, fulfilledAt: null, skipReason: null },
        data: { skipReason: 'EXPIRED' },
      });
      if (cas.count === 0) continue;
      await auditBestEffort(prisma, {
        actorUserId: SYSTEM_ACTOR,
        action: 'PACKAGE_PRESALE_SKIPPED',
        entityType: 'PackagePurchaseItem',
        entityId: `${item.purchaseId}:${item.position}`,
        metadata: {
          trigger: 'cron',
          purchaseId: item.purchaseId,
          studentId: item.purchase.studentId,
          reason: 'EXPIRED',
        },
      });
      summary.itemsSkipped += 1;
    }
  }

  if (!signal.aborted && Date.now() < deadlineMs) {
    const anonItems = await prisma.packagePurchaseItem.findMany({
      where: {
        fulfilledAt: null,
        skipReason: null,
        purchase: {
          completedAt: { not: null },
          endsAt: { gt: now },
          student: {
            disabledAt: { not: null },
            OR: [
              { disabledReason: 'anonymized' },
              { email: { endsWith: '@anonymized.invalid' } },
            ],
          },
        },
      },
      select: { purchaseId: true, position: true, purchase: { select: { studentId: true } } },
      take: FULFILL_PAGE_SIZE,
    });
    for (const item of anonItems) {
      if (signal.aborted || Date.now() >= deadlineMs) break;
      const cas = await prisma.packagePurchaseItem.updateMany({
        where: { purchaseId: item.purchaseId, position: item.position, fulfilledAt: null, skipReason: null },
        data: { skipReason: 'ANONYMIZED' },
      });
      if (cas.count === 0) continue;
      await auditBestEffort(prisma, {
        actorUserId: SYSTEM_ACTOR,
        action: 'PACKAGE_PRESALE_SKIPPED',
        entityType: 'PackagePurchaseItem',
        entityId: `${item.purchaseId}:${item.position}`,
        metadata: {
          trigger: 'cron',
          purchaseId: item.purchaseId,
          studentId: item.purchase.studentId,
          reason: 'ANONYMIZED',
        },
      });
      summary.itemsSkipped += 1;
    }
  }
}

/**
 * Step 3: Incomplete-purchase sweep (older than 15 minutes; NEVER acquire coupon:* lock!).
 */
export async function sweepIncompletePurchases(
  prisma: PrismaClient,
  signal: AbortSignal,
  deadlineMs: number,
  now: Date,
  summary: ReconcilePackagesSummary,
): Promise<void> {
  const incompleteCutoff = new Date(now.getTime() - INCOMPLETE_PURCHASE_GRACE_MS);
  const stalePurchases = await prisma.packagePurchase.findMany({
    where: { completedAt: null, createdAt: { lt: incompleteCutoff } },
    select: { id: true, packageId: true, studentId: true, pricePiastres: true },
    orderBy: { createdAt: 'asc' },
    take: FULFILL_PAGE_SIZE,
  });

  for (const stale of stalePurchases) {
    if (signal.aborted || Date.now() >= deadlineMs) break;
    await withEntityLocks([`package:${stale.packageId}`, `wallet:${stale.studentId}`], async () => {
      const fresh = await prisma.packagePurchase.findUnique({
        where: { id: stale.id },
        include: { items: { orderBy: { position: 'asc' } }, subscriptions: { select: { id: true } } },
      });
      if (!fresh || fresh.completedAt !== null) return;

      const [debitEntry, couponRedemption] = await Promise.all([
        prisma.walletLedgerEntry.findUnique({
          where: { refType_refId: { refType: 'PACKAGE_PURCHASE', refId: fresh.id } },
          select: { id: true },
        }),
        prisma.couponRedemption.findFirst({
          where: { purchaseId: fresh.id },
          select: { id: true, couponId: true },
        }),
      ]);

      // Prevent 100%-coupon burn AND never delete a debited purchase.
      const committed =
        Boolean(debitEntry) || (fresh.pricePiastres === 0 && Boolean(couponRedemption));

      if (committed) {
        if (fresh.items.length < 3) {
          const pkg = await prisma.coursePackage.findUnique({
            where: { id: fresh.packageId },
            include: {
              subject: { select: { nameAr: true, nameEn: true } },
              teacher: { select: { nameAr: true, nameEn: true } },
              members: {
                orderBy: { position: 'asc' },
                include: { course: { select: COURSE_ELIGIBLE_SELECT } },
              },
            },
          });
          if (pkg && hasCompleteScope(pkg)) {
            const existingPositions = new Set(fresh.items.map((it) => it.position));
            for (const member of pkg.members) {
              if (existingPositions.has(member.position)) continue;
              const valid = isSlotBindingValid(pkg, member, member.course);
              const effTuple = effectiveSlotTuple(pkg, member);
              try {
                await prisma.packagePurchaseItem.create({
                  data: {
                    purchaseId: fresh.id,
                    position: member.position,
                    courseId: valid && member.course ? member.course.id : null,
                    titleAr: valid && member.course ? member.course.titleAr : null,
                    titleEn: valid && member.course ? member.course.titleEn : null,
                    grade: effTuple?.grade ?? pkg.grade,
                    subjectId: effTuple?.subjectId ?? pkg.subjectId,
                    subjectNameAr: pkg.subject?.nameAr ?? null,
                    subjectNameEn: pkg.subject?.nameEn ?? null,
                    teacherId: effTuple?.teacherId ?? pkg.teacherId,
                    teacherNameAr: pkg.teacher?.nameAr ?? null,
                    teacherNameEn: pkg.teacher?.nameEn ?? null,
                    academicYear: effTuple?.academicYear ?? pkg.academicYear,
                    term: effTuple?.term ?? pkg.term,
                    teachingMonth: member.teachingMonth,
                  },
                });
              } catch (err) {
                // CR-04: ignore only duplicate-key (already inserted concurrently); abort completedAt otherwise.
                if (!isUniqueError(err)) {
                  getLogger().error(
                    { err, purchaseId: fresh.id, position: member.position },
                    'incomplete_purchase_item_backfill_failed',
                  );
                  return;
                }
              }
            }
          }
        }
        // CR-04: never stamp completedAt unless all 3 snapshot items are durably present.
        const itemCount = await prisma.packagePurchaseItem.count({ where: { purchaseId: fresh.id } });
        if (itemCount < 3) {
          getLogger().error(
            { purchaseId: fresh.id, itemCount },
            'incomplete_purchase_missing_items_abort_complete',
          );
          return;
        }
        await prisma.packagePurchase.updateMany({
          where: { id: fresh.id, completedAt: null },
          data: { completedAt: now },
        });
        summary.incompleteCompleted += 1;
        return;
      }

      // Unpaid, zero committed 100%-coupon redemption, zero subscriptions -> safe to void.
      if (fresh.subscriptions.length > 0) {
        await prisma.packagePurchase.updateMany({
          where: { id: fresh.id, completedAt: null },
          data: { completedAt: now },
        });
        summary.incompleteCompleted += 1;
        return;
      }
      // CR-04: do NOT delete PackagePurchase if cleaning its CouponRedemption fails (prevents coupon burn).
      if (couponRedemption) {
        try {
          await prisma.couponRedemption.deleteMany({ where: { id: couponRedemption.id } });
        } catch (err) {
          getLogger().error(
            { err, purchaseId: fresh.id, couponRedemptionId: couponRedemption.id },
            'incomplete_purchase_coupon_cleanup_failed',
          );
          return;
        }
      }
      await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId: fresh.id } });
      await prisma.packagePurchase.deleteMany({ where: { id: fresh.id, completedAt: null } });
      summary.incompleteVoided += 1;
    });
  }
}
