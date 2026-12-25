import type { PrismaClient } from '@prisma/client';
import { auditBestEffort } from '../audit.js';
import { SYSTEM_ACTOR, isAnonymizedUser, type PackageHookTrigger } from './shared.js';

export interface SkipOutcome {
  itemKey: string;
  studentId: string;
  courseId: string;
  created: false;
  covered: false;
  skipped: true;
  skipReason: 'EXPIRED' | 'DISABLED' | 'ANONYMIZED';
}

export async function checkPresaleSkip(
  prisma: PrismaClient,
  params: {
    purchaseId: string;
    position: number;
    itemKey: string;
    studentId: string;
    candidateCourseId: string;
    itemSkipReason: string | null;
    purchaseEndsAt: Date;
    user: { disabledAt: Date | null; disabledReason: string | null; email: string } | null;
    trigger: PackageHookTrigger;
    now: Date;
  },
): Promise<SkipOutcome | null> {
  // Check terminal skip: expired purchase.
  if (params.purchaseEndsAt <= params.now) {
    if (params.itemSkipReason !== 'EXPIRED') {
      await prisma.packagePurchaseItem.updateMany({
        where: {
          purchaseId: params.purchaseId,
          position: params.position,
          fulfilledAt: null,
          skipReason: null,
        },
        data: { skipReason: 'EXPIRED' },
      });
      await auditBestEffort(prisma, {
        actorUserId: SYSTEM_ACTOR,
        action: 'PACKAGE_PRESALE_SKIPPED',
        entityType: 'PackagePurchaseItem',
        entityId: params.itemKey,
        metadata: {
          trigger: params.trigger,
          purchaseId: params.purchaseId,
          studentId: params.studentId,
          reason: 'EXPIRED',
        },
      });
    }
    return {
      itemKey: params.itemKey,
      studentId: params.studentId,
      courseId: params.candidateCourseId,
      created: false,
      covered: false,
      skipped: true,
      skipReason: 'EXPIRED',
    };
  }

  // Check buyer account state (real User fields).
  if (!params.user || params.user.disabledAt !== null) {
    const terminal = !params.user || isAnonymizedUser(params.user);
    const reason: 'ANONYMIZED' | 'DISABLED' = terminal ? 'ANONYMIZED' : 'DISABLED';
    if (terminal && params.itemSkipReason !== 'ANONYMIZED') {
      await prisma.packagePurchaseItem.updateMany({
        where: { purchaseId: params.purchaseId, position: params.position, fulfilledAt: null },
        data: { skipReason: 'ANONYMIZED' },
      });
    }
    await auditBestEffort(prisma, {
      actorUserId: SYSTEM_ACTOR,
      action: 'PACKAGE_PRESALE_SKIPPED',
      entityType: 'PackagePurchaseItem',
      entityId: params.itemKey,
      metadata: {
        trigger: params.trigger,
        purchaseId: params.purchaseId,
        studentId: params.studentId,
        reason,
      },
    });
    return {
      itemKey: params.itemKey,
      studentId: params.studentId,
      courseId: params.candidateCourseId,
      created: false,
      covered: false,
      skipped: true,
      skipReason: reason,
    };
  }

  return null;
}
