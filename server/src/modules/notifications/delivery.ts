import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { materializeNotificationsBatch } from './store.js';
import type { Clock } from '../identity/tokens.js';
import { scanExpiries, scanExpiringSoon } from './producers.js';
import { getLogger } from '../../logger.js';

export type SignalPublisher = (userId: string, revision: string) => Promise<void>;
const LEASE_MS = 30000;
export function retryDelay(attempt: number) {
  return Math.min(300000, 1000 * 2 ** Math.min(attempt - 1, 9));
}

export async function fanoutOnce(
  prisma: PrismaClient,
  clock: Clock = Date.now,
  batch = 100,
  eventId?: string,
  options?: { skipLock?: boolean },
) {
  const now = new Date(clock()),
    token = randomUUID();
  const claimEvent = () =>
    prisma.$transaction(async (tx) => {
      const candidate = await tx.notificationEvent.findFirst({
        where: {
          expiresAt: { gt: now },
          deliveryStatus: { in: ['PENDING', 'PROCESSING'] },
          nextAttemptAt: { lte: now },
          ...(eventId ? { id: eventId } : {}),
          OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
        },
        orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      if (!candidate) return null;
      return tx.notificationEvent.update({
        where: { id: candidate.id },
        data: {
          deliveryStatus: 'PROCESSING',
          leaseToken: token,
          leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
          attemptCount: { increment: 1 },
        },
      });
    });
  const event = options?.skipLock
    ? await claimEvent()
    : await withEntityLocks(['cron:notifications:fanout'], claimEvent);
  if (!event) return 0;
  try {
    const recipients = await prisma.notificationAudience.findMany({
      where: { eventId: event.id, materializedAt: null },
      orderBy: { recipientId: 'asc' },
      take: batch,
      select: { recipientId: true },
    });
    if (recipients.length > 0) {
      const owned = await prisma.notificationEvent.updateMany({
        where: { id: event.id, leaseToken: token, leaseExpiresAt: { gt: new Date(clock()) } },
        data: { leaseExpiresAt: new Date(clock() + LEASE_MS) },
      });
      if (!owned.count) return 0;
      await materializeNotificationsBatch(
        prisma,
        event.id,
        recipients.map((r) => r.recipientId),
        clock,
      );
    }
    const pending = await prisma.notificationAudience.count({
      where: { eventId: event.id, materializedAt: null },
    });
    await prisma.notificationEvent.updateMany({
      where: { id: event.id, leaseToken: token },
      data: {
        deliveryStatus: pending ? 'PENDING' : 'COMPLETED',
        fanoutCursor: recipients.at(-1)?.recipientId,
        leaseToken: null,
        leaseExpiresAt: null,
        attemptCount: 0,
        nextAttemptAt: new Date(clock()),
        lastErrorCategory: null,
      },
    });
    return recipients.length;
  } catch {
    await prisma.notificationEvent.updateMany({
      where: { id: event.id, leaseToken: token },
      data: {
        deliveryStatus: event.attemptCount >= 10 ? 'FAILED' : 'PENDING',
        leaseToken: null,
        leaseExpiresAt: null,
        nextAttemptAt: new Date(clock() + retryDelay(event.attemptCount)),
        lastErrorCategory: 'FANOUT_UNAVAILABLE',
      },
    });
    getLogger().warn(
      { category: 'FANOUT_UNAVAILABLE', attempts: event.attemptCount },
      'notification fanout will retry',
    );
    return 0;
  }
}

/** One coalesced durable signal per owner covers inserts, read changes and cleanup. */
export async function signalOnce(
  prisma: PrismaClient,
  publish: SignalPublisher,
  clock: Clock = Date.now,
  userId?: string,
  options?: { skipLock?: boolean },
) {
  const now = new Date(clock()),
    token = randomUUID();
  const claimSignal = () =>
    prisma.$transaction(async (tx) => {
      const candidates = userId
        ? await tx.$queryRaw<Array<{ userId: string }>>`
            SELECT "userId" FROM "NotificationInboxState"
            WHERE "userId" = ${userId}
              AND "revision" > "deliveredRevision"
              AND "signalNextAttemptAt" <= ${now}
              AND ("signalLeaseExpiresAt" IS NULL OR "signalLeaseExpiresAt" <= ${now})
            ORDER BY "signalNextAttemptAt" ASC, "userId" ASC
            LIMIT 1`
        : await tx.$queryRaw<Array<{ userId: string }>>`
            SELECT "userId" FROM "NotificationInboxState"
            WHERE "revision" > "deliveredRevision"
              AND "signalNextAttemptAt" <= ${now}
              AND ("signalLeaseExpiresAt" IS NULL OR "signalLeaseExpiresAt" <= ${now})
            ORDER BY "signalNextAttemptAt" ASC, "userId" ASC
            LIMIT 1`;
      const due = candidates[0];
      if (!due) return null;
      return tx.notificationInboxState.update({
        where: { userId: due.userId },
        data: {
          signalLeaseToken: token,
          signalLeaseExpiresAt: new Date(now.getTime() + LEASE_MS),
          signalAttemptCount: { increment: 1 },
        },
      });
    });
  const state = options?.skipLock
    ? await claimSignal()
    : await withEntityLocks(['cron:notifications:signal'], claimSignal);
  if (!state) return false;
  try {
    await publish(state.userId, state.revision.toString());
    await prisma.notificationInboxState.updateMany({
      where: { userId: state.userId, signalLeaseToken: token },
      data: {
        deliveredRevision: state.revision,
        signalLeaseToken: null,
        signalLeaseExpiresAt: null,
        signalAttemptCount: 0,
        signalNextAttemptAt: new Date(clock()),
      },
    });
    return true;
  } catch {
    await prisma.notificationInboxState.updateMany({
      where: { userId: state.userId, signalLeaseToken: token },
      data: {
        signalLeaseToken: null,
        signalLeaseExpiresAt: null,
        signalNextAttemptAt: new Date(clock() + retryDelay(state.signalAttemptCount)),
      },
    });
    getLogger().warn(
      {
        category: state.signalAttemptCount >= 10 ? 'SIGNAL_FAILED_RETRYING' : 'SIGNAL_UNAVAILABLE',
        attempts: state.signalAttemptCount,
      },
      'notification signal will retry',
    );
    return false;
  }
}

export async function cleanupNotifications(
  prisma: PrismaClient,
  clock: Clock = Date.now,
  limit = 500,
) {
  const now = new Date(clock());
  const due = await prisma.notification.findMany({
    where: { expiresAt: { lte: now } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
    select: { id: true, recipientId: true },
  });
  let removed = 0;
  if (due.length > 0) {
    const dueIds = due.map((row) => row.id);
    const affectedRecipients = [...new Set(due.map((row) => row.recipientId))];
    for (const idChunk of chunkForIn(dueIds, 2)) {
      const result = await prisma.notification.deleteMany({
        where: { id: { in: idChunk }, expiresAt: { lte: now } },
      });
      removed += result.count;
    }
    if (removed > 0) {
      for (const userChunk of chunkForIn(affectedRecipients, 2)) {
        await prisma.notificationInboxState.updateMany({
          where: { userId: { in: userChunk } },
          data: { revision: { increment: 1n } },
        });
      }
    }
  }
  await prisma.$executeRaw`DELETE FROM "NotificationEvent" WHERE id IN (
    SELECT e.id FROM "NotificationEvent" e WHERE e."expiresAt" <= ${now}
      AND NOT EXISTS (SELECT 1 FROM "Notification" n WHERE n."eventId" = e.id)
    ORDER BY e.id LIMIT ${limit})`;
  return removed;
}

/** Single-pass delivery helper invoked by Cloudflare Cron Triggers. */
export async function runNotificationDeliveryPass(
  prisma: PrismaClient,
  publish: SignalPublisher,
  clock: Clock = Date.now,
  phases?: { hasEvent?: boolean; hasSignal?: boolean; hasExpiredSub?: boolean; hasExpiringSoonSub?: boolean },
): Promise<void> {
  const runEvent = phases?.hasEvent ?? true;
  const runSignal = phases?.hasSignal ?? true;
  const runExpiredSub = phases?.hasExpiredSub ?? true;
  const runExpiringSoonSub = phases?.hasExpiringSoonSub ?? false;
  await withEntityLocks(['cron:notifications'], async (signal) => {
    if (runEvent) {
      // Drain up to 10 batched fanout chunks (up to 1,000 recipients/pass) safely
      // within Paid Worker subrequest limits now that fanout is bulk-batched.
      for (let i = 0; i < 10; i += 1) {
        if (signal.aborted) break;
        const processed = await fanoutOnce(prisma, clock, 100, undefined, { skipLock: true });
        if (processed === 0) break;
      }
    }
    if (runSignal && !signal.aborted) {
      await signalBatch(prisma, publish, clock, 100, { skipLock: true });
    }
    if (runExpiredSub && !signal.aborted) {
      await scanExpiries(prisma, clock);
    }
    if (runExpiringSoonSub && !signal.aborted) {
      await scanExpiringSoon(prisma, clock);
    }
  });
}

/** Claim and deliver up to `batchLimit` due user signals in one DB claim + parallel publish. */
export async function signalBatch(
  prisma: PrismaClient,
  publish: SignalPublisher,
  clock: Clock = Date.now,
  batchLimit = 20,
  options?: { skipLock?: boolean },
): Promise<number> {
  const now = new Date(clock());
  const token = randomUUID();
  const claimSignals = async () => {
    const candidates = await prisma.$queryRaw<Array<{ userId: string; revision: number | bigint; signalAttemptCount: number }>>`
      SELECT "userId", "revision", "signalAttemptCount" FROM "NotificationInboxState"
      WHERE "revision" > "deliveredRevision"
        AND "signalNextAttemptAt" <= ${now}
        AND ("signalLeaseExpiresAt" IS NULL OR "signalLeaseExpiresAt" <= ${now})
      ORDER BY "signalNextAttemptAt" ASC, "userId" ASC
      LIMIT ${batchLimit}`;
    if (candidates.length === 0) return [];
    const userIds = candidates.map((c) => c.userId);
    for (const idChunk of chunkForIn(userIds, 4)) {
      await prisma.notificationInboxState.updateMany({
        where: { userId: { in: idChunk } },
        data: {
          signalLeaseToken: token,
          signalLeaseExpiresAt: new Date(now.getTime() + LEASE_MS),
          signalAttemptCount: { increment: 1 },
        },
      });
    }
    return candidates;
  };
  const due = options?.skipLock
    ? await claimSignals()
    : await withEntityLocks(['cron:notifications:signal'], claimSignals);
  if (due.length === 0) return 0;

  const succeeded: Array<{ userId: string; revision: bigint }> = [];
  const failed: Array<{ userId: string; attempts: number }> = [];
  await Promise.all(
    due.map(async (row) => {
      try {
        const rev = BigInt(row.revision);
        await publish(row.userId, rev.toString());
        succeeded.push({ userId: row.userId, revision: rev });
      } catch {
        failed.push({ userId: row.userId, attempts: row.signalAttemptCount + 1 });
      }
    }),
  );

  const doneNow = new Date(clock());
  // Advance deliveredRevision only to each user's claimed revision (never current
  // revision) so notifications arriving mid-publish still trigger a realtime wakeup.
  for (const s of succeeded) {
    await prisma.$executeRaw(
      Prisma.sql`UPDATE "NotificationInboxState"
        SET "deliveredRevision" = MAX("deliveredRevision", ${s.revision}),
            "signalLeaseToken" = NULL,
            "signalLeaseExpiresAt" = NULL,
            "signalAttemptCount" = 0,
            "signalNextAttemptAt" = ${doneNow}
        WHERE "userId" = ${s.userId} AND "signalLeaseToken" = ${token}`,
    );
  }
  for (const f of failed) {
    await prisma.notificationInboxState.updateMany({
      where: { userId: f.userId, signalLeaseToken: token },
      data: {
        signalLeaseToken: null,
        signalLeaseExpiresAt: null,
        signalNextAttemptAt: new Date(clock() + retryDelay(f.attempts)),
      },
    });
  }
  return succeeded.length;
}

export function startNotificationWorker(prisma: PrismaClient, publish: SignalPublisher) {
  let stopped = false,
    running: Promise<void> | undefined,
    ticks = 0;
  const tick = () => {
    if (stopped || running) return;
    running = (async () => {
      await fanoutOnce(prisma);
      if (stopped) return;
      for (let i = 0; i < 20 && !stopped; i++) if (!(await signalOnce(prisma, publish))) break;
      if (!stopped && ticks++ % 5 === 0) await scanExpiries(prisma);
      if (!stopped && ticks % 60 === 0) await cleanupNotifications(prisma);
    })()
      .catch(() =>
        getLogger().warn(
          { category: 'NOTIFICATION_WORK_UNAVAILABLE' },
          'notification work will resume',
        ),
      )
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(tick, 1000);
  timer.unref();
  tick();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
