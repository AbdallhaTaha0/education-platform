import type { IdentityContext } from '../service.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { pushLiveSignal } from '../../notifications/live-signal.js';
import { ApiError } from '../errors.js';
import { hashPassword, verifyPassword } from '../password.js';
import { validatePassword, PASSWORD_MAX_LENGTH } from '../validation.js';
import {
  ADMIN_PERMISSIONS,
  filterValidAdminPermissions,
  isValidAdminPreset,
  normalizeAdminPermissions,
  type AdminPermission,
} from '../permissions.js';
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
      isSuperAdmin: true,
      adminPreset: true,
      adminTitle: true,
      createdByUserId: true,
      createdAt: true,
      disabledAt: true,
      disabledReason: true,
      adminPermissions: { select: { permission: true } },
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
      isSuperAdmin: Boolean(a.isSuperAdmin),
      adminPreset: a.isSuperAdmin ? 'SUPER_ADMIN' : (a.adminPreset ?? 'CUSTOM'),
      adminTitle: a.adminTitle ?? null,
      createdByUserId: a.createdByUserId ?? null,
      permissions: a.isSuperAdmin
        ? [...ADMIN_PERMISSIONS]
        : filterValidAdminPermissions(a.adminPermissions.map((g) => g.permission)),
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

async function assertActiveSuperAdmin(
  tx: { user: IdentityContext['prisma']['user'] },
  actorUserId: string,
): Promise<void> {
  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: { role: true, isSuperAdmin: true, disabledAt: true },
  });
  if (!actor || actor.role !== 'ADMIN' || !actor.isSuperAdmin || actor.disabledAt !== null) {
    throw new ApiError(403, 'SUPER_ADMIN_REQUIRED', 'Super administrator access is required.');
  }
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
      await assertActiveSuperAdmin(tx, actorUserId);
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, isSuperAdmin: true, disabledAt: true },
      });
      if (!target || target.role !== 'ADMIN') {
        throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
      }
      if (disabled) {
        if (targetUserId === actorUserId) {
          throw new ApiError(
            409,
            'CANNOT_MODIFY_SELF',
            'Administrators cannot freeze their own active account.',
          );
        }
        if (target.isSuperAdmin && target.disabledAt === null) {
          const activeSuperAdmins = await tx.user.count({
            where: { role: 'ADMIN', isSuperAdmin: true, disabledAt: null },
          });
          if (activeSuperAdmins <= 1) {
            throw new ApiError(
              409,
              'LAST_SUPER_ADMIN_PROTECTED',
              'Cannot freeze the last active super administrator account.',
            );
          }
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
      await assertActiveSuperAdmin(tx, actorUserId);
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, isSuperAdmin: true },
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
      if (target.role === 'ADMIN' && target.isSuperAdmin) {
        const activeSuperAdmins = await tx.user.count({
          where: { role: 'ADMIN', isSuperAdmin: true, disabledAt: null },
        });
        const adminActiveSessions = await tx.authSession.count({
          where: { userId: targetUserId, revokedAt: null, absoluteExpiresAt: { gt: now } },
        });
        if (activeSuperAdmins <= 1 && adminActiveSessions <= 1) {
          throw new ApiError(
            409,
            'LAST_SUPER_ADMIN_PROTECTED',
            'Cannot revoke the last active session of the last active super administrator.',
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

function parseOptionalAdminTitle(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid adminTitle.');
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 80) throw new ApiError(400, 'VALIDATION_ERROR', 'adminTitle is too long.');
  return trimmed;
}

async function verifyActorSuperAdminPassword(
  ctx: IdentityContext,
  actorUserId: string,
  rawPassword: unknown,
): Promise<void> {
  if (typeof rawPassword !== 'string' || rawPassword.length === 0 || rawPassword.length > PASSWORD_MAX_LENGTH) {
    throw new ApiError(400, 'PASSWORD_CONFIRMATION_REQUIRED', 'Please confirm your current password.');
  }
  const actor = await ctx.prisma.user.findUnique({
    where: { id: actorUserId },
    select: { role: true, isSuperAdmin: true, disabledAt: true, passwordHash: true },
  });
  if (!actor || actor.role !== 'ADMIN' || !actor.isSuperAdmin || actor.disabledAt !== null) {
    throw new ApiError(403, 'SUPER_ADMIN_REQUIRED', 'Super administrator access is required.');
  }
  const matched = await verifyPassword(actor.passwordHash, rawPassword, ctx.auth.argon2.pepper);
  if (!matched) {
    throw new ApiError(403, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
  }
}

export async function updateAdminPermissions(
  ctx: IdentityContext,
  actorUserId: string,
  targetUserId: string,
  raw: unknown,
) {
  if (!UUID_PATTERN.test(targetUserId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
  }
  if (targetUserId === actorUserId) {
    throw new ApiError(409, 'CANNOT_MODIFY_SELF', 'You cannot modify your own permissions.');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const body = raw as Record<string, unknown>;
  const adminTitle = parseOptionalAdminTitle(body.adminTitle);
  const nextIsSuperAdmin = typeof body.isSuperAdmin === 'boolean' ? body.isSuperAdmin : undefined;
  const rawPreset = body.adminPreset;
  const rawPermissions = body.permissions;

  const result = await withEntityLocks(['admin-lifecycle', `user:${targetUserId}`], async () => {
    await assertActiveSuperAdmin(ctx.prisma, actorUserId);
    const target = await ctx.prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        role: true,
        isSuperAdmin: true,
        adminPreset: true,
        adminTitle: true,
        disabledAt: true,
        adminPermissions: { select: { permission: true } },
      },
    });
    if (!target || target.role !== 'ADMIN') {
      throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
    }

    const effectiveIsSuperAdmin = nextIsSuperAdmin ?? Boolean(target.isSuperAdmin);
    if (!target.isSuperAdmin && effectiveIsSuperAdmin) {
      await verifyActorSuperAdminPassword(ctx, actorUserId, body.currentPassword);
    }

    let nextPreset: string;
    let nextPermissions: AdminPermission[];

    if (effectiveIsSuperAdmin) {
      nextPreset = 'SUPER_ADMIN';
      nextPermissions = [...ADMIN_PERMISSIONS];
    } else {
      const normalized = normalizeAdminPermissions(rawPermissions);
      if (!normalized || normalized.length === 0) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Sub-admins must have at least one permission.');
      }
      if (rawPreset !== undefined && !isValidAdminPreset(rawPreset)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid adminPreset.');
      }
      nextPreset = typeof rawPreset === 'string' ? rawPreset : 'CUSTOM';
      nextPermissions = normalized;
    }

    const beforePermissions = target.isSuperAdmin
      ? [...ADMIN_PERMISSIONS]
      : filterValidAdminPermissions(target.adminPermissions.map((g) => g.permission));

    return ctx.prisma.$transaction(async (tx) => {
      if (target.isSuperAdmin && !effectiveIsSuperAdmin && target.disabledAt === null) {
        const activeSuperAdmins = await tx.user.count({
          where: { role: 'ADMIN', isSuperAdmin: true, disabledAt: null },
        });
        if (activeSuperAdmins <= 1) {
          throw new ApiError(
            409,
            'LAST_SUPER_ADMIN_PROTECTED',
            'Cannot demote the last active super administrator.',
          );
        }
      }

      const updated = await tx.user.update({
        where: { id: targetUserId },
        data: {
          isSuperAdmin: effectiveIsSuperAdmin,
          adminPreset: nextPreset,
          ...(adminTitle !== undefined ? { adminTitle } : {}),
        },
        select: {
          id: true,
          role: true,
          isSuperAdmin: true,
          adminPreset: true,
          adminTitle: true,
        },
      });

      const grantOps = [
        tx.adminPermissionGrant.deleteMany({ where: { userId: targetUserId } }),
        ...(!effectiveIsSuperAdmin
          ? nextPermissions.map((permission) =>
              tx.adminPermissionGrant.create({
                data: { userId: targetUserId, permission, grantedByUserId: actorUserId },
              }),
            )
          : []),
      ];
      // Use array-style $transaction so Cloudflare D1 executes grant replacement as an atomic batch().
      if (typeof ctx.prisma.$transaction === 'function') {
        await ctx.prisma.$transaction(grantOps as never);
      } else {
        await Promise.all(grantOps);
      }

      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'ADMIN_PERMISSIONS_UPDATED',
          entityType: 'User',
          entityId: targetUserId,
          metadata: {
            before: {
              isSuperAdmin: Boolean(target.isSuperAdmin),
              adminPreset: target.adminPreset,
              adminTitle: target.adminTitle,
              permissions: beforePermissions,
            },
            after: {
              isSuperAdmin: effectiveIsSuperAdmin,
              adminPreset: nextPreset,
              adminTitle: updated.adminTitle,
              permissions: nextPermissions,
            },
          },
        },
      });

      return {
        user: {
          id: updated.id,
          role: updated.role,
          isSuperAdmin: Boolean(updated.isSuperAdmin),
          adminPreset: updated.adminPreset,
          adminTitle: updated.adminTitle,
          permissions: nextPermissions,
        },
      };
    });
  });

  await pushLiveSignal(targetUserId);
  return result;
}

export async function resetSubAdminPassword(
  ctx: IdentityContext,
  actorUserId: string,
  targetUserId: string,
  raw: unknown,
): Promise<{ userId: string; mustChangePassword: boolean; revokedSessions: number }> {
  if (!UUID_PATTERN.test(targetUserId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
  }
  if (targetUserId === actorUserId) {
    throw new ApiError(409, 'CANNOT_MODIFY_SELF', 'You cannot reset your own password here.');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const body = raw as Record<string, unknown>;
  await verifyActorSuperAdminPassword(ctx, actorUserId, body.currentPassword);
  const newPassword = validatePassword(body.newPassword);
  const passwordHash = await hashPassword(newPassword, ctx.auth.argon2);
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());

  const { revokedIds } = await withEntityLocks(['admin-lifecycle', `user:${targetUserId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      await assertActiveSuperAdmin(tx, actorUserId);
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, isSuperAdmin: true },
      });
      if (!target || target.role !== 'ADMIN') {
        throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
      }
      if (target.isSuperAdmin) {
        throw new ApiError(
          403,
          'SUPER_ADMIN_PROTECTED',
          'Super administrator passwords cannot be reset from this screen.',
        );
      }
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          passwordHash,
          mustChangePassword: true,
          passwordChangedAt: now,
        },
      });
      const active = await tx.authSession.findMany({
        where: { userId: targetUserId, revokedAt: null },
        select: { id: true },
      });
      const ids = active.map((s) => s.id);
      if (ids.length > 0) {
        await tx.authSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'admin-password-reset' },
        });
        for (const sidChunk of chunkForIn(ids, 4)) {
          await tx.refreshToken.updateMany({
            where: { sessionId: { in: sidChunk }, consumed: false },
            data: { consumed: true, consumedAt: now },
          });
        }
      }
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'ADMIN_PASSWORD_RESET',
          entityType: 'User',
          entityId: targetUserId,
          metadata: { revokedSessions: ids.length },
        },
      });
      return { revokedIds: ids };
    }),
  );

  await publishRevokedSessions(ctx, targetUserId, revokedIds);
  return { userId: targetUserId, mustChangePassword: true, revokedSessions: revokedIds.length };
}
