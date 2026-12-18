import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../../infra/storage.js';
import { audit } from '../../catalog/audit.js';
import { PROOF_RETENTION_DAYS } from '../errors.js';

export interface CleanupSummary {
  examined: number;
  cleared: number;
}

let defaultProofStorage: StorageClient | null = null;

export function setDefaultProofStorage(storage: StorageClient | null): void {
  defaultProofStorage = storage;
}

/**
 * Idempotent, replica-safe proof-retention cleanup (D21). Clears proof
 * BYTES and R2 objects whose request was reviewed more than PROOF_RETENTION_DAYS ago while
 * preserving metadata + sanitized audit trail. Safe under concurrency: the
 * compare-and-set update only clears rows that still hold bytes or storageKey.
 */
export async function cleanupExpiredProofs(
  prisma: PrismaClient,
  batchLimit = 100,
  actorUserId = 'system',
  storage?: StorageClient | null,
): Promise<CleanupSummary> {
  const deadline = new Date(Date.now() - PROOF_RETENTION_DAYS * 86_400_000);
  const candidates = await prisma.rechargeProof.findMany({
    where: {
      OR: [{ bytes: { not: null } }, { storageKey: { not: null } }],
      request: { status: { in: ['APPROVED', 'REJECTED'] }, reviewedAt: { lt: deadline } },
    },
    select: { requestId: true, storageKey: true },
    take: Math.min(Math.max(batchLimit, 1), 1000),
  });
  const resolvedStorage = storage !== undefined ? storage : defaultProofStorage;
  let cleared = 0;
  for (const candidate of candidates) {
    try {
      if (candidate.storageKey) {
        // Never clear storageKey in DB unless the backing object was actually deleted.
        if (!resolvedStorage) continue;
        await resolvedStorage.deleteObject(candidate.storageKey);
      }
      const didClear = await prisma.$transaction(async (tx) => {
        const done = await tx.rechargeProof.updateMany({
          where: {
            requestId: candidate.requestId,
            OR: [{ bytes: { not: null } }, { storageKey: { not: null } }],
          },
          data: { bytes: null, storageKey: null, cleanedAt: new Date() },
        });
        if (done.count === 0) return false;
        if (candidate.storageKey) {
          await tx.materialObject.deleteMany({ where: { storageKey: candidate.storageKey } });
        }
        await audit(tx, {
          actorUserId,
          action: 'RECHARGE_PROOF_CLEANED',
          entityType: 'RechargeRequest',
          entityId: candidate.requestId,
          metadata: { retentionDays: PROOF_RETENTION_DAYS },
        });
        return true;
      });
      if (didClear) cleared += 1;
    } catch {
      // Isolate per-candidate R2/DB errors so one transient failure does not abort
      // remaining proofs or downstream daily cron cleanups.
    }
  }
  return { examined: candidates.length, cleared };
}
