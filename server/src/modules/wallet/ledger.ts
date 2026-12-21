import { Prisma, type LedgerEntryType } from '@prisma/client';
import { ApiError } from '../identity/errors.js';
import type { TxClient } from './types.js';

export const MAX_WALLET_BALANCE_PIASTRES = 2_147_483_647;

function isUniqueConstraintError(err: unknown): boolean {
  const rec = err as { code?: unknown; message?: unknown } | null;
  const msg = typeof rec?.message === 'string' ? rec.message : '';
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
    rec?.code === 'P2002' ||
    msg.includes('UNIQUE constraint failed')
  );
}

/**
 * Lock-ordered wallet access. Callers acquire the `wallet:<userId>` entity lock
 * via `withEntityLocks` (MutexDurableObject / LocalAsyncMutex) before entering
 * any money movement so concurrent spenders serialize cleanly on D1/SQLite.
 */
export async function getOrCreateWallet(tx: TxClient, userId: string) {
  const existing = await tx.wallet.findUnique({ where: { userId } });
  if (existing) return existing;
  try {
    return await tx.wallet.upsert({
      where: { userId },
      create: { userId, balancePiastres: 0 },
      update: {},
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return tx.wallet.findUniqueOrThrow({ where: { userId } });
    }
    throw err;
  }
}

/**
 * Return the authoritative post-lock wallet row. Callers must hold
 * `wallet:<userId>` via `withEntityLocks`.
 */
export async function lockWallet(tx: TxClient, userId: string) {
  const wallet = await getOrCreateWallet(tx, userId);
  const fresh = await tx.wallet.findUnique({
    where: { id: wallet.id },
    select: { id: true, balancePiastres: true },
  });
  if (!fresh) throw new Error('Wallet disappeared while acquiring its lock.');
  return fresh;
}

/**
 * Append one ledger entry and apply an atomic non-negative balance update.
 * Enforces `balancePiastres + amountPiastres >= 0` directly at the SQLite
 * engine level so a wallet balance can never go negative.
 */
export async function postEntry(
  tx: TxClient,
  walletId: string,
  amountPiastres: number,
  entryType: LedgerEntryType,
  refType: string,
  refId: string,
): Promise<void> {
  if (!Number.isSafeInteger(amountPiastres) || amountPiastres === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Ledger amount must be a non-zero integer.');
  }
  // Insert ledger entry first so its unique (refType, refId) constraint gates
  // the balance mutation even under non-transactional D1 callback wrappers.
  const entry = await tx.walletLedgerEntry.create({
    data: { walletId, amountPiastres, entryType, refType, refId },
    select: { id: true },
  });
  const now = new Date();
  let affected = 0;
  try {
    affected = await tx.$executeRaw(
      Prisma.sql`UPDATE "Wallet" SET "balancePiastres" = "balancePiastres" + ${amountPiastres}, "updatedAt" = ${now} WHERE "id" = ${walletId} AND ("balancePiastres" + ${amountPiastres}) >= 0 AND ("balancePiastres" + ${amountPiastres}) <= ${MAX_WALLET_BALANCE_PIASTRES}`,
    );
  } catch (err) {
    // Compensate on any D1/SQLite error so an orphan ledger entry never desyncs balance.
    await tx.walletLedgerEntry.delete({ where: { id: entry.id } }).catch(() => undefined);
    throw err;
  }
  if (affected !== 1) {
    await tx.walletLedgerEntry.delete({ where: { id: entry.id } }).catch(() => undefined);
    if (amountPiastres > 0) {
      throw new ApiError(409, 'WALLET_BALANCE_LIMIT', 'Wallet balance exceeds maximum supported limit.');
    }
    throw new ApiError(402, 'INSUFFICIENT_FUNDS', 'Wallet balance is insufficient.');
  }
}

/**
 * Compensate a previously posted entry when a downstream step fails under
 * non-transactional D1 callbacks. Uses the persisted ledger entry's own amount
 * (never trusting a recomputed caller amount), restores wallet balance, and
 * removes the orphaned ledger entry so retries remain clean and ledger == balance.
 */
export async function compensateEntry(
  tx: TxClient,
  walletId: string,
  _amountPiastres: number,
  refType: string,
  refId: string,
): Promise<boolean> {
  const existing = await tx.walletLedgerEntry.findUnique({
    where: { refType_refId: { refType, refId } },
    select: { id: true, walletId: true, amountPiastres: true },
  });
  if (!existing || existing.walletId !== walletId) return false;
  // Restore balance BEFORE deleting the ledger entry (fail-safe direction: a crash
  // between the two leaves the ledger entry as a dedup guard rather than allowing
  // a double-debit on retry).
  const now = new Date();
  const affected = await tx.$executeRaw(
    Prisma.sql`UPDATE "Wallet" SET "balancePiastres" = "balancePiastres" - ${existing.amountPiastres}, "updatedAt" = ${now} WHERE "id" = ${walletId} AND ("balancePiastres" - ${existing.amountPiastres}) >= 0 AND ("balancePiastres" - ${existing.amountPiastres}) <= ${MAX_WALLET_BALANCE_PIASTRES}`,
  );
  if (affected !== 1) {
    return false;
  }
  await tx.walletLedgerEntry.deleteMany({
    where: { id: existing.id, walletId, refType, refId },
  });
  return true;
}

/** Reconcile the cached balance against the append-only ledger. */
export async function reconciledBalance(tx: TxClient, walletId: string): Promise<number> {
  const agg = await tx.walletLedgerEntry.aggregate({
    where: { walletId },
    _sum: { amountPiastres: true },
  });
  return agg._sum.amountPiastres ?? 0;
}
