import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { getLogger } from '../../logger.js';
import { NOTIFICATION_RETENTION_MS, materializeNotification } from '../notifications/store.js';
import { pushLiveSignal } from '../notifications/live-signal.js';
import { auditBestEffort } from './audit.js';
import {
  COURSE_ELIGIBLE_SELECT,
  effectiveSlotTuple,
  hasCompleteScope,
  isCourseEligibleForTuple,
  isSlotBindingValid,
  resolveCourseForTuple,
  slotTupleOf,
  tupleOfCourse,
  type SlotTuple,
} from './packages-eligibility.js';
import { purgePackageEdgeCaches } from './packages-public.js';

export type PackageHookTrigger = 'publish' | 'archive' | 'delete' | 'update' | 'unarchive' | 'cron' | 'save';

const SYSTEM_ACTOR = 'SYSTEM';
const SLOT_SWEEP_PAGE = 20;
const FULFILL_PAGE_SIZE = 25;
const INLINE_FULFILL_BUDGET = 200;
const INLINE_FULFILL_WALL_MS = 15_000;
const INCOMPLETE_PURCHASE_GRACE_MS = 15 * 60 * 1000;
const AUDIT_CHUNK_SIZE = 25;

const CURSOR_SLOT_SWEEP = 'pkg.slotSweep';
const CURSOR_FULFILL_SWEEP = 'pkg.fulfillSweep';

const CAIRO_END_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatCairoEndsAt(date: Date): string {
  return `${CAIRO_END_FORMATTER.format(date)} (Cairo)`;
}

export function deterministicPackageSubscriptionId(purchaseId: string, courseId: string): string {
  const hex = createHash('sha256').update(`pkg-sub:${purchaseId}:${courseId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function isUniqueError(err: unknown): boolean {
  const rec = err as { code?: unknown; message?: unknown } | null;
  const msg = typeof rec?.message === 'string' ? rec.message : '';
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
    rec?.code === 'P2002' ||
    msg.includes('UNIQUE constraint failed')
  );
}

function isAnonymizedUser(user: {
  disabledAt: Date | null;
  disabledReason: string | null;
  email: string;
}): boolean {
  return (
    user.disabledAt !== null &&
    (user.disabledReason === 'anonymized' || user.email.endsWith('@anonymized.invalid'))
  );
}

async function emitPackageUnlockNotification(
  prisma: PrismaClient,
  input: {
    purchaseId: string;
    position: number;
    studentId: string;
    courseId: string;
    titleAr: string;
    titleEn: string;
    endsAt: Date;
    now: Date;
  },
): Promise<void> {
  const eventKey = `pkgslot:${input.purchaseId}:${input.position}`;
  const endsAtCairo = formatCairoEndsAt(input.endsAt);
  let eventId: string | null = null;
  try {
    const created = await prisma.notificationEvent.create({
      data: {
        eventKey,
        type: 'SUBSCRIPTION_GRANTED',
        courseId: input.courseId,
        customTitleAr: 'تم فتح كورس ضمن باقتك',
        customTitleEn: 'Package course unlocked',
        customBodyAr: `تم فتح كورس «${input.titleAr}» ضمن باقتك. يمكنك البدء الآن حتى ${endsAtCairo}.`,
        customBodyEn: `"${input.titleEn}" from your package is now unlocked. Start now - access ends ${endsAtCairo}.`,
        recordedAt: input.now,
        occurredAt: input.now,
        expiresAt: new Date(input.now.getTime() + NOTIFICATION_RETENTION_MS),
        nextAttemptAt: input.now,
        audience: { create: { recipientId: input.studentId } },
      },
      select: { id: true },
    });
    eventId = created.id;
  } catch (err) {
    if (isUniqueError(err)) return;
    getLogger().warn({ err, eventKey }, 'package_unlock_notification_create_failed');
    return;
  }
  if (!eventId) return;
  try {
    await materializeNotification(prisma, eventId, input.studentId, () => input.now.getTime());
    await prisma.notificationEvent.update({
      where: { id: eventId },
      data: { deliveryStatus: 'COMPLETED' },
    });
    const delivered = await pushLiveSignal(input.studentId);
    if (delivered) {
      await prisma.$executeRaw`
        UPDATE "NotificationInboxState"
        SET "deliveredRevision" = "revision"
        WHERE "userId" = ${input.studentId} AND "deliveredRevision" < "revision"
      `.catch((err) => {
        getLogger().warn({ err, studentId: input.studentId }, 'notification_delivered_revision_update_failed');
      });
    }
  } catch (err) {
    // Scheduled notification delivery pass remains the durable fallback.
    getLogger().warn({ err, eventId, studentId: input.studentId }, 'package_unlock_notification_deliver_failed');
  }
}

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

export interface FulfillItemOutcome {
  itemKey: string;
  studentId: string;
  courseId: string;
  created: boolean;
  covered: boolean;
  skipped: boolean;
  skipReason?: 'EXPIRED' | 'DISABLED' | 'ANONYMIZED' | 'INCOMPLETE' | 'INELIGIBLE' | 'DIFFERENT_COURSE';
}

/**
 * Grant a single bound or unbound PackagePurchaseItem under the canonical 2-key lock
 * `['sub:{studentId}:{courseId}', 'user:{studentId}']` (ADR-0002 v1.1 §2.3).
 * Closes the anonymizeStudent TOCTOU window without ever locking wallet:* or other buyers.
 */
export async function fulfillItem(
  prisma: PrismaClient,
  purchaseId: string,
  position: number,
  candidateCourseId: string,
  opts: {
    trigger: PackageHookTrigger;
    startsAt?: Date;
    now?: Date;
    emitNotification?: boolean;
  },
): Promise<FulfillItemOutcome | null> {
  const now = opts.now ?? new Date();
  const itemKey = `${purchaseId}:${position}`;

  // Look up studentId pre-lock to build the canonical 2-key lock set.
  const purchaseMeta = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, studentId: true, completedAt: true },
  });
  if (!purchaseMeta || purchaseMeta.completedAt === null) {
    return null;
  }
  const studentId = purchaseMeta.studentId;

  return withEntityLocks([`sub:${studentId}:${candidateCourseId}`, `user:${studentId}`], async () => {
    const [item, purchase, user] = await Promise.all([
      prisma.packagePurchaseItem.findUnique({
        where: { purchaseId_position: { purchaseId, position } },
      }),
      prisma.packagePurchase.findUnique({
        where: { id: purchaseId },
        select: { id: true, studentId: true, endsAt: true, completedAt: true },
      }),
      prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, disabledAt: true, disabledReason: true, email: true },
      }),
    ]);
    if (!item || !purchase || purchase.completedAt === null) {
      return {
        itemKey,
        studentId,
        courseId: candidateCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: 'INCOMPLETE' as const,
      };
    }
    if (item.fulfilledAt !== null) {
      return {
        itemKey,
        studentId,
        courseId: item.courseId ?? candidateCourseId,
        created: false,
        covered: false,
        skipped: false,
      };
    }

    // Check terminal skip: expired purchase.
    if (purchase.endsAt <= now) {
      if (item.skipReason !== 'EXPIRED') {
        await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId, position, fulfilledAt: null, skipReason: null },
          data: { skipReason: 'EXPIRED' },
        });
        await auditBestEffort(prisma, {
          actorUserId: SYSTEM_ACTOR,
          action: 'PACKAGE_PRESALE_SKIPPED',
          entityType: 'PackagePurchaseItem',
          entityId: itemKey,
          metadata: { trigger: opts.trigger, purchaseId, studentId, reason: 'EXPIRED' },
        });
      }
      return {
        itemKey,
        studentId,
        courseId: candidateCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: 'EXPIRED' as const,
      };
    }

    // Check buyer account state (real User fields).
    if (!user || user.disabledAt !== null) {
      const terminal = !user || isAnonymizedUser(user);
      const reason: 'ANONYMIZED' | 'DISABLED' = terminal ? 'ANONYMIZED' : 'DISABLED';
      if (terminal && item.skipReason !== 'ANONYMIZED') {
        await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId, position, fulfilledAt: null },
          data: { skipReason: 'ANONYMIZED' },
        });
      }
      await auditBestEffort(prisma, {
        actorUserId: SYSTEM_ACTOR,
        action: 'PACKAGE_PRESALE_SKIPPED',
        entityType: 'PackagePurchaseItem',
        entityId: itemKey,
        metadata: { trigger: opts.trigger, purchaseId, studentId, reason },
      });
      return {
        itemKey,
        studentId,
        courseId: candidateCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: reason,
      };
    }

    const itemTuple = slotTupleOf(
      {
        grade: item.grade,
        subjectId: item.subjectId,
        teacherId: item.teacherId,
        academicYear: item.academicYear,
        term: item.term,
      },
      item.teachingMonth,
    );

    // Load candidate course and verify full ELIGIBLE predicate against the immutable snapshot tuple.
    const targetCourseId = item.courseId ?? candidateCourseId;
    const course = await prisma.course.findUnique({
      where: { id: targetCourseId },
      select: COURSE_ELIGIBLE_SELECT,
    });
    // SEC-MIN-04: fail closed if snapshot tuple is incomplete (never skip non-tuple ELIGIBLE flags).
    const eligible = itemTuple ? isCourseEligibleForTuple(course, itemTuple) : false;

    let boundNow = false;
    if (item.courseId === null) {
      if (!eligible || !course) {
        return {
          itemKey,
          studentId,
          courseId: candidateCourseId,
          created: false,
          covered: false,
          skipped: true,
          skipReason: 'INELIGIBLE' as const,
        };
      }
      const cas = await prisma.packagePurchaseItem.updateMany({
        where: { purchaseId, position, courseId: null, skipReason: null },
        data: {
          courseId: course.id,
          titleAr: course.titleAr,
          titleEn: course.titleEn,
        },
      });
      if (cas.count === 0) {
        const reread = await prisma.packagePurchaseItem.findUnique({
          where: { purchaseId_position: { purchaseId, position } },
          select: { courseId: true, fulfilledAt: true },
        });
        if (!reread || reread.fulfilledAt !== null) {
          return { itemKey, studentId, courseId: targetCourseId, created: false, covered: false, skipped: false };
        }
        if (reread.courseId !== course.id) {
          return {
            itemKey,
            studentId,
            courseId: reread.courseId ?? candidateCourseId,
            created: false,
            covered: false,
            skipped: true,
            skipReason: 'DIFFERENT_COURSE' as const,
          };
        }
      } else {
        boundNow = true;
      }
    }

    // Re-check eligibility after CAS binding; roll back unbound item if course drifted/archived mid-flight.
    const freshCourse = await prisma.course.findUnique({
      where: { id: targetCourseId },
      select: COURSE_ELIGIBLE_SELECT,
    });
    const stillEligible = itemTuple ? isCourseEligibleForTuple(freshCourse, itemTuple) : false;
    if (!stillEligible || !freshCourse) {
      if (boundNow) {
        await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId, position, courseId: targetCourseId, fulfilledAt: null },
          data: { courseId: null, titleAr: null, titleEn: null },
        });
      }
      return {
        itemKey,
        studentId,
        courseId: targetCourseId,
        created: false,
        covered: false,
        skipped: true,
        skipReason: 'INELIGIBLE' as const,
      };
    }

    // Check if student already has an active non-revoked grant covering through purchase.endsAt (AC-21).
    const existingActive = await prisma.subscription.findFirst({
      where: {
        studentId,
        courseId: freshCourse.id,
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gte: purchase.endsAt } }],
      },
      select: { id: true },
    });

    // Also guard against reviving an already-inserted (possibly revoked) subscription for the same (purchaseId, courseId).
    const existingForPurchase = await prisma.subscription.findUnique({
      where: { packagePurchaseId_courseId: { packagePurchaseId: purchaseId, courseId: freshCourse.id } },
      select: { id: true },
    });

    let created = false;
    let covered = false;
    if (existingForPurchase) {
      covered = true;
    } else if (existingActive) {
      covered = true;
    } else {
      const subId = deterministicPackageSubscriptionId(purchaseId, freshCourse.id);
      try {
        await prisma.subscription.create({
          data: {
            id: subId,
            studentId,
            courseId: freshCourse.id,
            packagePurchaseId: purchaseId,
            startsAt: opts.startsAt ?? now,
            expiresAt: purchase.endsAt,
          },
        });
        created = true;
      } catch (err) {
        if (isUniqueError(err)) {
          covered = true;
        } else {
          throw err;
        }
      }
    }

    await prisma.packagePurchaseItem.updateMany({
      where: { purchaseId, position, fulfilledAt: null },
      data: { fulfilledAt: now },
    });

    if (created && opts.emitNotification !== false) {
      await emitPackageUnlockNotification(prisma, {
        purchaseId,
        position,
        studentId,
        courseId: freshCourse.id,
        titleAr: freshCourse.titleAr,
        titleEn: freshCourse.titleEn,
        endsAt: purchase.endsAt,
        now,
      });
    }

    return {
      itemKey,
      studentId,
      courseId: freshCourse.id,
      created,
      covered,
      skipped: false,
    };
  });
}

async function flushFulfillAuditChunk(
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

function parseCompositeCursor(raw: string | null): { id: string; position: number } | null {
  if (!raw) return null;
  const idx = raw.lastIndexOf(':');
  if (idx <= 0) return null;
  const id = raw.slice(0, idx);
  const pos = Number(raw.slice(idx + 1));
  if (!id || !Number.isInteger(pos) || pos < 0) return null;
  return { id, position: pos };
}

function formatCompositeCursor(id: string, position: number): string {
  return `${id}:${position}`;
}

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

async function readCursor(prisma: PrismaClient, key: string): Promise<string | null> {
  const row = await prisma.reconcileState.findUnique({ where: { key }, select: { value: true } });
  return row?.value ?? null;
}

async function writeCursor(prisma: PrismaClient, key: string, value: string | null): Promise<void> {
  if (value === null) {
    await prisma.reconcileState.deleteMany({ where: { key } }).catch((err) => {
      getLogger().warn({ err, key }, 'reconcile_cursor_delete_failed');
    });
    return;
  }
  await prisma.reconcileState.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

/**
 * Canonical SQL probe fragment shared between worker.ts and hasPendingPackageReconcileWork (CR-07).
 * Includes scopeException legacy* tuple matching, bound-course tuple drift detection,
 * and excludes temporarily frozen buyers from the bound-unfulfilled probe (CR-02).
 */
export function packageReconcileProbeSql(now: Date, incompleteCutoff: Date): Prisma.Sql {
  return Prisma.sql`
    EXISTS(
      SELECT 1 FROM "PackageMember" pm
      JOIN "CoursePackage" cp ON cp."id" = pm."packageId"
      LEFT JOIN "Course" c ON c."id" = pm."courseId"
      WHERE cp."status" != 'ARCHIVED'
        AND (
          (pm."courseId" IS NULL AND pm."bindingMode" = 'MANUAL')
          OR (
            pm."courseId" IS NULL AND pm."bindingMode" = 'AUTO'
            AND EXISTS(
              SELECT 1 FROM "Course" c2
              WHERE c2."courseKind" = 'MONTHLY_EXPLANATION'
                AND c2."status" = 'PUBLISHED'
                AND c2."historical" = 0
                AND c2."revisionOwnerId" IS NULL
                AND c2."archivedAt" IS NULL
                AND c2."deletionRequestedAt" IS NULL
                AND c2."grade" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyGrade" ELSE cp."grade" END
                AND c2."subjectId" = CASE WHEN pm."scopeException" = 1 THEN pm."legacySubjectId" ELSE cp."subjectId" END
                AND c2."teacherId" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyTeacherId" ELSE cp."teacherId" END
                AND c2."academicYear" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyAcademicYear" ELSE cp."academicYear" END
                AND c2."term" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyTerm" ELSE cp."term" END
                AND c2."teachingMonth" = pm."teachingMonth"
            )
          )
          OR (
            pm."courseId" IS NOT NULL AND (
              c."id" IS NULL
              OR c."courseKind" != 'MONTHLY_EXPLANATION'
              OR c."status" != 'PUBLISHED'
              OR c."historical" != 0
              OR c."revisionOwnerId" IS NOT NULL
              OR c."archivedAt" IS NOT NULL
              OR c."deletionRequestedAt" IS NOT NULL
              OR c."grade" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyGrade" ELSE cp."grade" END
              OR c."subjectId" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacySubjectId" ELSE cp."subjectId" END
              OR c."teacherId" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyTeacherId" ELSE cp."teacherId" END
              OR c."academicYear" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyAcademicYear" ELSE cp."academicYear" END
              OR c."term" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyTerm" ELSE cp."term" END
              OR c."teachingMonth" IS NOT pm."teachingMonth"
            )
          )
        )
      LIMIT 1
    ) AS hasUnboundOrStalePkgSlot,
    EXISTS(
      SELECT 1 FROM "PackagePurchaseItem" ppi
      JOIN "PackagePurchase" pp ON pp."id" = ppi."purchaseId"
      WHERE pp."completedAt" IS NOT NULL
        AND ppi."skipReason" IS NULL
        AND (
          (
            ppi."courseId" IS NOT NULL
            AND ppi."fulfilledAt" IS NULL
            AND EXISTS(
              SELECT 1 FROM "User" u2
              WHERE u2."id" = pp."studentId"
                AND (
                  u2."disabledAt" IS NULL
                  OR pp."endsAt" <= ${now}
                  OR u2."disabledReason" = 'anonymized'
                  OR u2."email" LIKE '%@anonymized.invalid'
                )
            )
          )
          OR (
            ppi."courseId" IS NULL AND (
              pp."endsAt" <= ${now}
              OR EXISTS(
                SELECT 1 FROM "User" u
                WHERE u."id" = pp."studentId"
                  AND u."disabledAt" IS NOT NULL
                  AND (u."disabledReason" = 'anonymized' OR u."email" LIKE '%@anonymized.invalid')
              )
              OR EXISTS(
                SELECT 1 FROM "Course" c3
                WHERE c3."courseKind" = 'MONTHLY_EXPLANATION'
                  AND c3."status" = 'PUBLISHED'
                  AND c3."historical" = 0
                  AND c3."revisionOwnerId" IS NULL
                  AND c3."archivedAt" IS NULL
                  AND c3."deletionRequestedAt" IS NULL
                  AND c3."grade" = ppi."grade"
                  AND c3."subjectId" = ppi."subjectId"
                  AND c3."teacherId" = ppi."teacherId"
                  AND c3."academicYear" = ppi."academicYear"
                  AND c3."term" = ppi."term"
                  AND c3."teachingMonth" = ppi."teachingMonth"
              )
            )
          )
        )
      LIMIT 1
    ) AS hasPendingPkgFulfillment,
    EXISTS(
      SELECT 1 FROM "PackagePurchase"
      WHERE "completedAt" IS NULL AND "createdAt" < ${incompleteCutoff}
      LIMIT 1
    ) AS hasIncompletePkgPurchase
  `;
}

/**
 * Single D1 EXISTS(...) probe flags for the worker.ts 15-minute cost guard.
 * Zero DO calls occur when all three flags are 0.
 */
export async function hasPendingPackageReconcileWork(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<{
  hasUnboundOrStalePkgSlot: boolean;
  hasPendingPkgFulfillment: boolean;
  hasIncompletePkgPurchase: boolean;
}> {
  const incompleteCutoff = new Date(now.getTime() - INCOMPLETE_PURCHASE_GRACE_MS);
  const [row] = await prisma.$queryRaw<
    Array<{
      hasUnboundOrStalePkgSlot: number | bigint;
      hasPendingPkgFulfillment: number | bigint;
      hasIncompletePkgPurchase: number | bigint;
    }>
  >(Prisma.sql`SELECT ${packageReconcileProbeSql(now, incompleteCutoff)}`);
  return {
    hasUnboundOrStalePkgSlot: Number(row?.hasUnboundOrStalePkgSlot ?? 0) > 0,
    hasPendingPkgFulfillment: Number(row?.hasPendingPkgFulfillment ?? 0) > 0,
    hasIncompletePkgPurchase: Number(row?.hasIncompletePkgPurchase ?? 0) > 0,
  };
}

export interface ReconcilePackagesSummary {
  slotsReconciled: number;
  itemsFulfilled: number;
  itemsSkipped: number;
  incompleteCompleted: number;
  incompleteVoided: number;
}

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

    // 2b. Mark terminally skipped items (EXPIRED or ANONYMIZED, bound OR unbound) so cron never re-scans them.
    // Audit only when CAS count > 0 (SEC-MIN-03).
    if (!signal.aborted && Date.now() < deadlineMs) {
      const expiredItems = await prisma.packagePurchaseItem.findMany({
        where: {
          fulfilledAt: null,
          skipReason: null,
          purchase: { completedAt: { not: null }, endsAt: { lte: now } },
        },
        select: { purchaseId: true, position: true, purchase: { select: { studentId: true } } },
        take: FULFILL_PAGE_SIZE,
      });
      for (const item of expiredItems) {
        if (signal.aborted || Date.now() >= deadlineMs) break;
        const cas = await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId: item.purchaseId, position: item.position, fulfilledAt: null, skipReason: null },
          data: { skipReason: 'EXPIRED' },
        });
        if (cas.count === 0) continue;
        await auditBestEffort(prisma, {
          actorUserId: SYSTEM_ACTOR,
          action: 'PACKAGE_PRESALE_SKIPPED',
          entityType: 'PackagePurchaseItem',
          entityId: `${item.purchaseId}:${item.position}`,
          metadata: {
            trigger: 'cron',
            purchaseId: item.purchaseId,
            studentId: item.purchase.studentId,
            reason: 'EXPIRED',
          },
        });
        summary.itemsSkipped += 1;
      }
    }

    if (!signal.aborted && Date.now() < deadlineMs) {
      const anonItems = await prisma.packagePurchaseItem.findMany({
        where: {
          fulfilledAt: null,
          skipReason: null,
          purchase: {
            completedAt: { not: null },
            endsAt: { gt: now },
            student: {
              disabledAt: { not: null },
              OR: [
                { disabledReason: 'anonymized' },
                { email: { endsWith: '@anonymized.invalid' } },
              ],
            },
          },
        },
        select: { purchaseId: true, position: true, purchase: { select: { studentId: true } } },
        take: FULFILL_PAGE_SIZE,
      });
      for (const item of anonItems) {
        if (signal.aborted || Date.now() >= deadlineMs) break;
        const cas = await prisma.packagePurchaseItem.updateMany({
          where: { purchaseId: item.purchaseId, position: item.position, fulfilledAt: null, skipReason: null },
          data: { skipReason: 'ANONYMIZED' },
        });
        if (cas.count === 0) continue;
        await auditBestEffort(prisma, {
          actorUserId: SYSTEM_ACTOR,
          action: 'PACKAGE_PRESALE_SKIPPED',
          entityType: 'PackagePurchaseItem',
          entityId: `${item.purchaseId}:${item.position}`,
          metadata: {
            trigger: 'cron',
            purchaseId: item.purchaseId,
            studentId: item.purchase.studentId,
            reason: 'ANONYMIZED',
          },
        });
        summary.itemsSkipped += 1;
      }
    }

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

    // 3. Incomplete-purchase sweep (older than 15 minutes; NEVER acquire coupon:* lock!)
    const incompleteCutoff = new Date(now.getTime() - INCOMPLETE_PURCHASE_GRACE_MS);
    const stalePurchases = await prisma.packagePurchase.findMany({
      where: { completedAt: null, createdAt: { lt: incompleteCutoff } },
      select: { id: true, packageId: true, studentId: true, pricePiastres: true },
      orderBy: { createdAt: 'asc' },
      take: FULFILL_PAGE_SIZE,
    });

    for (const stale of stalePurchases) {
      if (signal.aborted || Date.now() >= deadlineMs) break;
      await withEntityLocks([`package:${stale.packageId}`, `wallet:${stale.studentId}`], async () => {
        const fresh = await prisma.packagePurchase.findUnique({
          where: { id: stale.id },
          include: { items: { orderBy: { position: 'asc' } }, subscriptions: { select: { id: true } } },
        });
        if (!fresh || fresh.completedAt !== null) return;

        const [debitEntry, couponRedemption] = await Promise.all([
          prisma.walletLedgerEntry.findUnique({
            where: { refType_refId: { refType: 'PACKAGE_PURCHASE', refId: fresh.id } },
            select: { id: true },
          }),
          prisma.couponRedemption.findFirst({
            where: { purchaseId: fresh.id },
            select: { id: true, couponId: true },
          }),
        ]);

        // Prevent 100%-coupon burn AND never delete a debited purchase.
        const committed =
          Boolean(debitEntry) || (fresh.pricePiastres === 0 && Boolean(couponRedemption));

        if (committed) {
          if (fresh.items.length < 3) {
            const pkg = await prisma.coursePackage.findUnique({
              where: { id: fresh.packageId },
              include: {
                subject: { select: { nameAr: true, nameEn: true } },
                teacher: { select: { nameAr: true, nameEn: true } },
                members: {
                  orderBy: { position: 'asc' },
                  include: { course: { select: COURSE_ELIGIBLE_SELECT } },
                },
              },
            });
            if (pkg && hasCompleteScope(pkg)) {
              const existingPositions = new Set(fresh.items.map((it) => it.position));
              for (const member of pkg.members) {
                if (existingPositions.has(member.position)) continue;
                const valid = isSlotBindingValid(pkg, member, member.course);
                const effTuple = effectiveSlotTuple(pkg, member);
                try {
                  await prisma.packagePurchaseItem.create({
                    data: {
                      purchaseId: fresh.id,
                      position: member.position,
                      courseId: valid && member.course ? member.course.id : null,
                      titleAr: valid && member.course ? member.course.titleAr : null,
                      titleEn: valid && member.course ? member.course.titleEn : null,
                      grade: effTuple?.grade ?? pkg.grade,
                      subjectId: effTuple?.subjectId ?? pkg.subjectId,
                      subjectNameAr: pkg.subject?.nameAr ?? null,
                      subjectNameEn: pkg.subject?.nameEn ?? null,
                      teacherId: effTuple?.teacherId ?? pkg.teacherId,
                      teacherNameAr: pkg.teacher?.nameAr ?? null,
                      teacherNameEn: pkg.teacher?.nameEn ?? null,
                      academicYear: effTuple?.academicYear ?? pkg.academicYear,
                      term: effTuple?.term ?? pkg.term,
                      teachingMonth: member.teachingMonth,
                    },
                  });
                } catch (err) {
                  // CR-04: ignore only duplicate-key (already inserted concurrently); abort completedAt otherwise.
                  if (!isUniqueError(err)) {
                    getLogger().error(
                      { err, purchaseId: fresh.id, position: member.position },
                      'incomplete_purchase_item_backfill_failed',
                    );
                    return;
                  }
                }
              }
            }
          }
          // CR-04: never stamp completedAt unless all 3 snapshot items are durably present.
          const itemCount = await prisma.packagePurchaseItem.count({ where: { purchaseId: fresh.id } });
          if (itemCount < 3) {
            getLogger().error(
              { purchaseId: fresh.id, itemCount },
              'incomplete_purchase_missing_items_abort_complete',
            );
            return;
          }
          await prisma.packagePurchase.updateMany({
            where: { id: fresh.id, completedAt: null },
            data: { completedAt: now },
          });
          summary.incompleteCompleted += 1;
          return;
        }

        // Unpaid, zero committed 100%-coupon redemption, zero subscriptions -> safe to void.
        if (fresh.subscriptions.length > 0) {
          await prisma.packagePurchase.updateMany({
            where: { id: fresh.id, completedAt: null },
            data: { completedAt: now },
          });
          summary.incompleteCompleted += 1;
          return;
        }
        // CR-04: do NOT delete PackagePurchase if cleaning its CouponRedemption fails (prevents coupon burn).
        if (couponRedemption) {
          try {
            await prisma.couponRedemption.deleteMany({ where: { id: couponRedemption.id } });
          } catch (err) {
            getLogger().error(
              { err, purchaseId: fresh.id, couponRedemptionId: couponRedemption.id },
              'incomplete_purchase_coupon_cleanup_failed',
            );
            return;
          }
        }
        await prisma.packagePurchaseItem.deleteMany({ where: { purchaseId: fresh.id } });
        await prisma.packagePurchase.deleteMany({ where: { id: fresh.id, completedAt: null } });
        summary.incompleteVoided += 1;
      });
    }
  });

  return summary;
}
