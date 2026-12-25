import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { auditBestEffort } from '../audit.js';
import {
  COURSE_ELIGIBLE_SELECT,
  effectiveSlotTuple,
  isSlotBindingValid,
  resolveCourseForTuple,
} from '../packages-eligibility.js';
import { purgePackageEdgeCaches } from '../packages-public.js';
import { SYSTEM_ACTOR, type PackageHookTrigger } from './shared.js';

export interface ReconcileSlotResult {
  changed: boolean;
  previousCourseId: string | null;
  newCourseId: string | null;
  action: 'NOOP' | 'PACKAGE_SLOT_BOUND' | 'PACKAGE_SLOT_REBOUND' | 'PACKAGE_SLOT_UNBOUND';
}

/**
 * Reconcile a single package slot inside the caller's `package:{packageId}` lock
 * (acquiring CAS retries up to 3 times if concurrent writers raced).
 */
export async function reconcileSlotLocked(
  prisma: PrismaClient,
  packageId: string,
  position: number,
  opts: {
    trigger: PackageHookTrigger;
    actorUserId?: string;
    reason?: string;
    excludeCourseId?: string;
    now?: Date;
  },
): Promise<ReconcileSlotResult> {
  const now = opts.now ?? new Date();
  const actorUserId = opts.actorUserId ?? SYSTEM_ACTOR;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const pkg = await prisma.coursePackage.findUnique({
      where: { id: packageId },
      select: {
        id: true,
        status: true,
        version: true,
        grade: true,
        subjectId: true,
        teacherId: true,
        academicYear: true,
        term: true,
      },
    });
    if (!pkg || pkg.status === 'ARCHIVED') {
      return { changed: false, previousCourseId: null, newCourseId: null, action: 'NOOP' };
    }
    const slot = await prisma.packageMember.findUnique({
      where: { packageId_position: { packageId, position } },
      include: { course: { select: COURSE_ELIGIBLE_SELECT } },
    });
    if (!slot) {
      return { changed: false, previousCourseId: null, newCourseId: null, action: 'NOOP' };
    }

    const excluded = opts.excludeCourseId && slot.courseId === opts.excludeCourseId;
    const valid = !excluded && isSlotBindingValid(pkg, slot, slot.course);
    if (valid && slot.courseId !== null) {
      return {
        changed: false,
        previousCourseId: slot.courseId,
        newCourseId: slot.courseId,
        action: 'NOOP',
      };
    }

    const tuple = effectiveSlotTuple(pkg, slot);
    const resolved = tuple ? await resolveCourseForTuple(prisma, tuple, opts.excludeCourseId) : null;
    const nextCourseId = resolved?.id ?? null;

    // If courseId is already null and remains null with AUTO mode, no-op.
    if (slot.courseId === null && nextCourseId === null && slot.bindingMode === 'AUTO') {
      return { changed: false, previousCourseId: null, newCourseId: null, action: 'NOOP' };
    }

    // Also guard against partial unique index collision if resolved course is already bound to another slot.
    let targetCourseId = nextCourseId;
    if (targetCourseId) {
      const sibling = await prisma.packageMember.findFirst({
        where: { packageId, courseId: targetCourseId, position: { not: position } },
        select: { position: true },
      });
      if (sibling) targetCourseId = null;
    }

    const cas = await prisma.packageMember.updateMany({
      where: {
        packageId,
        position,
        courseId: slot.courseId,
        bindingMode: slot.bindingMode,
      },
      data: {
        courseId: targetCourseId,
        bindingMode: 'AUTO',
        boundAt: targetCourseId ? now : null,
      },
    });
    if (cas.count === 0) {
      continue;
    }

    const previousCourseId = slot.courseId;
    const changed = previousCourseId !== targetCourseId;
    if (!changed) {
      return { changed: false, previousCourseId, newCourseId: targetCourseId, action: 'NOOP' };
    }

    const action: ReconcileSlotResult['action'] =
      previousCourseId === null
        ? 'PACKAGE_SLOT_BOUND'
        : targetCourseId === null
          ? 'PACKAGE_SLOT_UNBOUND'
          : 'PACKAGE_SLOT_REBOUND';

    let newPackageVersion: number | undefined;
    // Per ADR-0002 & Risk 7.1: bump CoursePackage.version whenever a bound slot is rebound or unbound.
    if (action === 'PACKAGE_SLOT_REBOUND' || action === 'PACKAGE_SLOT_UNBOUND') {
      await prisma.coursePackage.update({
        where: { id: packageId },
        data: { version: { increment: 1 }, updatedAt: now },
      });
      newPackageVersion = pkg.version + 1;
    }

    await auditBestEffort(prisma, {
      actorUserId,
      action,
      entityType: 'PackageMember',
      entityId: `${packageId}:${position}`,
      metadata: {
        trigger: opts.trigger,
        teachingMonth: slot.teachingMonth,
        ...(previousCourseId ? { previousCourseId } : {}),
        ...(targetCourseId ? { newCourseId: targetCourseId } : {}),
        ...(opts.reason ? { reason: opts.reason } : {}),
        ...(newPackageVersion !== undefined ? { newPackageVersion } : {}),
      },
    });

    await purgePackageEdgeCaches([packageId]);
    return { changed: true, previousCourseId, newCourseId: targetCourseId, action };
  }

  return { changed: false, previousCourseId: null, newCourseId: null, action: 'NOOP' };
}

export async function reconcileSlot(
  prisma: PrismaClient,
  packageId: string,
  position: number,
  opts: { trigger: PackageHookTrigger; actorUserId?: string; reason?: string; excludeCourseId?: string; now?: Date },
): Promise<ReconcileSlotResult> {
  return withEntityLocks([`package:${packageId}`], () =>
    reconcileSlotLocked(prisma, packageId, position, opts),
  );
}
