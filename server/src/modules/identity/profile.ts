import { randomBytes } from 'node:crypto';
import type { IdentityContext } from './service.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { ensureRedis } from '../../infra/redis.js';
import { getLogger } from '../../logger.js';
import { isValidEssayStorageKey } from '../assessments/essay-image.js';
import { logAuditWriteFailure } from '../catalog/audit.js';
import { pushSessionRevoked } from '../notifications/live-signal.js';
import { ApiError } from './errors.js';
import { ADMIN_PASSWORD_RESET_LIMIT, checkRateLimit, rateLimited } from './rateLimit.js';
import {
  normalizeDisplayName,
  PASSWORD_MAX_LENGTH,
  rejectPrivilegeFields,
  validatePassword,
} from './validation.js';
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
      ...(search ? { OR: [{ displayName: { contains: search } }, { email: { contains: search } }, { phone: { contains: search } }] } : {}),
    },
    orderBy: { id: 'asc' },
    take: limit + 1,
    select: { id: true, displayName: true, email: true, phone: true, createdAt: true, disabledAt: true, disabledReason: true },
  });
  return { students: students.slice(0, limit), nextCursor: students.length > limit ? students[limit - 1]!.id : null };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  rejectPrivilegeFields(raw);
  if (!UUID_PATTERN.test(targetUserId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Administrator not found.');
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
      await pushSessionRevoked(targetUserId, sid).catch(() => undefined);
    }
  }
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
    if (ctx.redis) {
      try {
        await ensureRedis(ctx.redis);
        if (typeof ctx.redis.setTombstone === 'function') {
          await ctx.redis.setTombstone(sessionId, SESSION_TOMBSTONE_TTL_SEC);
        } else {
          await ctx.redis.set(tombstoneKey(sessionId), '1', 'EX', SESSION_TOMBSTONE_TTL_SEC);
        }
      } catch {
        // Best-effort cross-replica accelerator; DB revocation is authoritative.
      }
    }
    await pushSessionRevoked(targetUserId, sessionId).catch(() => undefined);
  }

  return { userId: targetUserId, sessionId, revoked: true, alreadyRevoked };
}

/** Read-only admin wallet/ledger/purchase inspection (OD-2=A: no write/adjustment routes). */
export async function readStudentWalletAdmin(ctx: IdentityContext, studentId: string) {
  if (!UUID_PATTERN.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  const student = await ctx.prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true, displayName: true, email: true },
  });
  if (!student || student.role !== 'STUDENT') {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  const wallet = await ctx.prisma.wallet.findUnique({
    where: { userId: studentId },
    select: { id: true, balancePiastres: true, updatedAt: true },
  });
  const [ledgerAgg, entries, purchases, packagePurchases] = await Promise.all([
    wallet && ctx.prisma.walletLedgerEntry?.aggregate
      ? ctx.prisma.walletLedgerEntry.aggregate({
          where: { walletId: wallet.id },
          _sum: { amountPiastres: true },
        })
      : Promise.resolve({ _sum: { amountPiastres: 0 } }),
    wallet
      ? ctx.prisma.walletLedgerEntry.findMany({
          where: { walletId: wallet.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
          select: {
            id: true,
            amountPiastres: true,
            entryType: true,
            refType: true,
            refId: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    ctx.prisma.purchase.findMany({
      where: { studentId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        courseId: true,
        planId: true,
        pricePiastres: true,
        accessMode: true,
        durationDays: true,
        accessEndsAt: true,
        createdAt: true,
      },
    }),
    ctx.prisma.packagePurchase?.findMany
      ? ctx.prisma.packagePurchase.findMany({
          where: { studentId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
          select: {
            id: true,
            packageId: true,
            titleAr: true,
            titleEn: true,
            pricePiastres: true,
            endsAt: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const balancePiastres = wallet?.balancePiastres ?? 0;
  const ledgerBalancePiastres = ledgerAgg._sum.amountPiastres ?? 0;
  return {
    readOnly: true as const,
    studentId: student.id,
    balancePiastres,
    ledgerBalancePiastres,
    matches: balancePiastres === ledgerBalancePiastres,
    updatedAt: wallet ? wallet.updatedAt.toISOString() : null,
    entries: entries.map((e) => ({
      id: e.id,
      amountPiastres: e.amountPiastres,
      entryType: e.entryType,
      refType: e.refType,
      refId: e.refId,
      createdAt: e.createdAt.toISOString(),
    })),
    purchases: purchases.map((p) => ({
      id: p.id,
      courseId: p.courseId,
      planId: p.planId,
      pricePiastres: p.pricePiastres,
      accessMode: p.accessMode,
      durationDays: p.durationDays,
      accessEndsAt: p.accessEndsAt ? p.accessEndsAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    })),
    packagePurchases: packagePurchases.map((p) => ({
      id: p.id,
      packageId: p.packageId,
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      pricePiastres: p.pricePiastres,
      endsAt: p.endsAt.toISOString(),
      createdAt: p.createdAt.toISOString(),
    })),
  };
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

function anonymizedPhoneForStudent(studentId: string): string {
  const hex = studentId.replace(/-/g, '').slice(0, 12);
  const digits = (BigInt(`0x${hex}`) % 10_000_000_000n).toString().padStart(10, '0');
  return `+20000${digits}`;
}

function extractEssayImageKeys(answers: unknown, studentId: string): string[] {
  if (!Array.isArray(answers)) return [];
  const prefix = `essay-answers/${studentId}/`;
  const keys: string[] = [];
  for (const item of answers) {
    if (!item || typeof item !== 'object') continue;
    const image = (item as { image?: unknown }).image;
    if (!image || typeof image !== 'object') continue;
    const key = (image as { storageKey?: unknown }).storageKey;
    if (typeof key === 'string' && key.startsWith(prefix) && isValidEssayStorageKey(key)) {
      keys.push(key);
    }
  }
  return keys;
}

export interface AnonymizeStudentResult {
  studentId: string;
  anonymizedAt: string;
  revokedSessions: number;
  revokedSubscriptions: number;
  deletedProofCount: number;
  deletedEssayImageCount: number;
}

/**
 * Audited, step-up verified student account anonymization (privacy deletion).
 * Scrubs all student PII across User/StudentProfile/RechargeRequest/RechargeProof,
 * revokes active sessions, subscriptions, and playback, deletes private R2 objects
 * best-effort, and preserves append-only financial/ledger records.
 */
export async function anonymizeStudent(
  ctx: IdentityContext,
  adminUserId: string,
  studentId: string,
  rawBody: unknown,
): Promise<AnonymizeStudentResult> {
  rejectPrivilegeFields(rawBody);
  if (!UUID_PATTERN.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid anonymization request.');
  }
  const body = rawBody as Record<string, unknown>;
  if (Object.keys(body).some((k) => !['adminPassword', 'reason'].includes(k))) {
    throw new ApiError(400, 'INVALID_FIELD', 'Only adminPassword and reason are permitted.');
  }
  const adminPassword = body['adminPassword'];
  if (
    typeof adminPassword !== 'string' ||
    adminPassword.length === 0 ||
    adminPassword.length > PASSWORD_MAX_LENGTH
  ) {
    throw new ApiError(403, 'INVALID_ADMIN_PASSWORD', 'Admin password is incorrect.');
  }
  const rawReason = body['reason'];
  if (typeof rawReason !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Reason is required (3 to 300 characters).', {
      field: 'reason',
    });
  }
  const reason = rawReason.trim();
  if (reason.length < 3 || reason.length > 300) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Reason must be between 3 and 300 characters.', {
      field: 'reason',
    });
  }

  if (ctx.redis && typeof ctx.redis.checkRateLimit === 'function') {
    await ensureRedis(ctx.redis);
    const rl = await checkRateLimit(
      ctx.redis,
      'admin-student-anonymize:actor',
      adminUserId,
      ADMIN_PASSWORD_RESET_LIMIT,
    );
    if (!rl.allowed) {
      throw rateLimited(rl.retryAfterSec);
    }
  }

  // Step-up authentication: verify the acting admin's password.
  const admin = await ctx.prisma.user.findUnique({
    where: { id: adminUserId },
    select: { id: true, role: true, passwordHash: true },
  });
  if (!admin || admin.role !== 'ADMIN') {
    throw new ApiError(403, 'FORBIDDEN', 'Admin access is required.');
  }
  const verified = await verifyPassword(
    admin.passwordHash,
    adminPassword,
    ctx.auth.argon2.pepper,
  );
  if (!verified) {
    throw new ApiError(403, 'INVALID_ADMIN_PASSWORD', 'Admin password is incorrect.');
  }

  // Pre-validate target before hashing an unusable replacement password.
  const preTarget = await ctx.prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true, email: true, disabledReason: true },
  });
  if (!preTarget) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (preTarget.role !== 'STUDENT') {
    throw new ApiError(403, 'FORBIDDEN', 'Only student accounts can be anonymized.');
  }
  if (preTarget.disabledReason === 'anonymized' && preTarget.email.endsWith('@anonymized.invalid')) {
    throw new ApiError(409, 'STUDENT_ALREADY_ANONYMIZED', 'Student account has already been anonymized.');
  }

  const anonymizedEmail = `deleted-${studentId}@anonymized.invalid`;
  const anonymizedPhone = anonymizedPhoneForStudent(studentId);
  const unusablePasswordHash = await hashPassword(randomBytes(32).toString('hex'), ctx.auth.argon2);
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());

  const outcome = await withEntityLocks([`user:${studentId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, email: true, disabledReason: true },
      });
      if (!target) {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (target.role !== 'STUDENT') {
        throw new ApiError(403, 'FORBIDDEN', 'Only student accounts can be anonymized.');
      }
      if (target.disabledReason === 'anonymized' && target.email.endsWith('@anonymized.invalid')) {
        throw new ApiError(
          409,
          'STUDENT_ALREADY_ANONYMIZED',
          'Student account has already been anonymized.',
        );
      }

      // Step 1: Freeze account immediately (without setting terminal anonymized markers yet so
      // a mid-flight failure under non-atomic D1 remains safely retryable) and revoke active
      // sessions, tokens, playback, and subscriptions.
      await tx.user.update({
        where: { id: studentId },
        data: { disabledAt: now },
      });

      const activeSessions = await tx.authSession.findMany({
        where: { userId: studentId, revokedAt: null },
        select: { id: true },
      });
      const revokedIds = activeSessions.map((s) => s.id);
      if (revokedIds.length > 0) {
        await tx.authSession.updateMany({
          where: { userId: studentId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'account-anonymized' },
        });
        for (const sidChunk of chunkForIn(revokedIds, 4)) {
          await tx.refreshToken.updateMany({
            where: { sessionId: { in: sidChunk }, consumed: false },
            data: { consumed: true, consumedAt: now },
          });
        }
      }

      if (tx.passwordResetToken?.updateMany) {
        await tx.passwordResetToken.updateMany({
          where: { userId: studentId, usedAt: null },
          data: { usedAt: now },
        });
        await tx.passwordResetToken.updateMany({
          where: { userId: studentId, requestedIp: { not: null } },
          data: { requestedIp: null },
        });
      }

      if (tx.playbackReference?.updateMany) {
        await tx.playbackReference.updateMany({
          where: { studentId, provider: 'NO_DRM', status: 'ACTIVE' },
          data: {
            status: 'TERMINATED',
            terminationStatus: 'COMPLETED',
            pendingEndReason: null,
            nextTerminationAt: null,
            endedAt: now,
          },
        });
      }

      let revokedSubscriptions = 0;
      if (tx.subscription?.updateMany) {
        const subRes = await tx.subscription.updateMany({
          where: { studentId, revokedAt: null },
          data: {
            revokedAt: now,
            revokedByUserId: adminUserId,
            revokedReason: 'account_anonymized',
          },
        });
        revokedSubscriptions = subRes.count;
      }

      // Step 2: Collect all private R2 object keys BEFORE nulling RechargeProof.storageKey and
      // persist DELETE markers in MaterialObject so cron guarantees eventual R2 cleanup on crash.
      const proofRows = tx.rechargeProof?.findMany
        ? await tx.rechargeProof.findMany({
            where: {
              request: { studentId },
              OR: [{ bytes: { not: null } }, { storageKey: { not: null } }],
            },
            select: { requestId: true, storageKey: true },
          })
        : [];
      const proofStorageKeys = proofRows
        .map((p) => p.storageKey)
        .filter((k): k is string => typeof k === 'string' && k.length > 0);

      const essayKeySet = new Set<string>();
      if (tx.assessmentSubmission?.findMany) {
        const submissions = await tx.assessmentSubmission.findMany({
          where: { studentId },
          select: { answers: true },
        });
        for (const sub of submissions) {
          for (const key of extractEssayImageKeys(sub.answers, studentId)) {
            essayKeySet.add(key);
          }
        }
      }
      if (tx.materialObject?.findMany) {
        const mats = await tx.materialObject.findMany({
          where: { storageKey: { startsWith: `essay-answers/${studentId}/` } },
          select: { storageKey: true },
        });
        for (const m of mats) {
          essayKeySet.add(m.storageKey);
        }
      }
      const essayStorageKeys = [...essayKeySet];
      const allKeysToMark = [...new Set([...proofStorageKeys, ...essayStorageKeys])];
      if (allKeysToMark.length > 0 && tx.materialObject) {
        for (const storageKey of allKeysToMark) {
          if (typeof tx.materialObject.upsert === 'function') {
            await tx.materialObject.upsert({
              where: { storageKey },
              create: { storageKey, state: 'DELETE' },
              update: { state: 'DELETE' },
            });
          } else if (typeof tx.materialObject.updateMany === 'function') {
            await tx.materialObject.updateMany({
              where: { storageKey },
              data: { state: 'DELETE' },
            });
          }
        }
      }

      // Step 3: Scrub StudentProfile, RechargeProof, and RechargeRequest PII while preserving
      // append-only financial/ledger records.
      if (tx.studentProfile?.updateMany) {
        await tx.studentProfile.updateMany({
          where: { userId: studentId },
          data: {
            parentPhone: '+20000000000',
            nationalIdCipher: null,
            nationalIdFingerprint: null,
            nationalIdLast4: null,
            schoolName: null,
          },
        });
      }

      if (proofRows.length > 0 && tx.rechargeProof?.updateMany) {
        for (const reqChunk of chunkForIn(
          proofRows.map((p) => p.requestId),
          4,
        )) {
          await tx.rechargeProof.updateMany({
            where: { requestId: { in: reqChunk } },
            data: { bytes: null, storageKey: null, cleanedAt: now },
          });
        }
      }
      if (tx.rechargeRequest?.updateMany) {
        await tx.rechargeRequest.updateMany({
          where: { studentId },
          data: {
            senderName: 'Deleted Student',
            senderPhone: '+20000000000',
            proofFilename: 'redacted',
          },
        });
      }

      // Step 4 (Terminal): Commit User PII scrub + anonymized marker and mandatory AuditEvent.
      await tx.user.update({
        where: { id: studentId },
        data: {
          email: anonymizedEmail,
          phone: anonymizedPhone,
          displayName: 'Deleted Student',
          passwordHash: unusablePasswordHash,
          mustChangePassword: false,
          disabledAt: now,
          disabledReason: 'anonymized',
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: adminUserId,
          action: 'STUDENT_ANONYMIZED',
          entityType: 'User',
          entityId: studentId,
          metadata: {
            reason,
            revokedSessions: revokedIds.length,
            revokedSubscriptions,
            deletedProofCount: proofRows.length,
            deletedEssayImageCount: essayStorageKeys.length,
          },
        },
      });

      return {
        revokedIds,
        revokedSubscriptions,
        deletedProofCount: proofRows.length,
        proofStorageKeys,
        essayStorageKeys,
      };
    }),
  );

  // Step 5 (Post-commit best-effort): Push session tombstones + WS disconnects, then delete
  // private R2 objects (leaving MaterialObject in state='DELETE' on failure for cron retry).
  if (outcome.revokedIds.length > 0) {
    if (ctx.redis) {
      try {
        await ensureRedis(ctx.redis);
        for (const sid of outcome.revokedIds) {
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
    for (const sid of outcome.revokedIds) {
      await pushSessionRevoked(studentId, sid).catch(() => undefined);
    }
  }

  const allObjectKeys = [...new Set([...outcome.proofStorageKeys, ...outcome.essayStorageKeys])];
  if (allObjectKeys.length > 0 && ctx.storage) {
    for (const storageKey of allObjectKeys) {
      try {
        await ctx.storage.deleteObject(storageKey);
        if (ctx.prisma.materialObject?.deleteMany) {
          await ctx.prisma.materialObject
            .deleteMany({ where: { storageKey } })
            .catch(() => undefined);
        }
      } catch (err) {
        getLogger().warn({ err, studentId }, 'anonymize_storage_delete_failed');
      }
    }
  }

  return {
    studentId,
    anonymizedAt: now.toISOString(),
    revokedSessions: outcome.revokedIds.length,
    revokedSubscriptions: outcome.revokedSubscriptions,
    deletedProofCount: outcome.deletedProofCount,
    deletedEssayImageCount: outcome.essayStorageKeys.length,
  };
}
