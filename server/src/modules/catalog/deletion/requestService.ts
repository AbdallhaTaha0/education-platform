import type { CatalogDeletionTarget, PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../../infra/cache.js';
import { ApiError } from '../../identity/errors.js';
import { audit } from '../audit.js';
import { deletionAdvisoryKey, advisoryLock, lockCourseRow } from '../locks.js';
import type { DeletionTargetType, TxClient } from '../types.js';
import type { DrmClient } from '../drmClient.js';
import type { ServerConfig } from '../../../config.js';
import { assertUuid } from '../validation.js';
import { collectDeletionScope, findActiveOpForCourse, findActiveOpForTarget } from './scopes.js';
import { runDeletionCycle } from './reconciler.js';
import { finalizeNoMediaTarget } from './finalizer.js';
import { getLogger } from '../../../logger.js';
import { createStorageClient } from '../../../infra/storage.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { chunkForCreateMany, chunkForIn } from '../../../infra/d1-chunk.js';
import { onCourseInvalidated } from '../packages-hooks.js';
import { schedulePackageHook } from '../packages-public.js';

function confirmationFor(
  targetType: DeletionTargetType,
  targetId: string,
  courseSlug: string | null,
  confirmation: unknown,
): void {
  if (typeof confirmation !== 'string' || confirmation.trim() === '') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Explicit confirmation is required.', {
      field: 'confirmation',
    });
  }
  if (targetType === 'COURSE') {
    if (confirmation !== courseSlug && confirmation !== targetId) {
      throw new ApiError(
        400,
        'CONFIRMATION_MISMATCH',
        'Confirmation must exactly match the course slug.',
      );
    }
    return;
  }
  if (confirmation !== targetId) {
    throw new ApiError(
      400,
      'CONFIRMATION_MISMATCH',
      'Confirmation must exactly match the target id.',
    );
  }
}

/**
 * Permanent-deletion request. For targets with stored media, private storage
 * must be configured BEFORE any catalog mutation; otherwise 503
 * with zero side effects. No network I/O inside transactions.
 */
export async function requestPermanentDeletion(
  prisma: PrismaClient,
  config: ServerConfig,
  drmFactory: (cfg: ServerConfig) => DrmClient | null,
  actorId: string,
  targetType: DeletionTargetType,
  targetId: string,
  raw: unknown,
  redis?: Redis,
) {
  assertUuid(targetId, 'targetId');
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const confirmationCourse = targetType === 'COURSE' ? await prisma.course.findUnique({ where: { id: targetId }, select: { slug: true, requestedSlug: true } }) : null;
  const courseSlug = confirmationCourse?.requestedSlug ?? confirmationCourse?.slug ?? null;
  if (targetType === 'COURSE' && courseSlug === null)
    throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
  confirmationFor(targetType, targetId, courseSlug, body['confirmation']);

  // Read-only scope inspection first: fail before mutating when private storage
  // is unavailable. No operation, audit, marker, or media change.
  const preview = await collectDeletionScope(prisma as unknown as TxClient, targetType, targetId);
  const needsStorage = preview.affected.some((a) => a.drmAssetId !== null);
  if (needsStorage && createStorageClient(config) === null) {
    throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Video storage is not configured.');
  }

  const ownerRow = await prisma.course.findUnique({
    where: { id: preview.courseId },
    select: { revisionOwnerId: true },
  });
  const lockKeys = [
    `course:${preview.courseId}`,
    ...(ownerRow?.revisionOwnerId ? [`course:${ownerRow.revisionOwnerId}`] : []),
    `deletion:${targetType}:${targetId}`,
  ];

  const created = await withEntityLocks(lockKeys, () =>
    prisma.$transaction(async (tx) => {
    await advisoryLock(tx, deletionAdvisoryKey(targetType, targetId));
    const unlocked = await collectDeletionScope(tx, targetType, targetId);
    const child = await tx.course.findUniqueOrThrow({ where: { id: unlocked.courseId } });
    if (child.revisionOwnerId) {
      await lockCourseRow(tx, child.revisionOwnerId);
      const parent = await tx.course.findUniqueOrThrow({ where: { id: child.revisionOwnerId } });
      if (parent.deletionRequestedAt) throw new ApiError(409, 'DELETION_PENDING', 'Parent course deletion is pending.');
    }
    // Participate in the same course row lock as every other course mutation,
    // then re-read everything under it: no new media mapping or structural
    // mutation can interleave between the checks below and the writes.
    await lockCourseRow(tx, unlocked.courseId);
    const lockedCourse = await tx.course.findUniqueOrThrow({ where: { id: unlocked.courseId } });
    if (targetType !== 'COURSE' && lockedCourse.workingCopyId) throw new ApiError(409, 'COURSE_NOT_DRAFT', 'Delete content in the working copy, not the published course.');
    if ((await findActiveOpForTarget(tx, targetType, targetId)) !== null) {
      throw new ApiError(
        409,
        'DELETION_IN_PROGRESS',
        'A deletion operation is already active for this target.',
      );
    }
    const scope = await collectDeletionScope(tx, targetType, targetId);
    if ((await findActiveOpForCourse(tx, scope.courseId)) !== null) {
      throw new ApiError(
        409,
        'DELETION_IN_PROGRESS',
        'Another deletion is already active for this course.',
      );
    }
    // A mapping without a recorded DRM id is not proof that no external
    // asset exists: registration may have succeeded while its response or
    // platform result write was lost. Require registration reconciliation
    // before permanent deletion so storage can never be orphaned.
    if (scope.affected.some((a) => a.drmAssetId === null)) {
      throw new ApiError(
        409,
        'MEDIA_REGISTRATION_UNRESOLVED',
        'Media registration must be reconciled before deletion.',
      );
    }
    const lockedNeedsStorage = scope.affected.length > 0;
    if (lockedNeedsStorage && createStorageClient(config) === null) {
      throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Video storage is not configured.');
    }
    // Create operation + asset rows first so a mid-flight failure never leaves
    // the course hidden (`deletionRequestedAt != null`) without a valid operation.
    const op = await tx.catalogDeletionOperation.create({
      data: {
        targetType: targetType as CatalogDeletionTarget,
        targetId,
        requestedBy: actorId,
        status: 'PENDING',
        courseId: scope.courseId,
      },
    });
    const mappingIds = scope.affected.map((a) => a.mappingId);
    try {
      const assetRows = scope.affected.map((a) => ({
        operationId: op.id,
        mappingId: a.mappingId,
        drmAssetId: a.drmAssetId,
        externalAssetId: a.externalAssetId,
        lastState: 'PENDING' as const,
        attemptCount: 0,
      }));
      for (const chunk of chunkForCreateMany(assetRows, 7)) {
        await tx.catalogDeletionAsset.createMany({ data: chunk });
      }
      for (const idChunk of chunkForIn(mappingIds, 2)) {
        await tx.mediaMapping.updateMany({
          where: { id: { in: idChunk } },
          data: { status: 'DELETION_PENDING' },
        });
      }
      await tx.course.update({ where: { id: scope.courseId }, data: { deletionRequestedAt: new Date() } });
    } catch (err) {
      // Compensate partial writes on non-transactional D1 so retries are not wedged.
      await tx.catalogDeletionOperation.deleteMany({ where: { id: op.id } }).catch(() => {});
      throw err;
    }
    await audit(tx, {
      actorUserId: actorId,
      action: 'DELETION_REQUESTED',
      entityType: targetType,
      entityId: targetId,
      metadata: { operationId: op.id, assetCount: scope.affected.length },
    });
    return { op, scope, needsStorage: lockedNeedsStorage };
    }),
  );

  if (!created.needsStorage) {
    await finalizeNoMediaTarget(prisma, actorId, created.op.id);
    if (targetType === 'COURSE') {
      await schedulePackageHook('course-deletion-requested', () =>
        onCourseInvalidated(prisma, created.scope.courseId, {
          trigger: 'delete',
          reason: 'DELETION_REQUESTED',
          excludeCourseId: created.scope.courseId,
        }),
      );
    }
    return prisma.catalogDeletionOperation.findUnique({
      where: { id: created.op.id },
      include: { assets: true },
    });
  }

  if (targetType === 'COURSE') {
    await schedulePackageHook('course-deletion-requested', () =>
      onCourseInvalidated(prisma, created.scope.courseId, {
        trigger: 'delete',
        reason: 'DELETION_REQUESTED',
        excludeCourseId: created.scope.courseId,
      }),
    );
  }

  // All external work — initial scheduling included — runs through the same
  // leased shared cycle as reconciliation and retry. Without a lease (lease
  // held elsewhere, or no Redis to coordinate through) the request stays
  // durably PENDING and a later tick or retry performs the work.
  if (redis === undefined) {
    getLogger().warn(
      { operationId: created.op.id },
      'deletion coordination unavailable; operation left pending',
    );
    return prisma.catalogDeletionOperation.findUnique({
      where: { id: created.op.id },
      include: { assets: true },
    });
  }
  await prisma.catalogDeletionOperation.update({
    where: { id: created.op.id },
    data: { status: 'RUNNING' },
  });
  void drmFactory;
  await runDeletionCycle(prisma, null, createStorageClient(config), redis, created.op.id).catch(() => null);
  return prisma.catalogDeletionOperation.findUnique({
    where: { id: created.op.id },
    include: { assets: true },
  });
}
