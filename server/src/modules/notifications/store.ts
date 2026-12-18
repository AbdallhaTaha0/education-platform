import { Prisma, type PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { chunkForCreateMany, chunkForIn } from '../../infra/d1-chunk.js';
import type { Clock } from '../identity/tokens.js';

export const NOTIFICATION_RETENTION_MS = 180 * 86400 * 1000;
export type NotificationTx = Prisma.TransactionClient;

/** Ensure inbox state row exists; callers serialize via `withEntityLocks([`inbox:${userId}`])`. */
export async function lockInbox(tx: NotificationTx, userId: string, now: Date) {
  const row = await tx.notificationInboxState.upsert({
    where: { userId },
    create: { userId, lastSequence: 0n, revision: 0n, updatedAt: now },
    update: {},
    select: { lastSequence: true, revision: true },
  });
  return row;
}

/** Internal-only consumer of a frozen audience, never an HTTP notification-creation API. */
export async function materializeNotification(
  prisma: PrismaClient,
  eventId: string,
  recipientId: string,
  clock: Clock = Date.now,
) {
  return withEntityLocks([`inbox:${recipientId}`], () =>
    prisma.$transaction(async (tx) => {
      const state = await lockInbox(tx, recipientId, new Date(clock()));
      const now = new Date(clock());
      const audience = await tx.notificationAudience.findUnique({
        where: { eventId_recipientId: { eventId, recipientId } },
        include: { event: true },
      });
      if (audience === null || audience.event.expiresAt <= now) return null;
      const prior = await tx.notification.findUnique({
        where: { eventId_recipientId: { eventId, recipientId } },
      });
      if (prior) {
        if (!audience.materializedAt) {
          await tx.notificationAudience.update({
            where: { eventId_recipientId: { eventId, recipientId } },
            data: { materializedAt: now },
          });
        }
        return { id: prior.id, sequence: prior.recipientSequence.toString(), created: false };
      }
      const event = audience.event;
      // Claim sequence BEFORE creating Notification so a mid-flight D1 crash
      // leaves at worst a harmless sequence gap instead of permanently wedging
      // the user's inbox on @@unique([recipientId, recipientSequence]).
      const claimed = await tx.$queryRaw<Array<{ lastSequence: number | bigint; revision: number | bigint }>>(
        Prisma.sql`UPDATE "NotificationInboxState"
          SET "lastSequence" = "lastSequence" + 1, "revision" = "revision" + 1, "updatedAt" = ${now}
          WHERE "userId" = ${recipientId}
          RETURNING "lastSequence", "revision"`,
      );
      const nextSequence =
        claimed[0]?.lastSequence !== undefined ? BigInt(claimed[0].lastSequence) : state.lastSequence + 1n;
      const created = await tx.notification.create({
        data: {
          eventId,
          recipientId,
          recipientSequence: nextSequence,
          createdAt: event.recordedAt,
          occurredAt: event.occurredAt,
          expiresAt: event.expiresAt,
          nextSignalAt: now,
        },
      });
      await tx.notificationAudience.update({
        where: { eventId_recipientId: { eventId, recipientId } },
        data: { materializedAt: now },
      });
      return { id: created.id, sequence: created.recipientSequence.toString(), created: true };
    }),
  );
}

/**
 * Bulk-materialize one NotificationEvent for many recipients without per-recipient
 * Durable Object locks or N+1 queries. Sequence numbers are claimed atomically via
 * SQLite `UPDATE ... RETURNING`, so concurrent writers never collide on
 * `@@unique([recipientId, recipientSequence])` and a mid-flight crash never wedges an inbox.
 */
export async function materializeNotificationsBatch(
  prisma: PrismaClient,
  eventId: string,
  recipientIds: readonly string[],
  clock: Clock = Date.now,
): Promise<number> {
  const uniqueIds = [...new Set(recipientIds.filter(Boolean))];
  if (uniqueIds.length === 0) return 0;
  const now = new Date(clock());
  const event = await prisma.notificationEvent.findUnique({ where: { id: eventId } });
  if (!event || event.expiresAt <= now) return 0;

  const existingSet = new Set<string>();
  for (const idChunk of chunkForIn(uniqueIds, 2)) {
    const existing = await prisma.notification.findMany({
      where: { eventId, recipientId: { in: idChunk } },
      select: { recipientId: true },
    });
    for (const r of existing) existingSet.add(r.recipientId);
  }
  const toCreate = uniqueIds.filter((id) => !existingSet.has(id));

  if (toCreate.length > 0) {
    // 1. Ensure inbox state rows exist for all missing recipients.
    const stateSet = new Set<string>();
    for (const idChunk of chunkForIn(toCreate, 2)) {
      const existingStates = await prisma.notificationInboxState.findMany({
        where: { userId: { in: idChunk } },
        select: { userId: true },
      });
      for (const s of existingStates) stateSet.add(s.userId);
    }
    const missingStates = toCreate
      .filter((id) => !stateSet.has(id))
      .map((userId) => ({ userId, lastSequence: 0n, revision: 0n, updatedAt: now }));
    for (const chunk of chunkForCreateMany(missingStates, 4)) {
      await prisma.notificationInboxState.createMany({ data: chunk }).catch(async () => {
        // Fallback if a concurrent writer created one of the rows.
        for (const row of chunk) {
          await prisma.notificationInboxState
            .upsert({ where: { userId: row.userId }, create: row, update: {} })
            .catch(() => undefined);
        }
      });
    }

    // 2. Atomically claim next sequence + bump revision for each recipient chunk.
    const claimedSeq = new Map<string, bigint>();
    for (const idChunk of chunkForIn(toCreate, 4)) {
      const rows = await prisma.$queryRaw<Array<{ userId: string; lastSequence: number | bigint }>>(
        Prisma.sql`UPDATE "NotificationInboxState"
          SET "lastSequence" = "lastSequence" + 1, "revision" = "revision" + 1, "updatedAt" = ${now}
          WHERE "userId" IN (${Prisma.join(idChunk)})
          RETURNING "userId", "lastSequence"`,
      );
      for (const r of rows) {
        claimedSeq.set(r.userId, BigInt(r.lastSequence));
      }
    }

    // 3. Bulk-insert Notification rows in D1-safe chunks (7 cols/row -> <=11 rows/chunk).
    const notifRows = toCreate
      .filter((id) => claimedSeq.has(id))
      .map((recipientId) => ({
        eventId,
        recipientId,
        recipientSequence: claimedSeq.get(recipientId)!,
        createdAt: event.recordedAt,
        occurredAt: event.occurredAt,
        expiresAt: event.expiresAt,
        nextSignalAt: now,
      }));
    for (const chunk of chunkForCreateMany(notifRows, 8)) {
      await prisma.notification.createMany({ data: chunk });
    }
  }

  // 4. Mark all audience rows materialized in D1-safe chunks.
  for (const idChunk of chunkForIn(uniqueIds, 4)) {
    await prisma.notificationAudience.updateMany({
      where: { eventId, recipientId: { in: idChunk }, materializedAt: null },
      data: { materializedAt: now },
    });
  }
  return toCreate.length;
}
