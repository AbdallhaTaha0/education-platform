import type { IdentityContext } from '../service.js';
import { ensureRedis } from '../../../infra/redis.js';
import { pushSessionRevoked } from '../../notifications/live-signal.js';
import { ApiError } from '../errors.js';
import { SESSION_TOMBSTONE_TTL_SEC, tombstoneKey } from '../store.js';
import { rejectPrivilegeFields } from '../validation.js';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAccountStatusPayload(
  raw: unknown,
  targetUserId: string,
  notFoundMessage: string,
): { disabled: boolean; reason: string | null } {
  rejectPrivilegeFields(raw);
  if (!UUID_PATTERN.test(targetUserId)) {
    throw new ApiError(404, 'NOT_FOUND', notFoundMessage);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid account status payload.');
  }
  const body = raw as Record<string, unknown>;
  if (Object.keys(body).some((k) => !['disabled', 'reason'].includes(k))) {
    throw new ApiError(400, 'INVALID_FIELD', 'Only disabled and reason are permitted.');
  }
  if (typeof body.disabled !== 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'disabled must be a boolean.', { field: 'disabled' });
  }
  let reason: string | null = null;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Reason must be text.', { field: 'reason' });
    }
    const trimmed = body.reason.trim();
    if (trimmed.length > 300) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Reason is too long (max 300 characters).', { field: 'reason' });
    }
    reason = trimmed.length > 0 ? trimmed : null;
  }
  return { disabled: body.disabled, reason };
}

export async function publishRevokedSessions(
  ctx: IdentityContext,
  userId: string,
  revokedIds: readonly string[],
): Promise<void> {
  if (revokedIds.length === 0) return;
  if (ctx.redis) {
    try {
      await ensureRedis(ctx.redis);
      for (const sid of revokedIds) {
        if (typeof ctx.redis.setTombstone === 'function') {
          await ctx.redis.setTombstone(sid, SESSION_TOMBSTONE_TTL_SEC);
        } else {
          await ctx.redis.set(tombstoneKey(sid), '1', 'EX', SESSION_TOMBSTONE_TTL_SEC);
        }
      }
    } catch {
      // Best-effort cross-replica accelerator; DB revocation + disabledAt are authoritative.
    }
  }
  for (const sid of revokedIds) {
    await pushSessionRevoked(userId, sid).catch(() => undefined);
  }
}
