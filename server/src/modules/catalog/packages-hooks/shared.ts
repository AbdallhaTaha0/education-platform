import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { getLogger } from '../../../logger.js';
import { NOTIFICATION_RETENTION_MS, materializeNotification } from '../../notifications/store.js';
import { pushLiveSignal } from '../../notifications/live-signal.js';

export type PackageHookTrigger = 'publish' | 'archive' | 'delete' | 'update' | 'unarchive' | 'cron' | 'save';

export const SYSTEM_ACTOR = 'SYSTEM';
export const SLOT_SWEEP_PAGE = 20;
export const FULFILL_PAGE_SIZE = 25;
export const INLINE_FULFILL_BUDGET = 200;
export const INLINE_FULFILL_WALL_MS = 15_000;
export const INCOMPLETE_PURCHASE_GRACE_MS = 15 * 60 * 1000;
export const AUDIT_CHUNK_SIZE = 25;

export const CURSOR_SLOT_SWEEP = 'pkg.slotSweep';
export const CURSOR_FULFILL_SWEEP = 'pkg.fulfillSweep';

const CAIRO_END_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatCairoEndsAt(date: Date): string {
  return `${CAIRO_END_FORMATTER.format(date)} (Cairo)`;
}

export function deterministicPackageSubscriptionId(purchaseId: string, courseId: string): string {
  const hex = createHash('sha256').update(`pkg-sub:${purchaseId}:${courseId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function isUniqueError(err: unknown): boolean {
  const rec = err as { code?: unknown; message?: unknown } | null;
  const msg = typeof rec?.message === 'string' ? rec.message : '';
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
    rec?.code === 'P2002' ||
    msg.includes('UNIQUE constraint failed')
  );
}

export function isAnonymizedUser(user: {
  disabledAt: Date | null;
  disabledReason: string | null;
  email: string;
}): boolean {
  return (
    user.disabledAt !== null &&
    (user.disabledReason === 'anonymized' || user.email.endsWith('@anonymized.invalid'))
  );
}

export function parseCompositeCursor(raw: string | null): { id: string; position: number } | null {
  if (!raw) return null;
  const idx = raw.lastIndexOf(':');
  if (idx <= 0) return null;
  const id = raw.slice(0, idx);
  const pos = Number(raw.slice(idx + 1));
  if (!id || !Number.isInteger(pos) || pos < 0) return null;
  return { id, position: pos };
}

export function formatCompositeCursor(id: string, position: number): string {
  return `${id}:${position}`;
}

export async function readCursor(prisma: PrismaClient, key: string): Promise<string | null> {
  const row = await prisma.reconcileState.findUnique({ where: { key }, select: { value: true } });
  return row?.value ?? null;
}

export async function writeCursor(prisma: PrismaClient, key: string, value: string | null): Promise<void> {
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

export async function emitPackageUnlockNotification(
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
