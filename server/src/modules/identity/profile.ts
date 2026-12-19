import type { IdentityContext } from './service.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { ensureRedis } from '../../infra/redis.js';
import { pushSessionRevoked } from '../notifications/live-signal.js';
import { ApiError } from './errors.js';
import { checkRateLimit, rateLimited } from './rateLimit.js';
import { normalizeDisplayName, rejectPrivilegeFields, validatePassword } from './validation.js';
import { hashPassword, verifyPassword } from './password.js';
import { SESSION_TOMBSTONE_TTL_SEC, tombstoneKey, toSafeUser } from './store.js';
import { sha256Hex } from './tokens.js';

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
      !(await verifyPassword(user.passwordHash, body.currentPassword))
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
            .catch(() => undefined);
        }
      }
      return { user: toSafeUser(updated), revokedIds: toRevoke.map((s) => s.id) };
    }),
  );
  if (revokedIds.length > 0) {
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
        // Best-effort cross-replica accelerator; DB revocation is authoritative.
      }
    }
    for (const sid of revokedIds) {
      await pushSessionRevoked(userId, sid).catch(() => undefined);
    }
  }
  return { user: safeUser, revoked: revokedIds.length };
}

export async function studentDirectory(ctx: IdentityContext, query: Record<string, unknown>) {
  const search = typeof query.q === 'string' ? query.q.trim() : ''; const after = typeof query.cursor === 'string' ? query.cursor : '';
  const status = typeof query.status === 'string' ? query.status.trim() : 'all';
  if (!['all', 'active', 'disabled'].includes(status)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid status filter.');
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (typeof query.limit !== 'undefined' && (typeof query.limit !== 'string' || !/^[1-9]\d*$/.test(query.limit) || limit > 50)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid page size.');
  if (search.length > 100 || (after && !/^[0-9a-f-]{36}$/i.test(after))) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid search or cursor.');
  const students = await ctx.prisma.user.findMany({
    where: {
      role: 'STUDENT',
      ...(status === 'active' ? { disabledAt: null } : status === 'disabled' ? { disabledAt: { not: null } } : {}),
      ...(after ? { id: { gt: after } } : {}),
      ...(search ? { OR: [{ displayName: { contains: search } }, { email: { contains: search } }] } : {}),
    },
    orderBy: { id: 'asc' },
    take: limit + 1,
    select: { id: true, displayName: true, email: true, createdAt: true, disabledAt: true, disabledReason: true },
  });
  return { students: students.slice(0, limit), nextCursor: students.length > limit ? students[limit - 1]!.id : null };
}

export async function setStudentAccountStatus(
  ctx: IdentityContext,
  adminUserId: string,
  studentId: string,
  raw: unknown,
): Promise<{ student: { id: string; disabledAt: Date | null; disabledReason: string | null }; revokedSessions: number }> {
  rejectPrivilegeFields(raw);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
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
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());
  const disabled = body.disabled;
  const { student, revokedIds } = await withEntityLocks([`user:${studentId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true },
      });
      if (!target || target.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      const updated = await tx.user.update({
        where: { id: studentId },
        data: {
          disabledAt: disabled ? now : null,
          disabledReason: disabled ? reason : null,
        },
        select: { id: true, disabledAt: true, disabledReason: true },
      });
      let revokedSessionIds: string[] = [];
      if (disabled) {
        const active = await tx.authSession.findMany({
          where: { userId: studentId, revokedAt: null },
          select: { id: true },
        });
        revokedSessionIds = active.map((s) => s.id);
        if (revokedSessionIds.length > 0) {
          await tx.authSession.updateMany({
            where: { userId: studentId, revokedAt: null },
            data: { revokedAt: now, revokeReason: 'account-disabled' },
          });
          for (const sidChunk of chunkForIn(revokedSessionIds, 4)) {
            await tx.refreshToken.updateMany({
              where: { sessionId: { in: sidChunk }, consumed: false },
              data: { consumed: true, consumedAt: now },
            });
          }
        }
        if (tx.playbackReference?.updateMany) {
          await tx.playbackReference
            .updateMany({
              where: { studentId, provider: 'NO_DRM', status: 'ACTIVE' },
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
      await tx.auditEvent.create({
        data: {
          actorUserId: adminUserId,
          action: disabled ? 'STUDENT_ACCOUNT_DISABLED' : 'STUDENT_ACCOUNT_ENABLED',
          entityType: 'User',
          entityId: studentId,
          metadata: { disabled, ...(reason ? { reason } : {}), revokedSessions: revokedSessionIds.length },
        },
      });
      return { student: updated, revokedIds: revokedSessionIds };
    }),
  );
  if (revokedIds.length > 0) {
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
      await pushSessionRevoked(studentId, sid).catch(() => undefined);
    }
  }
  return { student, revokedSessions: revokedIds.length };
}
