import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import type { StorageClient } from '../../../infra/storage.js';
import { audit } from '../../catalog/audit.js';
import { PROOF_RETENTION_DAYS } from '../errors.js';
import { compensateEntry } from '../ledger.js';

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

/**
 * Daily janitor for orphaned purchase debits left behind by mid-flight Worker
 * crashes (>1h old with no matching Purchase or PackagePurchase row).
 */
export async function reconcileOrphanWalletEntries(
  prisma: PrismaClient,
  nowMs: number = Date.now(),
  batchLimit = 50,
): Promise<{ examined: number; compensated: number }> {
  const cutoff = new Date(nowMs - 3_600_000);
  const safeLimit = Math.min(Math.max(batchLimit, 1), 200);
  const candidates = await prisma.$queryRaw<
    Array<{
      id: string;
      walletId: string;
      amountPiastres: number;
      refType: string;
      refId: string;
      userId: string;
    }>
  >(Prisma.sql`
    SELECT e."id", e."walletId", e."amountPiastres", e."refType", e."refId", w."userId"
    FROM "WalletLedgerEntry" e
    JOIN "Wallet" w ON w."id" = e."walletId"
    WHERE e."createdAt" < ${cutoff}
      AND (
        (e."refType" = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM "Purchase" p WHERE p."id" = e."refId"))
        OR
        (e."refType" = 'PACKAGE_PURCHASE' AND NOT EXISTS (SELECT 1 FROM "PackagePurchase" pp WHERE pp."id" = e."refId"))
      )
    ORDER BY e."createdAt" ASC
    LIMIT ${safeLimit}
  `);
  let compensated = 0;
  for (const entry of candidates) {
    try {
      const didCompensate = await withEntityLocks([`wallet:${entry.userId}`], async () => {
        const recheck =
          entry.refType === 'PURCHASE'
            ? await prisma.purchase.findUnique({ where: { id: entry.refId }, select: { id: true } })
            : await prisma.packagePurchase.findUnique({
                where: { id: entry.refId },
                select: { id: true },
              });
        if (recheck) return false;
        return compensateEntry(
          prisma,
          entry.walletId,
          entry.amountPiastres,
          entry.refType,
          entry.refId,
        );
      });
      if (didCompensate) compensated += 1;
    } catch {
      // Isolate per-entry failures so remaining orphans still reconcile.
    }
  }
  return { examined: candidates.length, compensated };
}
