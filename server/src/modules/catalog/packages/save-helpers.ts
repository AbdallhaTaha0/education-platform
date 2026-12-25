import type { PrismaClient } from '@prisma/client';
import { auditBestEffort } from '../audit.js';
import type { PackageScope } from '../packages-eligibility.js';
import { purgePackageEdgeCaches } from '../packages-public.js';
import type { ScopeUnboundEvent, SlotOverrideEvent } from './save-slots.js';
import { adminPackageView, loadPackageWithMembers, type AdminPackageView, type LoadedPackage } from './serializer.js';
import { scopeSummary } from './validation.js';
import { ApiError } from '../../identity/errors.js';

export async function archivePackageLocked(
  prisma: PrismaClient,
  actorId: string,
  prior: LoadedPackage,
  now: Date,
): Promise<AdminPackageView> {
  const updated = await prisma.coursePackage.updateMany({
    where: { id: prior.id, version: prior.version },
    data: { status: 'ARCHIVED', version: { increment: 1 }, updatedAt: now },
  });
  if (updated.count === 0) {
    throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
  }
  const [fresh, purchaseCount] = await Promise.all([
    loadPackageWithMembers(prisma, prior.id),
    prisma.packagePurchase.count({ where: { packageId: prior.id, completedAt: { not: null } } }),
  ]);
  await auditBestEffort(prisma, {
    actorUserId: actorId,
    action: 'PACKAGE_ARCHIVED',
    entityType: 'CoursePackage',
    entityId: prior.id,
    metadata: {
      changedFields: ['status'],
      version: fresh.version,
      existingPurchaseCount: purchaseCount,
      status: 'ARCHIVED',
    },
  });
  await purgePackageEdgeCaches([prior.id]);
  return adminPackageView(fresh, purchaseCount);
}

export async function auditPackageSave(
  prisma: PrismaClient,
  params: {
    actorId: string;
    savedId: string;
    savedVersion: number;
    isUpdate: boolean;
    changedFields: string[];
    existingPurchaseCount: number;
    priorScope: PackageScope | null;
    nextScope: PackageScope;
    status: string;
    scopeUnboundEvents: ScopeUnboundEvent[];
    overrideEvents: SlotOverrideEvent[];
  },
): Promise<void> {
  await auditBestEffort(prisma, {
    actorUserId: params.actorId,
    action: params.isUpdate ? 'PACKAGE_UPDATED' : 'PACKAGE_CREATED',
    entityType: 'CoursePackage',
    entityId: params.savedId,
    metadata: {
      changedFields: params.changedFields,
      version: params.savedVersion,
      existingPurchaseCount: params.existingPurchaseCount,
      ...(params.priorScope ? { beforeScope: scopeSummary(params.priorScope) } : {}),
      afterScope: scopeSummary(params.nextScope),
      status: params.status,
    },
  });
  for (const ev of params.scopeUnboundEvents) {
    await auditBestEffort(prisma, {
      actorUserId: params.actorId,
      action: 'PACKAGE_SLOT_UNBOUND',
      entityType: 'PackageMember',
      entityId: `${params.savedId}:${ev.position}`,
      metadata: {
        trigger: 'save',
        teachingMonth: ev.teachingMonth,
        previousCourseId: ev.previousCourseId,
        reason: 'SCOPE_EDIT',
      },
    });
  }
  for (const ev of params.overrideEvents) {
    await auditBestEffort(prisma, {
      actorUserId: params.actorId,
      action: ev.action,
      entityType: 'PackageMember',
      entityId: `${params.savedId}:${ev.position}`,
      metadata: {
        teachingMonth: ev.teachingMonth,
        ...(ev.previousCourseId ? { previousCourseId: ev.previousCourseId } : {}),
        ...(ev.newCourseId ? { newCourseId: ev.newCourseId } : {}),
      },
    });
  }
}
