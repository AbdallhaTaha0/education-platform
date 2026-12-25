import type { DrmClient } from '../../catalog/drmClient.js';
import { audit } from '../../catalog/audit.js';
import { LearningError } from '../errors.js';
import {
  findPendingReleaseIntent,
  hasReleaseOutcome,
  persistOutcome,
  reconcilePendingReleaseAudits,
  reconcileReleasedReference,
} from './audit-trail.js';
import {
  assertDeviceReference,
  assertStudentId,
  DEVICE_RELEASE_INTENT_ACTION,
  DEVICE_RELEASE_OUTCOME_ACTION,
  DEVICE_RELEASE_REFUSED_ACTION,
  resolveStudentExternalId,
  withStudentLock,
  type Db,
  type ReleaseOutcome,
} from './shared.js';

export async function releaseStudentDevice(
  prisma: Db,
  drm: DrmClient | null,
  adminId: string,
  studentIdRaw: unknown,
  referenceRaw: unknown,
  nowMs: number,
): Promise<ReleaseOutcome> {
  void nowMs;
  const studentId = assertStudentId(studentIdRaw);
  const reference = assertDeviceReference(referenceRaw);
  const externalUserId = await resolveStudentExternalId(prisma, studentId);
  if (drm === null) {
    const now = new Date(nowMs);
    const released = await withStudentLock(prisma, studentId, async (tx) => {
      const result = await tx.playbackReference.updateMany({
        where: {
          id: reference,
          studentId,
          provider: 'NO_DRM',
          status: 'ACTIVE',
        },
        data: {
          status: 'TERMINATED',
          terminationStatus: 'COMPLETED',
          pendingEndReason: null,
          nextTerminationAt: null,
          endedAt: now,
        },
      });
      if (result.count > 0) {
        await audit(tx as never, {
          actorUserId: adminId,
          action: DEVICE_RELEASE_OUTCOME_ACTION,
          entityType: 'User',
          entityId: studentId,
          metadata: { deviceReference: reference, evidence: 'no-drm-session' },
        });
      }
      return result.count > 0;
    });
    return { released, auditPending: false };
  }
  // Recover crashed/uncertain work for this student before acting. A failed
  // sweep never blocks the requested release; the per-reference paths below
  // reconcile the selected reference exactly.
  await reconcilePendingReleaseAudits(prisma, drm, adminId, studentId, externalUserId).catch(
    () => undefined,
  );
  // Durable intent first, atomically: at most one pending intent per
  // (student, reference) even under concurrent replicas, and no new rows at
  // all once a terminal RELEASE outcome exists (a deleted registration never
  // returns under the same reference). A write failure here aborts BEFORE
  // the external boundary is crossed.
  // Returns null when the reference is already durably released.
  const intent = await withStudentLock(prisma, studentId, async (tx) => {
    if (await hasReleaseOutcome(tx, studentId, reference)) return null;
    const existing = await findPendingReleaseIntent(tx, studentId, reference);
    if (existing !== null) return existing;
    try {
      await audit(tx as never, {
        actorUserId: adminId,
        action: DEVICE_RELEASE_INTENT_ACTION,
        entityType: 'User',
        entityId: studentId,
        metadata: { deviceReference: reference },
      });
    } catch {
      throw new LearningError('DEVICE_RELEASE_UNAVAILABLE');
    }
    const created = await findPendingReleaseIntent(tx, studentId, reference);
    if (created === null) throw new LearningError('DEVICE_RELEASE_UNAVAILABLE');
    return created;
  });
  if (intent === null) return { released: false, auditPending: false };
  let released = false;
  try {
    const result = await drm.releaseUserDevice(externalUserId, reference);
    released = result.released;
  } catch (err) {
    const code = (err as { code?: string; status?: number }).code;
    const status = (err as { status?: number }).status;
    if (code === 'DRM_DEVICE_ACTIVE' || code === 'DRM_DEVICE_REVOKED') {
      await persistOutcome(prisma, {
        intent,
        writerId: adminId,
        studentId,
        reference,
        action: DEVICE_RELEASE_REFUSED_ACTION,
        evidence: 'refusal',
        reason: code === 'DRM_DEVICE_ACTIVE' ? 'DEVICE_ACTIVE' : 'DEVICE_REVOKED',
      });
      throw new LearningError(
        code === 'DRM_DEVICE_ACTIVE' ? 'DEVICE_RELEASE_ACTIVE' : 'DEVICE_RELEASE_REVOKED',
      );
    }
    if (
      code === 'DRM_TIMEOUT' ||
      code === 'DRM_NETWORK' ||
      code === 'DRM_SERVER' ||
      code === 'DRM_UNKNOWN' ||
      code === 'DRM_MALFORMED' ||
      code === 'DRM_UNAUTHORIZED' ||
      code === 'DRM_VALIDATION' ||
      code === 'DRM_CONFLICT' ||
      code === 'DRM_NOT_FOUND' ||
      status === 404
    ) {
      // Absent/unknown references reconcile like an idempotent no-op; every
      // other transport failure keeps the intent row: the outcome is
      // uncertain and a later retry reconciles it.
      if (status === 404) {
        const auditPending = await reconcileReleasedReference(prisma, adminId, studentId, reference);
        return { released: false, auditPending };
      }
      throw new LearningError('DEVICE_RELEASE_UNAVAILABLE');
    }
    throw new LearningError('DEVICE_RELEASE_UNAVAILABLE');
  }
  if (!released) {
    // The reference is already gone. Complete the outcome audit when this
    // admin's intent is still pending; otherwise another actor released it
    // and there is nothing of ours to reconcile.
    const auditPending = await reconcileReleasedReference(prisma, adminId, studentId, reference);
    return { released: false, auditPending };
  }
  const outcome = await persistOutcome(prisma, {
    intent,
    writerId: adminId,
    studentId,
    reference,
    action: DEVICE_RELEASE_OUTCOME_ACTION,
    evidence: 'direct',
  });
  return { released: true, auditPending: outcome.pending };
}
