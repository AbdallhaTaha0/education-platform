import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { pageInfo, type ListPage } from '../../../list-pagination.js';
import { ApiError } from '../../identity/errors.js';
import { auditBestEffort } from '../audit.js';
import { cleanupUnusedCover } from '../courses/cover.js';
import {
  publicPackageView,
  purgePackageEdgeCaches,
  type PublicPackageView,
} from '../packages-public.js';
import { assertUuid } from '../validation.js';
import { adminPackageView, memberInclude, type AdminPackageView } from './serializer.js';

async function fetchPurchaseCounts(
  prisma: PrismaClient,
  packageIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (packageIds.length === 0) return counts;
  if (typeof prisma.packagePurchase?.groupBy === 'function') {
    for (const idChunk of chunkForIn(packageIds, 2)) {
      const grouped = await prisma.packagePurchase.groupBy({
        by: ['packageId'],
        where: { packageId: { in: idChunk }, completedAt: { not: null } },
        _count: { _all: true },
      });
      for (const g of grouped) counts.set(g.packageId, g._count._all);
    }
    return counts;
  }
  return counts;
}

export async function listPackages(
  prisma: PrismaClient,
  admin = false,
  paging?: Pick<ListPage, 'page' | 'pageSize'>,
): Promise<AdminPackageView[] | PublicPackageView[]> {
  const now = new Date();
  const where = admin
    ? {}
    : {
        status: 'PUBLISHED',
        endsAt: { gt: now },
        subject: { active: true },
        teacher: { active: true },
      };
  const rows = await prisma.coursePackage.findMany({
    where,
    include: memberInclude,
    orderBy: { createdAt: 'desc' },
    take: paging ? paging.pageSize : 100,
    ...(paging ? { skip: (paging.page - 1) * paging.pageSize } : {}),
  });
  if (!admin) {
    return rows.map((r) => publicPackageView(r, now));
  }
  const counts = await fetchPurchaseCounts(
    prisma,
    rows.map((r) => r.id),
  );
  return rows.map((r) => adminPackageView(r, counts.get(r.id) ?? 0));
}

export async function listPackagesPage(
  prisma: PrismaClient,
  admin: boolean,
  paging: ListPage,
) {
  const now = new Date();
  const where = admin
    ? {}
    : {
        status: 'PUBLISHED',
        endsAt: { gt: now },
        subject: { active: true },
        teacher: { active: true },
      };
  const total = await prisma.coursePackage.count({ where });
  const pagination = pageInfo(paging, total);
  const packages = await listPackages(prisma, admin, {
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  return { packages, pagination };
}

export async function deletePackage(
  prisma: PrismaClient,
  actorId: string,
  id: string,
  storage?: { deleteObject(key: string): Promise<void> } | null,
): Promise<{ deleted: true; id: string }> {
  assertUuid(id);
  return withEntityLocks([`package:${id}`], async (signal) => {
    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Package lock expired; please retry.');
    }
    const existing = await prisma.coursePackage.findUnique({
      where: { id },
      select: { id: true, status: true, version: true, coverId: true },
    });
    if (!existing) {
      throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
    }
    const purchaseCount = await prisma.packagePurchase.count({
      where: { packageId: id },
    });
    if (purchaseCount > 0) {
      throw new ApiError(
        409,
        'PACKAGE_HAS_PURCHASES',
        'Cannot delete a package that has purchases. Archive it instead.',
      );
    }
    await prisma.coursePackage.delete({ where: { id } });
    if (existing.coverId) {
      await cleanupUnusedCover(prisma, existing.coverId, storage);
    }
    await auditBestEffort(prisma, {
      actorUserId: actorId,
      action: 'PACKAGE_DELETED',
      entityType: 'CoursePackage',
      entityId: id,
      metadata: { status: existing.status, version: existing.version },
    });
    await purgePackageEdgeCaches([id]);
    return { deleted: true, id };
  });
}
