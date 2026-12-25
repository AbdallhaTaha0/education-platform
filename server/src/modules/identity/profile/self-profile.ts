import type { IdentityContext } from '../service.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ensureRedis } from '../../../infra/redis.js';
import { logAuditWriteFailure } from '../../catalog/audit.js';
import { ApiError } from '../errors.js';
import { checkRateLimit, rateLimited } from '../rateLimit.js';
import {
  normalizeDisplayName,
  rejectPrivilegeFields,
  validatePassword,
} from '../validation.js';
import { hashPassword, verifyPassword } from '../password.js';
import { toSafeUser } from '../store.js';
import { sha256Hex } from '../tokens.js';
import { publishRevokedSessions } from './shared.js';

const PROFILE_PASSWORD_USER_LIMIT = { windowSec: 900, max: 15 };

export async function updateProfile(ctx: IdentityContext, userId: string, sessionId: string, raw: unknown) {
  rejectPrivilegeFields(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid profile.');
  const body = raw as Record<string, unknown>;
  if (Object.keys(body).some(k => !['displayName', 'password', 'currentPassword'].includes(k))) throw new ApiError(400, 'INVALID_FIELD', 'Only display name and password can be changed.');
  const displayName = body.displayName === undefined ? undefined : normalizeDisplayName(body.displayName);
  const password = body.password === undefined ? undefined : validatePassword(body.password);
  if (displayName === undefined && password === undefined) throw new ApiError(400, 'VALIDATION_ERROR', 'No changes supplied.');
  const user = await ctx.prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired.');
  if (user.role === 'STUDENT' && displayName !== undefined) {
    throw new ApiError(403, 'DISPLAY_NAME_ADMIN_ONLY', 'Ask ADMIN to update your display name.', { field: 'displayName' });
  }
  if (user.mustChangePassword && password === undefined) {
    throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your temporary password before continuing.');
  }
  if (password !== undefined) {
    if (ctx.redis && typeof ctx.redis.checkRateLimit === 'function') {
      await ensureRedis(ctx.redis);
      const userLimit = await checkRateLimit(
        ctx.redis,
        'profile-password-change',
        sha256Hex(userId),
        PROFILE_PASSWORD_USER_LIMIT,
      );
      if (!userLimit.allowed) {
        throw rateLimited(userLimit.retryAfterSec);
      }
    }
    if (
      typeof body.currentPassword !== 'string' ||
      body.currentPassword.length > 256 ||
      !(await verifyPassword(user.passwordHash, body.currentPassword, ctx.auth.argon2.pepper))
    ) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }
  }
  const passwordHash = password === undefined ? undefined : await hashPassword(password, ctx.auth.argon2);
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());
  const { user: safeUser, revokedIds } = await withEntityLocks([`user:${userId}`], async () =>
    ctx.prisma.$transaction(async tx => {
      const current = await tx.user.findUnique({ where: { id: userId } });
      const session = await tx.authSession.findUnique({ where: { id: sessionId } });
      if (!session || session.userId !== userId || session.revokedAt || session.absoluteExpiresAt <= now) throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired.');
      if (passwordHash !== undefined && current?.passwordHash !== user.passwordHash) throw new ApiError(409, 'OFFER_CHANGED', 'Account changed. Retry with the current password.');
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          ...(displayName === undefined ? {} : { displayName }),
          ...(passwordHash === undefined ? {} : { passwordHash, mustChangePassword: false, passwordChangedAt: now }),
        },
      });
      const toRevoke =
        passwordHash === undefined
          ? []
          : await tx.authSession.findMany({
              where: { userId, id: { not: sessionId }, revokedAt: null },
              select: { id: true },
            });
      if (toRevoke.length > 0) {
        await tx.authSession.updateMany({
          where: { userId, id: { not: sessionId }, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'password-change' },
        });
        if (tx.playbackReference?.updateMany) {
          await tx.playbackReference
            .updateMany({
              where: { studentId: userId, provider: 'NO_DRM', status: 'ACTIVE' },
              data: {
                status: 'TERMINATED',
                terminationStatus: 'COMPLETED',
                pendingEndReason: null,
                nextTerminationAt: null,
                endedAt: now,
              },
            })
            .catch(() => undefined);
        }
      }
      if (passwordHash !== undefined) {
        if (tx.passwordResetToken?.updateMany) {
          await tx.passwordResetToken
            .updateMany({
              where: { userId, usedAt: null },
              data: { usedAt: now },
            })
            .catch(() => undefined);
        }
        if (tx.auditEvent?.create) {
          await tx.auditEvent
            .create({
              data: {
                actorUserId: userId,
                action: 'PASSWORD_CHANGED',
                entityType: 'User',
                entityId: userId,
                metadata: { method: 'PROFILE', revokedSessions: toRevoke.length },
              },
            })
            .catch((err) => {
              logAuditWriteFailure(err, {
                action: 'PASSWORD_CHANGED',
                entityType: 'User',
                entityId: userId,
              });
            });
        }
      }
      return { user: toSafeUser(updated), revokedIds: toRevoke.map((s) => s.id) };
    }),
  );
  await publishRevokedSessions(ctx, userId, revokedIds);
  return { user: safeUser, revoked: revokedIds.length };
}
