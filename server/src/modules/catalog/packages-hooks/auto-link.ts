import type { Prisma, PrismaClient } from '@prisma/client';
import {
  COURSE_ELIGIBLE_SELECT,
  isCourseEligibleForTuple,
  tupleOfCourse,
} from '../packages-eligibility.js';
import { purgePackageEdgeCaches } from '../packages-public.js';
import {
  INLINE_FULFILL_BUDGET,
  INLINE_FULFILL_WALL_MS,
  SLOT_SWEEP_PAGE,
  type PackageHookTrigger,
} from './shared.js';
import { fulfillTuple, type FulfillTupleResult } from './presale-fulfill.js';
import { reconcileSlot } from './slot-reconcile.js';

/**
 * Post-commit hook after a course becomes PUBLISHED (or metadata changes into a new eligible tuple).
 * Binds matching unbound AUTO slots sequentially (page 20, composite keyset), then runs bounded inline fulfillment.
 * Caller MUST NOT hold `course:{id}` lock when invoking.
 */
export async function onCoursePublished(
  prisma: PrismaClient,
  courseId: string,
  opts: { trigger?: PackageHookTrigger; budget?: number; now?: Date } = {},
): Promise<{ boundPackages: string[]; fulfillment: FulfillTupleResult }> {
  const now = opts.now ?? new Date();
  const trigger = opts.trigger ?? 'publish';
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: COURSE_ELIGIBLE_SELECT,
  });
  const tuple = course ? tupleOfCourse(course) : null;
  if (!course || !tuple || !isCourseEligibleForTuple(course, tuple)) {
    return {
      boundPackages: [],
      fulfillment: { courseId: null, processed: 0, created: 0, covered: 0, skipped: 0, exhaustedBudget: false },
    };
  }

  const boundPackages: string[] = [];
  let cursor: { id: string; position: number } | null = null;
  while (true) {
    const keysetWhere: Prisma.PackageMemberWhereInput = cursor
      ? {
          OR: [
            { packageId: { gt: cursor.id } },
            { packageId: cursor.id, position: { gt: cursor.position } },
          ],
        }
      : {};
    const slots = await prisma.packageMember.findMany({
      where: {
        courseId: null,
        bindingMode: 'AUTO',
        teachingMonth: tuple.teachingMonth,
        package: {
          status: { not: 'ARCHIVED' },
          grade: tuple.grade,
          subjectId: tuple.subjectId,
          teacherId: tuple.teacherId,
          academicYear: tuple.academicYear,
          term: tuple.term,
        },
        ...keysetWhere,
      },
      select: { packageId: true, position: true },
      orderBy: [{ packageId: 'asc' }, { position: 'asc' }],
      take: SLOT_SWEEP_PAGE,
    });
    if (slots.length === 0) break;

    for (const s of slots) {
      cursor = { id: s.packageId, position: s.position };
      const res = await reconcileSlot(prisma, s.packageId, s.position, { trigger, now });
      if (res.changed) boundPackages.push(s.packageId);
    }
    if (slots.length < SLOT_SWEEP_PAGE) break;
  }

  if (boundPackages.length > 0) {
    await purgePackageEdgeCaches(boundPackages);
  }

  const fulfillment = await fulfillTuple(prisma, tuple, {
    trigger,
    budget: opts.budget ?? INLINE_FULFILL_BUDGET,
    deadlineMs: Date.now() + INLINE_FULFILL_WALL_MS,
    now,
  });
  return { boundPackages, fulfillment };
}

/**
 * Post-commit hook when a course is archived, marked for deletion, hard-deleted,
 * or has its tuple/courseKind drifted away from previously bound package slots.
 * Reconciles every PackageMember currently referencing `courseId` (pages of 20, composite keyset).
 */
export async function onCourseInvalidated(
  prisma: PrismaClient,
  courseId: string,
  opts: { trigger?: PackageHookTrigger; reason?: string; excludeCourseId?: string; now?: Date } = {},
): Promise<{ affectedPackages: string[] }> {
  const now = opts.now ?? new Date();
  const trigger = opts.trigger ?? 'archive';
  const affectedPackages: string[] = [];
  const seenPackages = new Set<string>();

  let cursor: { id: string; position: number } | null = null;
  while (true) {
    const keysetWhere: Prisma.PackageMemberWhereInput = cursor
      ? {
          OR: [
            { packageId: { gt: cursor.id } },
            { packageId: cursor.id, position: { gt: cursor.position } },
          ],
        }
      : {};
    const slots = await prisma.packageMember.findMany({
      where: {
        courseId,
        ...keysetWhere,
      },
      select: { packageId: true, position: true },
      orderBy: [{ packageId: 'asc' }, { position: 'asc' }],
      take: SLOT_SWEEP_PAGE,
    });
    if (slots.length === 0) break;

    for (const s of slots) {
      cursor = { id: s.packageId, position: s.position };
      const res = await reconcileSlot(prisma, s.packageId, s.position, {
        trigger,
        reason: opts.reason ?? trigger.toUpperCase(),
        excludeCourseId: opts.excludeCourseId,
        now,
      });
      if (res.changed && !seenPackages.has(s.packageId)) {
        seenPackages.add(s.packageId);
        affectedPackages.push(s.packageId);
      }
    }
    if (slots.length < SLOT_SWEEP_PAGE) break;
  }

  if (affectedPackages.length > 0) {
    await purgePackageEdgeCaches(affectedPackages);
  }
  return { affectedPackages };
}
