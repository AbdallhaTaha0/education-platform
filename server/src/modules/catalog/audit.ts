import type { Prisma, PrismaClient } from '@prisma/client';
import { getLogger, sanitizeForLog } from '../../logger.js';
import type { DbClient } from './types.js';

export interface AuditEntry {
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}

/** Sanitized audit writer. Metadata never carries secrets (enforced here). */
export async function audit(prisma: DbClient, entry: AuditEntry): Promise<void> {
  const client = prisma as PrismaClient;
  const metadata =
    entry.metadata === undefined
      ? undefined
      : (sanitizeForLog(entry.metadata) as Prisma.InputJsonValue);
  await client.auditEvent.create({
    data: {
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      ...(metadata === undefined ? {} : { metadata }),
    },
  });
}

/** Structured error logging for non-fatal best-effort audit writes (never silently swallowed). */
export function logAuditWriteFailure(
  err: unknown,
  entry: Pick<AuditEntry, 'action' | 'entityType' | 'entityId'>,
): void {
  getLogger().error(
    { err, action: entry.action, entityType: entry.entityType, entityId: entry.entityId },
    'audit_write_failed',
  );
}

/** Write a best-effort audit event and log a structured error if the insert fails. */
export async function auditBestEffort(prisma: DbClient, entry: AuditEntry): Promise<void> {
  try {
    await audit(prisma, entry);
  } catch (err) {
    logAuditWriteFailure(err, entry);
  }
}
