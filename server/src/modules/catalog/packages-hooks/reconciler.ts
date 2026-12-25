import type { Prisma, PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import {
  COURSE_ELIGIBLE_SELECT,
  isSlotBindingValid,
  slotTupleOf,
  type SlotTuple,
} from '../packages-eligibility.js';
import {
  CURSOR_FULFILL_SWEEP,
  CURSOR_SLOT_SWEEP,
  FULFILL_PAGE_SIZE,
  SLOT_SWEEP_PAGE,
  formatCompositeCursor,
  parseCompositeCursor,
  readCursor,
  writeCursor,
} from './shared.js';
import { flushFulfillAuditChunk, fulfillTuple } from './presale-fulfill.js';
import { fulfillItem, type FulfillItemOutcome } from './presale-item.js';
import { reconcileSlot } from './slot-reconcile.js';
import {
  sweepIncompletePurchases,
  sweepTerminalSkips,
  type ReconcilePackagesSummary,
} from './reconcile-sweeps.js';

export type { ReconcilePackagesSummary };

/**
 * Durable 15-minute cron reconciler (ADR-0002 v1.1 §2.3–§2.4).
 * Lock hierarchy invariant: acquires `cron:package-reconcile` outer lock, and inside it
 * ONLY strictly greater prefixes (`package:`, `sub:`, `user:`, `wallet:`).
 * MUST NEVER acquire `coupon:*` inside `cron:package-reconcile`.
 */
export async function reconcilePackages(
  prisma: PrismaClient,
  budgetMs = 20_000,
  now: Date = new Date(),
): Promise<ReconcilePackagesSummary> {
  const deadlineMs = Date.now() + budgetMs;
  const summary: ReconcilePackagesSummary = {
    slotsReconciled: 0,
    itemsFulfilled: 0,
    itemsSkipped: 0,
    incompleteCompleted: 0,
    incompleteVoided: 0,
  };

  await withEntityLocks(['cron:package-reconcile'], async (signal) => {
    // 1. Slot sweep (composite keyset cursor so page splits never skip sibling slots)
    let slotCursor = parseCompositeCursor(await readCursor(prisma, CURSOR_SLOT_SWEEP));
    let slotCursorExhausted = false;
    while (!signal.aborted && Date.now() < deadlineMs) {
      const keysetWhere: Prisma.PackageMemberWhereInput = slotCursor
        ? {
            OR: [
              { packageId: { gt: slotCursor.id } },
              { packageId: slotCursor.id, position: { gt: slotCursor.position } },
            ],
          }
        : {};
      const candidates = await prisma.packageMember.findMany({
        where: {
          package: { status: { not: 'ARCHIVED' } },
          ...keysetWhere,
        },
        include: {
          package: {
            select: {
              id: true,
              status: true,
              grade: true,
              subjectId: true,
              teacherId: true,
              academicYear: true,
              term: true,
            },
          },
          course: { select: COURSE_ELIGIBLE_SELECT },
        },
        orderBy: [{ packageId: 'asc' }, { position: 'asc' }],
        take: SLOT_SWEEP_PAGE,
      });
      if (candidates.length === 0) {
        slotCursorExhausted = true;
        break;
      }
      for (const s of candidates) {
        if (signal.aborted || Date.now() >= deadlineMs) break;
        slotCursor = { id: s.packageId, position: s.position };
        const needsReconcile =
          (s.courseId === null && s.bindingMode === 'MANUAL') ||
          (s.courseId === null && s.bindingMode === 'AUTO') ||
          (s.courseId !== null && !isSlotBindingValid(s.package, s, s.course));
        if (!needsReconcile) continue;
        const res = await reconcileSlot(prisma, s.packageId, s.position, {
          trigger: 'cron',
          reason: s.courseId === null ? 'UNBOUND_SWEEP' : 'STALE_SWEEP',
          now,
        });
        if (res.changed) summary.slotsReconciled += 1;
      }
      if (candidates.length < SLOT_SWEEP_PAGE) {
        slotCursorExhausted = true;
        break;
      }
    }
    await writeCursor(
      prisma,
      CURSOR_SLOT_SWEEP,
      slotCursorExhausted || !slotCursor ? null : formatCompositeCursor(slotCursor.id, slotCursor.position),
    );

    // 2a. Repair bound-but-unfulfilled items (composite keyset + excludes frozen buyers so Step 2a never loops or starves Steps 2b/2c/3)
    const auditByCourse = new Map<string, FulfillItemOutcome[]>();
    const flushByCourse = async () => {
      for (const [cid, list] of auditByCourse) {
        await flushFulfillAuditChunk(prisma, 'cron', cid, list);
      }
      auditByCourse.clear();
    };

    let boundCursor: { id: string; position: number } | null = null;
    while (!signal.aborted && Date.now() < deadlineMs) {
      const keysetWhere: Prisma.PackagePurchaseItemWhereInput = boundCursor
        ? {
            OR: [
              { purchaseId: { gt: boundCursor.id } },
              { purchaseId: boundCursor.id, position: { gt: boundCursor.position } },
            ],
          }
        : {};
      const boundUnfulfilled = await prisma.packagePurchaseItem.findMany({
        where: {
          courseId: { not: null },
          fulfilledAt: null,
          skipReason: null,
          purchase: {
            completedAt: { not: null },
            student: { disabledAt: null },
          },
          ...keysetWhere,
        },
        select: { purchaseId: true, position: true, courseId: true },
        orderBy: [{ purchaseId: 'asc' }, { position: 'asc' }],
        take: FULFILL_PAGE_SIZE,
      });
      if (boundUnfulfilled.length === 0) break;
      for (const item of boundUnfulfilled) {
        if (signal.aborted || Date.now() >= deadlineMs) break;
        boundCursor = { id: item.purchaseId, position: item.position };
        if (!item.courseId) continue;
        const outcome = await fulfillItem(prisma, item.purchaseId, item.position, item.courseId, {
          trigger: 'cron',
          now,
          emitNotification: true,
        });
        if (!outcome) continue;
        if (outcome.created) summary.itemsFulfilled += 1;
        if (outcome.skipped) summary.itemsSkipped += 1;
        if (outcome.created || outcome.covered) {
          const arr = auditByCourse.get(outcome.courseId) ?? [];
          arr.push(outcome);
          auditByCourse.set(outcome.courseId, arr);
        }
      }
      if (boundUnfulfilled.length < FULFILL_PAGE_SIZE) break;
    }
    await flushByCourse();

    // 2b. Mark terminally skipped items (EXPIRED or ANONYMIZED)
    await sweepTerminalSkips(prisma, signal, deadlineMs, now, summary);

    // 2c. Fulfill unbound pending items grouped by tuple (composite cursor; do NOT advance past exhausted tuple)
    let fulfillCursor = parseCompositeCursor(await readCursor(prisma, CURSOR_FULFILL_SWEEP));
    let fulfillExhausted = false;
    if (!signal.aborted && Date.now() < deadlineMs) {
      const keysetWhere: Prisma.PackagePurchaseItemWhereInput = fulfillCursor
        ? {
            OR: [
              { purchaseId: { gt: fulfillCursor.id } },
              { purchaseId: fulfillCursor.id, position: { gt: fulfillCursor.position } },
            ],
          }
        : {};
      const pendingItems = await prisma.packagePurchaseItem.findMany({
        where: {
          courseId: null,
          skipReason: null,
          purchase: {
            completedAt: { not: null },
            endsAt: { gt: now },
            student: { disabledAt: null },
          },
          ...keysetWhere,
        },
        select: {
          purchaseId: true,
          position: true,
          grade: true,
          subjectId: true,
          teacherId: true,
          academicYear: true,
          term: true,
          teachingMonth: true,
        },
        orderBy: [{ purchaseId: 'asc' }, { position: 'asc' }],
        take: FULFILL_PAGE_SIZE,
      });

      const seenTuples = new Set<string>();
      const tuples: SlotTuple[] = [];
      let lastCursor: { id: string; position: number } | null = null;
      for (const row of pendingItems) {
        lastCursor = { id: row.purchaseId, position: row.position };
        const tuple = slotTupleOf(row, row.teachingMonth);
        if (!tuple) continue;
        const key = `${tuple.grade}|${tuple.subjectId}|${tuple.teacherId}|${tuple.academicYear}|${tuple.term}|${tuple.teachingMonth}`;
        if (!seenTuples.has(key)) {
          seenTuples.add(key);
          tuples.push(tuple);
        }
      }
      let tupleStoppedEarly = false;
      for (const tuple of tuples) {
        if (signal.aborted || Date.now() >= deadlineMs) {
          tupleStoppedEarly = true;
          break;
        }
        const res = await fulfillTuple(prisma, tuple, {
          trigger: 'cron',
          budget: FULFILL_PAGE_SIZE,
          deadlineMs,
          now,
        });
        summary.itemsFulfilled += res.created;
        summary.itemsSkipped += res.skipped;
        if (res.exhaustedBudget) {
          tupleStoppedEarly = true;
          break;
        }
      }
      if (!tupleStoppedEarly) {
        if (pendingItems.length < FULFILL_PAGE_SIZE) {
          fulfillExhausted = true;
          fulfillCursor = null;
        } else {
          fulfillCursor = lastCursor;
        }
      }
      await writeCursor(
        prisma,
        CURSOR_FULFILL_SWEEP,
        fulfillExhausted || !fulfillCursor
          ? null
          : formatCompositeCursor(fulfillCursor.id, fulfillCursor.position),
      );
    }

    // 3. Incomplete-purchase sweep
    await sweepIncompletePurchases(prisma, signal, deadlineMs, now, summary);
  });

  return summary;
}
