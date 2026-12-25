import type { Prisma, PrismaClient } from '@prisma/client';
import { auditBestEffort } from '../audit.js';
import {
  COURSE_ELIGIBLE_SELECT,
  isCourseEligibleForTuple,
  resolveCourseForTuple,
  tupleOfCourse,
  type SlotTuple,
} from '../packages-eligibility.js';
import {
  AUDIT_CHUNK_SIZE,
  FULFILL_PAGE_SIZE,
  INLINE_FULFILL_BUDGET,
  INLINE_FULFILL_WALL_MS,
  SYSTEM_ACTOR,
  type PackageHookTrigger,
} from './shared.js';
import { fulfillItem, type FulfillItemOutcome } from './presale-item.js';

export async function flushFulfillAuditChunk(
  prisma: PrismaClient,
  trigger: PackageHookTrigger,
  courseId: string,
  outcomes: FulfillItemOutcome[],
): Promise<void> {
  if (outcomes.length === 0) return;
  for (let i = 0; i < outcomes.length; i += AUDIT_CHUNK_SIZE) {
    const chunk = outcomes.slice(i, i + AUDIT_CHUNK_SIZE);
    const createdCount = chunk.filter((o) => o.created).length;
    const coveredCount = chunk.filter((o) => o.covered).length;
    if (createdCount === 0 && coveredCount === 0) continue;
    await auditBestEffort(prisma, {
      actorUserId: SYSTEM_ACTOR,
      action: 'PACKAGE_PRESALE_FULFILLED',
      entityType: 'Course',
      entityId: courseId,
      metadata: {
        trigger,
        courseId,
        itemKeys: chunk.map((o) => o.itemKey),
        studentIds: [...new Set(chunk.map((o) => o.studentId))],
        createdCount,
        coveredCount,
      },
    });
  }
}

export interface FulfillTupleResult {
  courseId: string | null;
  processed: number;
  created: number;
  covered: number;
  skipped: number;
  exhaustedBudget: boolean;
}

/**
 * Fulfill pending presale items matching one immutable 6-field tuple.
 * Paginates in keyset batches of 25 up to `budget` items or `deadlineMs`.
 */
export async function fulfillTuple(
  prisma: PrismaClient,
  tuple: SlotTuple,
  opts: {
    trigger: PackageHookTrigger;
    budget?: number;
    deadlineMs?: number;
    now?: Date;
  },
): Promise<FulfillTupleResult> {
  const now = opts.now ?? new Date();
  const budget = opts.budget ?? INLINE_FULFILL_BUDGET;
  const deadlineMs = opts.deadlineMs ?? Date.now() + INLINE_FULFILL_WALL_MS;
  const winner = await resolveCourseForTuple(prisma, tuple);
  if (!winner) {
    return { courseId: null, processed: 0, created: 0, covered: 0, skipped: 0, exhaustedBudget: false };
  }

  let cursorPurchaseId: string | null = null;
  let cursorPosition: number | null = null;
  let processed = 0;
  let created = 0;
  let covered = 0;
  let skipped = 0;
  const auditBuffer: FulfillItemOutcome[] = [];

  while (processed < budget && Date.now() < deadlineMs) {
    const remaining = Math.min(FULFILL_PAGE_SIZE, budget - processed);
    const keysetWhere: Prisma.PackagePurchaseItemWhereInput =
      cursorPurchaseId !== null && cursorPosition !== null
        ? {
            OR: [
              { purchaseId: { gt: cursorPurchaseId } },
              { purchaseId: cursorPurchaseId, position: { gt: cursorPosition } },
            ],
          }
        : {};
    const candidates = await prisma.packagePurchaseItem.findMany({
      where: {
        courseId: null,
        skipReason: null,
        grade: tuple.grade,
        subjectId: tuple.subjectId,
        teacherId: tuple.teacherId,
        academicYear: tuple.academicYear,
        term: tuple.term,
        teachingMonth: tuple.teachingMonth,
        purchase: {
          completedAt: { not: null },
          endsAt: { gt: now },
          student: { disabledAt: null },
        },
        ...keysetWhere,
      },
      select: { purchaseId: true, position: true },
      orderBy: [{ purchaseId: 'asc' }, { position: 'asc' }],
      take: remaining,
    });
    if (candidates.length === 0) break;

    for (const row of candidates) {
      if (processed >= budget || Date.now() >= deadlineMs) break;
      cursorPurchaseId = row.purchaseId;
      cursorPosition = row.position;
      const outcome = await fulfillItem(prisma, row.purchaseId, row.position, winner.id, {
        trigger: opts.trigger,
        now,
        emitNotification: true,
      });
      processed += 1;
      if (!outcome) continue;
      if (outcome.created) created += 1;
      if (outcome.covered) covered += 1;
      if (outcome.skipped) skipped += 1;
      if (outcome.created || outcome.covered) {
        auditBuffer.push(outcome);
      }
      if (auditBuffer.length >= AUDIT_CHUNK_SIZE) {
        await flushFulfillAuditChunk(prisma, opts.trigger, winner.id, auditBuffer.splice(0, AUDIT_CHUNK_SIZE));
      }
    }

    if (candidates.length < remaining) break;
  }

  if (auditBuffer.length > 0) {
    await flushFulfillAuditChunk(prisma, opts.trigger, winner.id, auditBuffer);
  }

  return {
    courseId: winner.id,
    processed,
    created,
    covered,
    skipped,
    exhaustedBudget: processed >= budget || Date.now() >= deadlineMs,
  };
}

/** Bounded inline fulfillment for a freshly published course (page 25, max 200 items, 15s). */
export async function fulfillPendingPackageItemsForCourse(
  prisma: PrismaClient,
  courseId: string,
  opts: { trigger?: PackageHookTrigger; budget?: number; deadlineMs?: number; now?: Date } = {},
): Promise<FulfillTupleResult> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: COURSE_ELIGIBLE_SELECT,
  });
  const tuple = course ? tupleOfCourse(course) : null;
  if (!course || !tuple || !isCourseEligibleForTuple(course, tuple)) {
    return { courseId: null, processed: 0, created: 0, covered: 0, skipped: 0, exhaustedBudget: false };
  }
  return fulfillTuple(prisma, tuple, {
    trigger: opts.trigger ?? 'publish',
    budget: opts.budget ?? INLINE_FULFILL_BUDGET,
    deadlineMs: opts.deadlineMs ?? Date.now() + INLINE_FULFILL_WALL_MS,
    now: opts.now,
  });
}
