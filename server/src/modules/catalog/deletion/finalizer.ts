import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { getLogger } from '../../../logger.js';
import { audit } from '../audit.js';
import { cleanupUnusedCover } from '../courses/cover.js';
import { advisoryLock, deletionAdvisoryKey, lockCourseRow } from '../locks.js';
import { onCourseInvalidated } from '../packages-hooks.js';
import type { TxClient } from '../types.js';

/** Mark all LessonResource and essay-image MaterialObjects under the deleted lessons as DELETE so R2 objects are reclaimed. */
async function markLessonObjectsForDeletion(tx: TxClient, lessonIds: string[]): Promise<void> {
  if (lessonIds.length === 0) return;
  const resources: Array<{ storageKey: string }> = [];
  const submissions: Array<{ answers: Prisma.JsonValue }> = [];
  for (const idChunk of chunkForIn(lessonIds, 2)) {
    const [resChunk, subChunk] = await Promise.all([
      tx.lessonResource.findMany({ where: { lessonId: { in: idChunk } }, select: { storageKey: true } }),
      tx.assessmentSubmission.findMany({
        where: { assessment: { lessonId: { in: idChunk } } },
        select: { answers: true },
      }),
    ]);
    resources.push(...resChunk);
    submissions.push(...subChunk);
  }
  const keys = new Set<string>(resources.map((r) => r.storageKey).filter(Boolean));
  for (const sub of submissions) {
    if (!Array.isArray(sub.answers)) continue;
    for (const ans of sub.answers as Array<{ image?: { storageKey?: unknown } }>) {
      const k = ans?.image?.storageKey;
      if (typeof k === 'string' && k.length > 0) keys.add(k);
    }
  }
  if (keys.size > 0) {
    for (const keyChunk of chunkForIn([...keys], 2)) {
      await tx.materialObject.updateMany({
        where: { storageKey: { in: keyChunk }, state: { not: 'DELETED' } },
        data: { state: 'DELETE' },
      });
    }
  }
}

async function resolveFinalizerLockKeys(
  prisma: PrismaClient,
  targetType: string,
  targetId: string,
  courseId: string | null,
): Promise<string[]> {
  const keys = [`deletion:${targetType}:${targetId}`];
  if (courseId !== null) {
    keys.push(`course:${courseId}`);
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { revisionOwnerId: true } });
    if (course?.revisionOwnerId) keys.push(`course:${course.revisionOwnerId}`);
  }
  return keys;
}

/** Clear the owning course marker when no active op remains (course survives).
 * The completing operation itself is excluded: it is still PENDING/RUNNING
 * until this transaction marks it COMPLETED below. */
async function clearCourseMarkerIfIdle(
  tx: TxClient,
  courseId: string,
  completingOperationId: string,
): Promise<void> {
  const remaining = await tx.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT id FROM "CatalogDeletionOperation" WHERE "courseId" = ${courseId} AND status IN ('PENDING','RUNNING') AND id != ${completingOperationId} LIMIT 1`,
  );
  if (remaining.length === 0) {
    await tx.course.updateMany({
      where: { id: courseId, deletionRequestedAt: { not: null } },
      data: { deletionRequestedAt: null },
    });
  }
}

async function recompactSections(
  tx: TxClient,
  courseId: string,
  removedPosition: number,
): Promise<void> {
  await tx.$executeRaw(
    Prisma.sql`UPDATE "CourseSection" SET position = position + 100000 WHERE "courseId" = ${courseId} AND position > ${removedPosition}`,
  );
  await tx.$executeRaw(
    Prisma.sql`UPDATE "CourseSection" SET position = position - 100001 WHERE "courseId" = ${courseId} AND position > ${removedPosition + 100000}`,
  );
}

async function recompactLessons(
  tx: TxClient,
  sectionId: string,
  removedPosition: number,
): Promise<void> {
  await tx.$executeRaw(
    Prisma.sql`UPDATE "Lesson" SET position = position + 100000 WHERE "sectionId" = ${sectionId} AND position > ${removedPosition}`,
  );
  await tx.$executeRaw(
    Prisma.sql`UPDATE "Lesson" SET position = position - 100001 WHERE "sectionId" = ${sectionId} AND position > ${removedPosition + 100000}`,
  );
}

/** No-media targets complete synchronously; surviving courses regain visibility. */
export async function finalizeNoMediaTarget(
  prisma: PrismaClient,
  actorId: string,
  operationId: string,
): Promise<void> {
  const op = await prisma.catalogDeletionOperation.findUnique({ where: { id: operationId } });
  if (op === null || op.status === 'COMPLETED') return;
  const targetType = op.targetType as string;
  const targetId = op.targetId;
  const courseId = (op as { courseId?: string | null }).courseId ?? null;
  if (targetType === 'COURSE') {
    await onCourseInvalidated(prisma, targetId, {
      trigger: 'delete',
      reason: 'HARD_DELETE',
      excludeCourseId: targetId,
    }).catch((err) => {
      getLogger().warn({ err, courseId: targetId }, 'package_invalidate_before_delete_failed');
    });
  }
  const lockKeys = await resolveFinalizerLockKeys(prisma, targetType, targetId, courseId);
  await withEntityLocks(lockKeys, () =>
    prisma.$transaction(async (tx) => {
      await advisoryLock(tx, deletionAdvisoryKey(targetType, targetId));
      if (courseId !== null) {
        const course = await tx.course.findUnique({ where: { id: courseId } });
        if (course?.revisionOwnerId) await lockCourseRow(tx, course.revisionOwnerId);
        await lockCourseRow(tx, courseId);
      }
      if (targetType === 'COURSE') {
        // Include child working-copy and historical-revision courses so their
        // LessonResource, essay-image MaterialObjects, and CourseCover rows do not leak on cascade delete.
        const coursesToDelete = await tx.course.findMany({
          where: { OR: [{ id: targetId }, { revisionOwnerId: targetId }] },
          select: { coverId: true },
        });
        const coverIds = [...new Set(coursesToDelete.map((c) => c.coverId).filter((id): id is string => Boolean(id)))];
        const lessons = await tx.lesson.findMany({
          where: { section: { course: { OR: [{ id: targetId }, { revisionOwnerId: targetId }] } } },
          select: { id: true },
        });
        await markLessonObjectsForDeletion(tx, lessons.map((l) => l.id));
        await tx.course.updateMany({ where: { workingCopyId: targetId }, data: { workingCopyId: null } });
        await tx.course.deleteMany({ where: { id: targetId } });
        for (const coverId of coverIds) {
          await cleanupUnusedCover(tx as PrismaClient, coverId);
        }
      } else if (targetType === 'SECTION') {
        const section = await tx.courseSection.findUnique({ where: { id: targetId } });
        if (section !== null) {
          const lessons = await tx.lesson.findMany({ where: { sectionId: section.id }, select: { id: true } });
          await markLessonObjectsForDeletion(tx, lessons.map((l) => l.id));
          await tx.lesson.deleteMany({ where: { sectionId: section.id } });
          await tx.courseSection.delete({ where: { id: section.id } });
          await recompactSections(tx, section.courseId, section.position);
          await clearCourseMarkerIfIdle(tx, section.courseId, operationId);
        }
      } else {
        const lesson = await tx.lesson.findUnique({ where: { id: targetId } });
        if (lesson !== null) {
          await markLessonObjectsForDeletion(tx, [lesson.id]);
          await tx.lesson.delete({ where: { id: lesson.id } });
          await recompactLessons(tx, lesson.sectionId, lesson.position);
          const parent = await tx.courseSection.findUnique({
            where: { id: lesson.sectionId },
            select: { courseId: true },
          });
          if (parent !== null) await clearCourseMarkerIfIdle(tx, parent.courseId, operationId);
        }
      }
      if (courseId !== null && targetType !== 'COURSE') {
        await clearCourseMarkerIfIdle(tx, courseId, operationId);
      }
      await tx.catalogDeletionOperation.update({
        where: { id: operationId },
        data: { status: 'COMPLETED', completedAt: new Date(), errorCategory: null },
      });
      await audit(tx, {
        actorUserId: actorId,
        action: 'DELETION_COMPLETED',
        entityType: targetType,
        entityId: targetId,
        metadata: { operationId },
      });
    }),
  );
}

/** Media-backed completion: delete platform rows only after all DRM COMPLETED. */
export async function finalizeMediaBackedTarget(
  prisma: PrismaClient,
  operationId: string,
): Promise<boolean> {
  const op = await prisma.catalogDeletionOperation.findUnique({
    where: { id: operationId },
    include: { assets: true },
  });
  if (op === null || op.status === 'COMPLETED') return op?.status === 'COMPLETED';
  if (op.assets.some((a) => a.lastState !== 'COMPLETED')) return false;
  const targetType = op.targetType as string;
  const targetId = op.targetId;
  const courseId =
    (op as { courseId?: string | null }).courseId ?? (targetType === 'COURSE' ? targetId : null);
  if (targetType === 'COURSE') {
    await onCourseInvalidated(prisma, targetId, {
      trigger: 'delete',
      reason: 'HARD_DELETE',
      excludeCourseId: targetId,
    }).catch((err) => {
      getLogger().warn({ err, courseId: targetId }, 'package_invalidate_before_delete_failed');
    });
  }
  const lockKeys = await resolveFinalizerLockKeys(prisma, targetType, targetId, courseId);
  await withEntityLocks(lockKeys, () =>
    prisma.$transaction(async (tx) => {
      await advisoryLock(tx, deletionAdvisoryKey(targetType, targetId));
      if (courseId !== null) {
        const course = await tx.course.findUnique({ where: { id: courseId } });
        if (course?.revisionOwnerId) await lockCourseRow(tx, course.revisionOwnerId);
        await lockCourseRow(tx, courseId);
      }
      const fresh = await tx.catalogDeletionOperation.findUnique({
        where: { id: operationId },
        include: { assets: true },
      });
      if (fresh === null || fresh.status === 'COMPLETED') return;
      if (fresh.assets.some((a) => a.lastState !== 'COMPLETED')) return;
      if (targetType === 'COURSE') {
        const coursesToDelete = await tx.course.findMany({
          where: { OR: [{ id: targetId }, { revisionOwnerId: targetId }] },
          select: { coverId: true },
        });
        const coverIds = [...new Set(coursesToDelete.map((c) => c.coverId).filter((id): id is string => Boolean(id)))];
        await tx.course.updateMany({ where: { workingCopyId: targetId }, data: { workingCopyId: null } });
        const allLessons = await tx.lesson.findMany({
          where: { section: { course: { OR: [{ id: targetId }, { revisionOwnerId: targetId }] } } },
          select: { id: true },
        });
        const allLessonIds = allLessons.map((l) => l.id);
        await markLessonObjectsForDeletion(tx, allLessonIds);
        for (const idChunk of chunkForIn(allLessonIds, 2)) {
          await tx.mediaMapping.deleteMany({ where: { lessonId: { in: idChunk } } });
        }
        await tx.lesson.deleteMany({ where: { section: { courseId: targetId } } });
        await tx.courseSection.deleteMany({ where: { courseId: targetId } });
        await tx.subscriptionPlan.deleteMany({ where: { courseId: targetId } });
        await tx.course.deleteMany({ where: { id: targetId } });
        for (const coverId of coverIds) {
          await cleanupUnusedCover(tx as PrismaClient, coverId);
        }
      } else if (targetType === 'SECTION') {
        const section = await tx.courseSection.findUnique({ where: { id: targetId } });
        if (section !== null) {
          const lessons = await tx.lesson.findMany({
            where: { sectionId: section.id },
            select: { id: true },
          });
          const lessonIds = lessons.map((l) => l.id);
          await markLessonObjectsForDeletion(tx, lessonIds);
          for (const idChunk of chunkForIn(lessonIds, 2)) {
            await tx.mediaMapping.deleteMany({ where: { lessonId: { in: idChunk } } });
          }
          await tx.lesson.deleteMany({ where: { sectionId: section.id } });
          await tx.courseSection.delete({ where: { id: section.id } });
          await recompactSections(tx, section.courseId, section.position);
          await clearCourseMarkerIfIdle(tx, section.courseId, operationId);
        }
      } else {
        const lesson = await tx.lesson.findUnique({ where: { id: targetId } });
        if (lesson !== null) {
          await markLessonObjectsForDeletion(tx, [lesson.id]);
          await tx.mediaMapping.deleteMany({ where: { lessonId: lesson.id } });
          await tx.lesson.delete({ where: { id: lesson.id } });
          await recompactLessons(tx, lesson.sectionId, lesson.position);
          const parent = await tx.courseSection.findUnique({
            where: { id: lesson.sectionId },
            select: { courseId: true },
          });
          if (parent !== null) await clearCourseMarkerIfIdle(tx, parent.courseId, operationId);
        }
      }
      await tx.catalogDeletionOperation.update({
        where: { id: operationId },
        data: { status: 'COMPLETED', completedAt: new Date(), errorCategory: null },
      });
      await audit(tx, {
        actorUserId: fresh.requestedBy,
        action: 'DELETION_COMPLETED',
        entityType: targetType,
        entityId: targetId,
        metadata: { operationId },
      });
    }),
  );
  return true;
}
