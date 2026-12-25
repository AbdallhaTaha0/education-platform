import type { DrmClient } from '../../catalog/drmClient.js';
import { getLogger } from '../../../logger.js';
import { audit } from '../../catalog/audit.js';
import {
  DEVICE_RELEASE_INTENT_ACTION,
  DEVICE_RELEASE_OUTCOME_ACTION,
  DEVICE_RELEASE_REFUSED_ACTION,
  intentReferenceOf,
  withStudentLock,
  type Db,
  type ReleaseEvidence,
  type ReleaseIntent,
  type SweepResult,
} from './shared.js';

/** Pending intent: REQUESTED without a later terminal outcome. */
export async function findPendingReleaseIntent(
  prisma: Db,
  studentId: string,
  reference: string,
): Promise<ReleaseIntent | null> {
  const intent = await prisma.auditEvent.findFirst({
    where: {
      action: DEVICE_RELEASE_INTENT_ACTION,
      entityId: studentId,
      metadata: { path: '$.deviceReference', equals: reference },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, actorUserId: true, createdAt: true },
  });
  if (intent === null) return null;
  const outcome = await prisma.auditEvent.findFirst({
    where: {
      action: { in: [DEVICE_RELEASE_OUTCOME_ACTION, DEVICE_RELEASE_REFUSED_ACTION] },
      entityId: studentId,
      OR: [
        { metadata: { path: '$.intentId', equals: intent.id } },
        {
          metadata: { path: '$.deviceReference', equals: reference },
          createdAt: { gte: intent.createdAt },
        },
      ],
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return outcome === null ? { id: intent.id, actorUserId: intent.actorUserId, createdAt: intent.createdAt } : null;
}

/**
 * True when a completed RELEASE outcome already exists for the reference,
 * regardless of intent correlation (covers pre-correlation rows). A deleted
 * registration never returns under the same reference, so this short-circuits
 * retries without new rows or external calls. REFUSED outcomes never match:
 * a refused device may become releasable later.
 */
export async function hasReleaseOutcome(
  prisma: Db,
  studentId: string,
  reference: string,
): Promise<boolean> {
  const outcome = await prisma.auditEvent.findFirst({
    where: {
      action: DEVICE_RELEASE_OUTCOME_ACTION,
      entityId: studentId,
      metadata: { path: '$.deviceReference', equals: reference },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return outcome !== null;
}

/** True when a terminal outcome already exists for the intent (dedup read). */
async function hasTerminalOutcome(
  prisma: Db,
  studentId: string,
  reference: string,
  intentId: string,
  since: Date,
): Promise<boolean> {
  const outcome = await prisma.auditEvent.findFirst({
    where: {
      action: { in: [DEVICE_RELEASE_OUTCOME_ACTION, DEVICE_RELEASE_REFUSED_ACTION] },
      entityId: studentId,
      OR: [
        { metadata: { path: '$.intentId', equals: intentId } },
        {
          metadata: { path: '$.deviceReference', equals: reference },
          createdAt: { gte: since },
        },
      ],
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return outcome !== null;
}

interface OutcomeWrite {
  intent: ReleaseIntent;
  writerId: string;
  studentId: string;
  reference: string;
  action: typeof DEVICE_RELEASE_OUTCOME_ACTION | typeof DEVICE_RELEASE_REFUSED_ACTION;
  evidence: ReleaseEvidence | 'refusal';
  reason?: string;
}

/**
 * Idempotent terminal-outcome write, always under the student lock held by
 * the caller: re-checks for an existing outcome (by intent correlation or
 * legacy reference+time match) and skips the insert when one exists.
 * Attribution stays with the originating ADMIN; a different reconciling
 * ADMIN is recorded separately and never silently replaces the requester.
 */
async function recordTerminalOutcome(
  prisma: Db,
  write: OutcomeWrite,
): Promise<{ written: boolean }> {
  if (await hasTerminalOutcome(prisma, write.studentId, write.reference, write.intent.id, write.intent.createdAt)) {
    return { written: false };
  }
  const metadata: Record<string, unknown> = {
    deviceReference: write.reference,
    intentId: write.intent.id,
    originActorUserId: write.intent.actorUserId,
    confirmedBy: write.evidence,
  };
  if (write.writerId !== write.intent.actorUserId) metadata['reconciledBy'] = write.writerId;
  if (write.reason !== undefined) metadata['reason'] = write.reason;
  // Let statement errors escape the transaction. PostgreSQL aborts the whole
  // transaction after such an error; catching here cannot make later reads
  // or its commit safe. Recovery is handled after rollback below.
  await audit(prisma as never, {
    actorUserId: write.intent.actorUserId,
    action: write.action,
    entityType: 'User',
    entityId: write.studentId,
    metadata,
  });
  return { written: true };
}

export async function persistOutcome(
  prisma: Db,
  write: OutcomeWrite,
): Promise<{ written: boolean; pending: boolean }> {
  try {
    return await withStudentLock(prisma, write.studentId, async (tx) => {
      const outcome = await recordTerminalOutcome(tx, write);
      const pending = (await findPendingReleaseIntent(tx, write.studentId, write.reference)) !== null;
      return { written: outcome.written, pending };
    });
  } catch {
    // The intent was committed before the external call. A failed outcome
    // transaction leaves it recoverable and must not erase an applied release.
    getLogger().warn({ module: 'device-release', studentId: write.studentId, intentId: write.intent.id }, 'outcome transaction failed; audit remains pending');
    return { written: false, pending: true };
  }
}

/**
 * Complete the outcome for a reference the external service reports as
 * already gone (`released:false`, unknown id, or same-path 404): explicit
 * API evidence, reconciled against the pending intent. Returns the pending
 * flag: false when no work remains, true when the audit write failed and the
 * intent row is retained for a later retry.
 */
export async function reconcileReleasedReference(
  prisma: Db,
  writerId: string,
  studentId: string,
  reference: string,
): Promise<boolean> {
  const pending = await findPendingReleaseIntent(prisma, studentId, reference);
  if (pending === null) return false;
  return (await persistOutcome(prisma, {
    intent: pending, writerId, studentId, reference,
    action: DEVICE_RELEASE_OUTCOME_ACTION, evidence: 'idempotent-retry',
  })).pending;
}

const SWEEP_MAX_RECONCILE = 10;

type IntentRow = ReleaseIntent & { metadata: unknown };

async function pendingIntentBatch(prisma: Db, studentId: string, present: string[] = []): Promise<IntentRow[]> {
  const [intents, outcomes] = await Promise.all([
    prisma.auditEvent.findMany({
      where: { action: DEVICE_RELEASE_INTENT_ACTION, entityId: studentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, actorUserId: true, createdAt: true, metadata: true },
    }),
    prisma.auditEvent.findMany({
      where: {
        action: { in: [DEVICE_RELEASE_OUTCOME_ACTION, DEVICE_RELEASE_REFUSED_ACTION] },
        entityId: studentId,
      },
      select: { id: true, createdAt: true, metadata: true },
    }),
  ]);
  const presentSet = new Set(present);
  const latestByRef = new Map<string, IntentRow>();
  for (const row of intents) {
    const ref = intentReferenceOf(row);
    if (!ref || presentSet.has(ref)) continue;
    latestByRef.set(ref, row);
  }
  const pending: IntentRow[] = [];
  for (const row of latestByRef.values()) {
    const ref = intentReferenceOf(row)!;
    const resolved = outcomes.some((o) => {
      const meta = (typeof o.metadata === 'object' && o.metadata !== null ? o.metadata : {}) as Record<string, unknown>;
      if (meta['intentId'] === row.id) return true;
      return (
        meta['intentId'] === undefined &&
        meta['deviceReference'] === ref &&
        o.createdAt.getTime() >= row.createdAt.getTime()
      );
    });
    if (!resolved) pending.push(row);
  }
  pending.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  return pending.slice(0, SWEEP_MAX_RECONCILE + 1);
}

/**
 * Bounded, fair student-scope sweep. Filter completed history in PostgreSQL
 * BEFORE limiting the oldest pending work; a fixed history-page ceiling with
 * a fresh cursor on each call would permanently starve later pending rows.
 * Absence is
 * reconciled only against a COMPLETE inspection — a truncated or failed
 * inspection leaves work pending and marks the scan incomplete. The returned
 * pending count covers scanned pages only and `complete:false` means more
 * work may exist outside the scanned subset.
 */
export async function reconcilePendingReleaseAudits(
  prisma: Db,
  drm: DrmClient | null,
  writerId: string,
  studentId: string,
  externalUserId: string,
): Promise<SweepResult> {
  // Phase 1: bound pending results, not the amount of completed history.
  const pending: Array<{ intent: ReleaseIntent; reference: string }> = [];
  const intents = await pendingIntentBatch(prisma, studentId);
  for (const intent of intents) {
    const reference = intentReferenceOf(intent);
    if (reference === null || pending.some(p => p.reference === reference)) continue;
    const stillPending = await findPendingReleaseIntent(prisma, studentId, reference);
    if (stillPending !== null) pending.push({ intent: stillPending, reference });
  }
  const complete = pending.length <= SWEEP_MAX_RECONCILE;
  if (pending.length === 0) return { reconciled: 0, pending: 0, complete };
  if (drm === null) return { reconciled: 0, pending: pending.length, complete: false };
  // Phase 2: one complete inspection decides absence-based outcomes.
  let inspection;
  try {
    inspection = await drm.inspectUserDevices(externalUserId);
  } catch {
    return { reconciled: 0, pending: pending.length, complete: false };
  }
  if (inspection.truncated) {
    // An incomplete list cannot prove absence: keep everything pending.
    return { reconciled: 0, pending: pending.length, complete: false };
  }
  const present = new Set(inspection.devices.map((d) => d.reference));
  // Still-present references cannot be settled by an absence sweep. Exclude
  // them BEFORE limiting candidates, so ten old uncertain devices cannot
  // permanently hide an absent device whose audit is recoverable now.
  const absent = await pendingIntentBatch(prisma, studentId, [...present]);
  const candidates: Array<{ intent: ReleaseIntent; reference: string }> = [];
  for (const intent of absent) {
    const reference = intentReferenceOf(intent);
    if (reference === null || candidates.some(p => p.reference === reference)) continue;
    const stillPending = await findPendingReleaseIntent(prisma, studentId, reference);
    if (stillPending === null) continue;
    candidates.push({ intent: stillPending, reference });
    if (!pending.some(p => p.reference === reference)) pending.push({ intent: stillPending, reference });
  }
  let reconciled = 0;
  let remaining = pending.length;
  for (const { intent, reference } of candidates.slice(0, SWEEP_MAX_RECONCILE)) {
    if (present.has(reference)) continue;
    const outcome = await persistOutcome(prisma, {
      intent,
      writerId,
      studentId,
      reference,
      action: DEVICE_RELEASE_OUTCOME_ACTION,
      evidence: 'sweep',
    });
    if (outcome.written) reconciled += 1;
    if (!outcome.pending) remaining -= 1;
  }
  return { reconciled, pending: remaining, complete };
}
