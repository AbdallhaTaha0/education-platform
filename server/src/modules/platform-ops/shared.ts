import { Prisma, type PrismaClient } from '@prisma/client';
import { ApiError } from '../identity/errors.js';
import {
  rateLimit,
  requireAdminPermission,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireSuperAdmin,
} from '../identity/middleware.js';
import type { AdminPermission } from '../identity/permissions.js';
import { chunkForIn } from '../../infra/d1-chunk.js';

export function adminReadFor(...perms: AdminPermission[]) {
  return [requireAuth, requireAdminPermission(...perms)];
}

export function adminWriteFor(...perms: AdminPermission[]) {
  return [
    requireOrigin,
    requireAuth,
    requireAdminPermission(...perms),
    requireSessionCsrf,
    rateLimit('admin-ops-write', { windowSec: 60, max: 60 }),
  ];
}

export const superAdminRead = [requireAuth, requireSuperAdmin];
export const superAdminWrite = [
  requireOrigin,
  requireAuth,
  requireSuperAdmin,
  requireSessionCsrf,
  rateLimit('admin-ops-write', { windowSec: 60, max: 60 }),
];

export const adminRead = adminReadFor('analytics.view');
export const adminWrite = adminWriteFor('analytics.view');
export const studentWrite = [requireOrigin, requireAuth, requireSessionCsrf];

export const ALLOWED_DISCOUNT_TYPES = new Set(['PERCENT', 'FIXED_PIASTRES', 'WALLET_CREDIT_PIASTRES']);
const ANNOUNCEMENT_SCHOOL_YEAR: Record<string, string> = {
  FIRST_SECONDARY: 'SECONDARY_1',
  SECOND_SECONDARY: 'SECONDARY_2',
  SECONDARY_1: 'SECONDARY_1',
  SECONDARY_2: 'SECONDARY_2',
};

export function mapAnnouncementSchoolYear(audience: string): string | null {
  return ANNOUNCEMENT_SCHOOL_YEAR[audience] ?? null;
}

/**
 * Reorder all sections of a course with snapshot + compensating rollback so a
 * mid-loop D1 write failure never leaves rows stuck at position >= 100001.
 */
export async function reorderCourseSectionsSafely(
  prisma: PrismaClient,
  courseId: string,
  ids: string[],
): Promise<void> {
  const existing = await prisma.courseSection.findMany({
    where: { courseId },
    select: { id: true, position: true },
  });
  const existingSet = new Set(existing.map((s) => s.id));
  if (existingSet.size !== ids.length || ids.some((id) => !existingSet.has(id))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'sectionIds must exactly match all sections in this course.');
  }
  await prisma.$executeRaw(
    Prisma.sql`UPDATE "CourseSection" SET position = position + 100000 WHERE "courseId" = ${courseId}`,
  );
  try {
    for (let i = 0; i < ids.length; i += 1) {
      await prisma.courseSection.updateMany({
        where: { id: ids[i]!, courseId },
        data: { position: i + 1 },
      });
    }
  } catch (err) {
    // Compensating rollback: shift already-reassigned rows (< 100000) into a
    // disjoint range (+200000) so UNIQUE(courseId, position) never collides
    // with untouched rows sitting at 100000 + origPos, then restore snapshot.
    try {
      await prisma.$executeRaw(
        Prisma.sql`UPDATE "CourseSection" SET position = position + 200000 WHERE "courseId" = ${courseId} AND position < 100000`,
      );
      for (const prev of existing) {
        await prisma.courseSection.updateMany({
          where: { id: prev.id, courseId },
          data: { position: prev.position },
        });
      }
    } catch {
      // Best-effort rollback; always preserve and rethrow the original error.
    }
    throw err;
  }
}

/**
 * Reorder all lessons of a section with snapshot + compensating rollback so a
 * mid-loop D1 write failure never leaves rows stuck at position >= 100001.
 */
export async function reorderSectionLessonsSafely(
  prisma: PrismaClient,
  courseId: string,
  sectionId: string,
  ids: string[],
): Promise<void> {
  const section = await prisma.courseSection.findFirst({
    where: { id: sectionId, courseId },
    select: { id: true },
  });
  if (!section) {
    throw new ApiError(404, 'SECTION_NOT_FOUND', 'Section not found.');
  }
  const existing = await prisma.lesson.findMany({
    where: { sectionId },
    select: { id: true, position: true },
  });
  const existingSet = new Set(existing.map((l) => l.id));
  if (existingSet.size !== ids.length || ids.some((id) => !existingSet.has(id))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'lessonIds must exactly match all lessons in this section.');
  }
  await prisma.$executeRaw(
    Prisma.sql`UPDATE "Lesson" SET position = position + 100000 WHERE "sectionId" = ${sectionId}`,
  );
  try {
    for (let i = 0; i < ids.length; i += 1) {
      await prisma.lesson.updateMany({
        where: { id: ids[i]!, sectionId },
        data: { position: i + 1 },
      });
    }
  } catch (err) {
    // Compensating rollback: shift already-reassigned rows (< 100000) into a
    // disjoint range (+200000) so UNIQUE(sectionId, position) never collides
    // with untouched rows sitting at 100000 + origPos, then restore snapshot.
    try {
      await prisma.$executeRaw(
        Prisma.sql`UPDATE "Lesson" SET position = position + 200000 WHERE "sectionId" = ${sectionId} AND position < 100000`,
      );
      for (const prev of existing) {
        await prisma.lesson.updateMany({
          where: { id: prev.id, sectionId },
          data: { position: prev.position },
        });
      }
    } catch {
      // Best-effort rollback; always preserve and rethrow the original error.
    }
    throw err;
  }
}

export function actorId(req: Express.Request): string {
  const auth = (req as unknown as { auth?: { userId?: string } }).auth;
  if (!auth?.userId) throw new ApiError(401, 'TOKEN_MISSING', 'Authentication required.');
  return auth.userId;
}

export async function loadAuditActors(
  prisma: PrismaClient,
  actorIds: string[],
): Promise<Map<string, { id: string; displayName: string; email: string; role: string }>> {
  const actorMap = new Map<string, { id: string; displayName: string; email: string; role: string }>();
  if (actorIds.length === 0) return actorMap;
  for (const chunk of chunkForIn(actorIds)) {
    const actors = await prisma.user.findMany({
      where: { id: { in: chunk } },
      select: { id: true, displayName: true, email: true, role: true },
    });
    for (const actor of actors) {
      actorMap.set(actor.id, actor);
    }
  }
  return actorMap;
}
