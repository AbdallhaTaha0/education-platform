import type { IdentityContext } from '../service.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ApiError } from '../errors.js';
import {
  parseAccountStatusPayload,
  publishRevokedSessions,
  UUID_PATTERN,
} from './shared.js';

export async function listAdmins(ctx: IdentityContext, query: Record<string, unknown>) {
  const search = typeof query.q === 'string' ? query.q.trim() : '';
  const status = typeof query.status === 'string' ? query.status.trim() : 'all';
  if (!['all', 'active', 'disabled'].includes(status)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid status filter.');
  }
  if (search.length > 100) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid search.');
  }
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());
  const admins = await ctx.prisma.user.findMany({
    where: {
      role: 'ADMIN',
      ...(status === 'active' ? { disabledAt: null } : status === 'disabled' ? { disabledAt: { not: null } } : {}),
      ...(search ? { OR: [{ displayName: { contains: search } }, { email: { contains: search } }, { phone: { contains: search } }] } : {}),
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
    select: {
      id: true,
      displayName: true,
      email: true,
      phone: true,
      role: true,
      createdAt: true,
      disabledAt: true,
      disabledReason: true,
      sessions: {
        where: { revokedAt: null, absoluteExpiresAt: { gt: now } },
        orderBy: { lastUsedAt: 'desc' },
        select: { id: true, createdAt: true, lastUsedAt: true, absoluteExpiresAt: true },
      },
    },
  });
  return {
    users: admins.map((a) => ({
      id: a.id,
      displayName: a.displayName,
      email: a.email,
      phone: a.phone,
      role: a.role,
      createdAt: a.createdAt.toISOString(),
      disabledAt: a.disabledAt ? a.disabledAt.toISOString() : null,
      disabledReason: a.disabledReason,
      activeSessions: a.sessions.map((s) => ({
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        absoluteExpiresAt: s.absoluteExpiresAt.toISOString(),
      })),
    })),
  };
}

export async function setAdminAccountStatus(
  ctx: IdentityContext,
  actorUserId: string,
  targetUserId: string,
  raw: unknown,
): Promise<{ user: { id: string; role: string; disabledAt: Date | null; disabledReason: string | null }; revokedSessions: number }> {
  const { disabled, reason } = parseAccountStatusPayload(raw, targetUserId, 'Administrator not found.');
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());

  const { user, revokedIds } = await withEntityLocks(['admin-lifecycle', `user:${targetUserId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, disabledAt: true },
      });
      if (!target || target.role !== 'ADMIN') {
        throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
      }
      if (disabled) {
        const activeAdmins = await tx.user.count({
          where: { role: 'ADMIN', disabledAt: null },
        });
        if (target.disabledAt === null && activeAdmins <= 1) {
          throw new ApiError(
            409,
            'LAST_ADMIN_PROTECTED',
            'Cannot freeze the last active administrator account.',
          );
        }
        if (targetUserId === actorUserId) {
          throw new ApiError(
            409,
            'LAST_ADMIN_PROTECTED',
            'Administrators cannot freeze their own active account.',
          );
        }
      }
      const updated = await tx.user.update({
        where: { id: targetUserId },
        data: {
          disabledAt: disabled ? now : null,
          disabledReason: disabled ? reason : null,
        },
        select: { id: true, role: true, disabledAt: true, disabledReason: true },
      });
      let revokedSessionIds: string[] = [];
      if (disabled) {
        const active = await tx.authSession.findMany({
          where: { userId: targetUserId, revokedAt: null },
          select: { id: true },
        });
        revokedSessionIds = active.map((s) => s.id);
        if (revokedSessionIds.length > 0) {
          await tx.authSession.updateMany({
            where: { userId: targetUserId, revokedAt: null },
            data: { revokedAt: now, revokeReason: 'admin-account-disabled' },
          });
          for (const sidChunk of chunkForIn(revokedSessionIds, 4)) {
            await tx.refreshToken.updateMany({
              where: { sessionId: { in: sidChunk }, consumed: false },
              data: { consumed: true, consumedAt: now },
            });
          }
        }
      }
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: disabled ? 'ADMIN_ACCOUNT_DISABLED' : 'ADMIN_ACCOUNT_ENABLED',
          entityType: 'User',
          entityId: targetUserId,
          metadata: { disabled, ...(reason ? { reason } : {}), revokedSessions: revokedSessionIds.length },
        },
      });
      return { user: updated, revokedIds: revokedSessionIds };
    }),
  );

  await publishRevokedSessions(ctx, targetUserId, revokedIds);
  return { user, revokedSessions: revokedIds.length };
}

export async function revokeUserSession(
  ctx: IdentityContext,
  actorUserId: string,
  targetUserId: string,
  sessionId: string,
): Promise<{ userId: string; sessionId: string; revoked: boolean; alreadyRevoked: boolean }> {
  if (!UUID_PATTERN.test(targetUserId) || !UUID_PATTERN.test(sessionId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Session not found.');
  }
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());
  const { alreadyRevoked } = await withEntityLocks(['admin-lifecycle', `user:${targetUserId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true },
      });
      if (!target) {
        throw new ApiError(404, 'NOT_FOUND', 'User not found.');
      }
      const session = await tx.authSession.findUnique({
        where: { id: sessionId },
        select: { id: true, userId: true, revokedAt: true, absoluteExpiresAt: true },
      });
      if (!session || session.userId !== targetUserId) {
        throw new ApiError(404, 'NOT_FOUND', 'Session not found.');
      }
      if (session.revokedAt !== null) {
        return { alreadyRevoked: true };
      }
      if (target.role === 'ADMIN') {
        const activeAdmins = await tx.user.count({
          where: { role: 'ADMIN', disabledAt: null },
        });
        const adminActiveSessions = await tx.authSession.count({
          where: { userId: targetUserId, revokedAt: null, absoluteExpiresAt: { gt: now } },
        });
        if (activeAdmins <= 1 && adminActiveSessions <= 1) {
          throw new ApiError(
            409,
            'LAST_ADMIN_PROTECTED',
            'Cannot revoke the last active session of the last active administrator.',
          );
        }
      }
      await tx.authSession.update({
        where: { id: sessionId },
        data: { revokedAt: now, revokeReason: 'admin-revoked' },
      });
      await tx.refreshToken.updateMany({
        where: { sessionId, consumed: false },
        data: { consumed: true, consumedAt: now },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'USER_SESSION_REVOKED',
          entityType: 'AuthSession',
          entityId: sessionId,
          metadata: { targetUserId, targetRole: target.role },
        },
      });
      return { alreadyRevoked: false };
    }),
  );

  if (!alreadyRevoked) {
    await publishRevokedSessions(ctx, targetUserId, [sessionId]);
  }

  return { userId: targetUserId, sessionId, revoked: true, alreadyRevoked };
}
