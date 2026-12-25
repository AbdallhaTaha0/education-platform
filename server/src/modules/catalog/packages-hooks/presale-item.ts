import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import {
  COURSE_ELIGIBLE_SELECT,
  isCourseEligibleForTuple,
  slotTupleOf,
} from '../packages-eligibility.js';
import {
  deterministicPackageSubscriptionId,
  emitPackageUnlockNotification,
  isUniqueError,
  type PackageHookTrigger,
} from './shared.js';
import { checkPresaleSkip } from './presale-skip.js';

export interface FulfillItemOutcome {
  itemKey: string;
  studentId: string;
  courseId: string;
  created: boolean;
  covered: boolean;
  skipped: boolean;
  skipReason?: 'EXPIRED' | 'DISABLED' | 'ANONYMIZED' | 'INCOMPLETE' | 'INELIGIBLE' | 'DIFFERENT_COURSE';
}

/**
 * Grant a single bound or unbound PackagePurchaseItem under the canonical 2-key lock
 * `['sub:{studentId}:{courseId}', 'user:{studentId}']` (ADR-0002 v1.1 §2.3).
 * Closes the anonymizeStudent TOCTOU window without ever locking wallet:* or other buyers.
 */
export async function fulfillItem(
  prisma: PrismaClient,
  purchaseId: string,
  position: number,
  candidateCourseId: string,
  opts: {
    trigger: PackageHookTrigger;
    startsAt?: Date;
    now?: Date;
    emitNotification?: boolean;
  },
): Promise<FulfillItemOutcome | null> {
  const now = opts.now ?? new Date();
  const itemKey = `${purchaseId}:${position}`;

  // Look up studentId pre-lock to build the canonical 2-key lock set.
  const purchaseMeta = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, studentId: true, completedAt: true },
  });
  if (!purchaseMeta || purchaseMeta.completedAt === null) {
    return null;
  }
  const studentId = purchaseMeta.studentId;

  return withEntityLocks([`sub:${studentId}:${candidateCourseId}`, `user:${studentId}`], async () => {
    const [item, purchase, user] = await Promise.all([
      prisma.packagePurchaseItem.findUnique({
        where: { purchaseId_position: { purchaseId, position } },
      }),
      prisma.packagePurchase.findUnique({
        where: { id: purchaseId },
        select: { id: true, studentId: true, endsAt: true, completedAt: true },
      }),
      prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, disabledAt: true, disabledReason: true, email: true },
      }),
    ]);
    if (!item || !purchase || purchase.completedAt === null) {
      return {
        itemKey,
        studentId,
        courseId: candidateCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: 'INCOMPLETE' as const,
      };
    }
    if (item.fulfilledAt !== null) {
      return {
        itemKey,
        studentId,
        courseId: item.courseId ?? candidateCourseId,
        created: false,
        covered: false,
        skipped: false,
      };
    }

    const skipOutcome = await checkPresaleSkip(prisma, {
      purchaseId,
      position,
      itemKey,
      studentId,
      candidateCourseId,
      itemSkipReason: item.skipReason,
      purchaseEndsAt: purchase.endsAt,
      user,
      trigger: opts.trigger,
      now,
    });
    if (skipOutcome) return skipOutcome;

    const itemTuple = slotTupleOf(
      {
        grade: item.grade,
        subjectId: item.subjectId,
        teacherId: item.teacherId,
        academicYear: item.academicYear,
        term: item.term,
      },
      item.teachingMonth,
    );

    // Load candidate course and verify full ELIGIBLE predicate against the immutable snapshot tuple.
    const targetCourseId = item.courseId ?? candidateCourseId;
    const course = await prisma.course.findUnique({
      where: { id: targetCourseId },
      select: COURSE_ELIGIBLE_SELECT,
    });
    // SEC-MIN-04: fail closed if snapshot tuple is incomplete (never skip non-tuple ELIGIBLE flags).
    const eligible = itemTuple ? isCourseEligibleForTuple(course, itemTuple) : false;

    let boundNow = false;
    if (item.courseId === null) {
      if (!eligible || !course) {
        return {
          itemKey,
          studentId,
          courseId: candidateCourseId,
          created: false,
          covered: false,
          skipped: true,
          skipReason: 'INELIGIBLE' as const,
        };
      }
      const cas = await prisma.packagePurchaseItem.updateMany({
        where: { purchaseId, position, courseId: null, skipReason: null },
        data: {
          courseId: course.id,
          titleAr: course.titleAr,
          titleEn: course.titleEn,
        },
      });
      if (cas.count === 0) {
        const reread = await prisma.packagePurchaseItem.findUnique({
          where: { purchaseId_position: { purchaseId, position } },
          select: { courseId: true, fulfilledAt: true },
        });
        if (!reread || reread.fulfilledAt !== null) {
          return { itemKey, studentId, courseId: targetCourseId, created: false, covered: false, skipped: false };
        }
        if (reread.courseId !== course.id) {
          return {
            itemKey,
            studentId,
            courseId: reread.courseId ?? candidateCourseId,
            created: false,
            covered: false,
            skipped: true,
            skipReason: 'DIFFERENT_COURSE' as const,
          };
        }
      } else {
        boundNow = true;
      }
    }

    // Re-check eligibility after CAS binding; roll back unbound item if course drifted/archived mid-flight.
    const freshCourse = await prisma.course.findUnique({
      where: { id: targetCourseId },
      select: COURSE_ELIGIBLE_SELECT,
    });
    const stillEligible = itemTuple ? isCourseEligibleForTuple(freshCourse, itemTuple) : false;
    if (!stillEligible || !freshCourse) {
      if (boundNow) {
        await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId, position, courseId: targetCourseId, fulfilledAt: null },
          data: { courseId: null, titleAr: null, titleEn: null },
        });
      }
      return {
        itemKey,
        studentId,
        courseId: targetCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: 'INELIGIBLE' as const,
      };
    }

    // Check if student already has an active non-revoked grant covering through purchase.endsAt (AC-21).
    const existingActive = await prisma.subscription.findFirst({
      where: {
        studentId,
        courseId: freshCourse.id,
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gte: purchase.endsAt } }],
      },
      select: { id: true },
    });

    // Also guard against reviving an already-inserted (possibly revoked) subscription for the same (purchaseId, courseId).
    const existingForPurchase = await prisma.subscription.findUnique({
      where: { packagePurchaseId_courseId: { packagePurchaseId: purchaseId, courseId: freshCourse.id } },
      select: { id: true },
    });

    let created = false;
    let covered = false;
    if (existingForPurchase) {
      covered = true;
    } else if (existingActive) {
      covered = true;
    } else {
      const subId = deterministicPackageSubscriptionId(purchaseId, freshCourse.id);
      try {
        await prisma.subscription.create({
          data: {
            id: subId,
            studentId,
            courseId: freshCourse.id,
            packagePurchaseId: purchaseId,
            startsAt: opts.startsAt ?? now,
            expiresAt: purchase.endsAt,
          },
        });
        created = true;
      } catch (err) {
        if (isUniqueError(err)) {
          covered = true;
        } else {
          throw err;
        }
      }
    }

    await prisma.packagePurchaseItem.updateMany({
      where: { purchaseId, position, fulfilledAt: null },
      data: { fulfilledAt: now },
    });

    if (created && opts.emitNotification !== false) {
      await emitPackageUnlockNotification(prisma, {
        purchaseId,
        position,
        studentId,
        courseId: freshCourse.id,
        titleAr: freshCourse.titleAr,
        titleEn: freshCourse.titleEn,
        endsAt: purchase.endsAt,
        now,
      });
    }

    return {
      itemKey,
      studentId,
      courseId: freshCourse.id,
      created,
      covered,
      skipped: false,
    };
  });
}
