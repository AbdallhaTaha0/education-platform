import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  runEmailInBackground,
  sendEmail,
  type EmailConfig,
} from '../../infra/email.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { ensureRedis } from '../../infra/redis.js';
import { getLogger } from '../../logger.js';
import { pushSessionRevoked } from '../notifications/live-signal.js';
import { recordPasswordChanged } from '../notifications/producers.js';
import { logAuditWriteFailure } from '../catalog/audit.js';
import { ApiError } from './errors.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  ADMIN_PASSWORD_RESET_LIMIT,
  PASSWORD_RESET_ID_LIMIT,
  checkRateLimit,
  rateLimited,
} from './rateLimit.js';
import type { IdentityContext } from './service.js';
import { SESSION_TOMBSTONE_TTL_SEC, tombstoneKey } from './store.js';
import { sha256Hex } from './tokens.js';
import {
  PASSWORD_MAX_LENGTH,
  normalizeEmail,
  normalizePhone,
  rejectPrivilegeFields,
  validatePassword,
} from './validation.js';

const TEMP_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TEMP_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const TEMP_DIGITS = '23456789';
const TEMP_ALPHABET = TEMP_UPPER + TEMP_LOWER + TEMP_DIGITS;
const TEMP_PASSWORD_LENGTH = 14;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const RESET_TOKEN_RETENTION_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generate a 14-char temporary password using crypto.randomInt from an
 * unambiguous alphabet (no 0/O/1/l/I). Never log the returned value.
 */
export function generateTemporaryPassword(): string {
  const chars: string[] = [
    TEMP_UPPER[randomInt(TEMP_UPPER.length)]!,
    TEMP_LOWER[randomInt(TEMP_LOWER.length)]!,
    TEMP_DIGITS[randomInt(TEMP_DIGITS.length)]!,
  ];
  while (chars.length < TEMP_PASSWORD_LENGTH) {
    chars.push(TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)]!);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}

async function setSessionTombstones(
  ctx: IdentityContext,
  sessionIds: string[],
  userId?: string,
): Promise<void> {
  if (sessionIds.length === 0) return;
  await ensureRedis(ctx.redis);
  for (const sid of sessionIds) {
    if (typeof ctx.redis.setTombstone === 'function') {
      await ctx.redis.setTombstone(sid, SESSION_TOMBSTONE_TTL_SEC);
    } else {
      await ctx.redis.set(tombstoneKey(sid), '1', 'EX', SESSION_TOMBSTONE_TTL_SEC);
    }
    if (userId) {
      await pushSessionRevoked(userId, sid);
    }
  }
}

function defaultEmailConfig(ctx: IdentityContext): EmailConfig {
  return (
    ctx.auth.email ?? {
      driver: 'console',
      fromAddress: 'no-reply@fayqedu.com',
      fromName: 'FAYQ',
      appPublicUrl: ctx.auth.allowedOrigins[0] ?? 'https://fayqedu.com',
    }
  );
}

/**
 * Phase A: Admin-assisted password reset for STUDENT accounts only.
 * Requires step-up verification of the admin's own password, revokes all
 * student sessions, sets mustChangePassword=true, records an AuditEvent,
 * and notifies the student in-app. Never logs the temporary password.
 */
export async function adminResetStudentPassword(
  ctx: IdentityContext,
  adminUserId: string,
  studentId: string,
  rawBody: unknown,
  ip: string | undefined,
): Promise<{ temporaryPassword: string }> {
  rejectPrivilegeFields(rawBody);
  if (!UUID_RE.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid password reset request.');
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
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Admin password is incorrect.');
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

  // Per-admin rate limit (10/hour per admin) in addition to IP middleware limit.
  await ensureRedis(ctx.redis);
  const rl = await checkRateLimit(
    ctx.redis,
    'admin-password-reset:actor',
    adminUserId,
    ADMIN_PASSWORD_RESET_LIMIT,
  );
  if (!rl.allowed) {
    throw rateLimited(rl.retryAfterSec);
  }

  // Step-up: verify admin's own password.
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
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Admin password is incorrect.');
  }

  // Target must exist and must be a STUDENT (admins cannot reset admins via Phase A).
  const target = await ctx.prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true },
  });
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (target.role !== 'STUDENT') {
    throw new ApiError(403, 'FORBIDDEN', 'Administrators cannot reset another administrator password.');
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword, ctx.auth.argon2);
  const nowMs = ctx.clock ? ctx.clock() : Date.now();
  const now = new Date(nowMs);

  const revokedIds = await withEntityLocks([`user:${studentId}`], () =>
    ctx.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, disabledReason: true },
      });
      if (!current) throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      if (current.role !== 'STUDENT') {
        throw new ApiError(403, 'FORBIDDEN', 'Administrators cannot reset another administrator password.');
      }
      if (current.disabledReason === 'anonymized') {
        throw new ApiError(409, 'STUDENT_ALREADY_ANONYMIZED', 'Cannot reset password for an anonymized student.');
      }
      const activeSessions = await tx.authSession.findMany({
        where: { userId: studentId, revokedAt: null },
        select: { id: true },
      });
      if (activeSessions.length > 0) {
        await tx.authSession.updateMany({
          where: { userId: studentId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'admin-password-reset' },
        });
      }
      await tx.passwordResetToken.updateMany({
        where: { userId: studentId, usedAt: null },
        data: { usedAt: now },
      });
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
      await tx.user.update({
        where: { id: studentId },
        data: {
          passwordHash,
          mustChangePassword: true,
          passwordChangedAt: now,
        },
      });
      await tx.auditEvent
        .create({
          data: {
            actorUserId: adminUserId,
            action: 'ADMIN_PASSWORD_RESET',
            entityType: 'User',
            entityId: studentId,
            metadata: {
              method: 'ADMIN',
              reason,
              ip: ip ?? null,
            },
          },
        })
        .catch((err) => {
          logAuditWriteFailure(err, {
            action: 'ADMIN_PASSWORD_RESET',
            entityType: 'User',
            entityId: studentId,
          });
        });
      return activeSessions.map((s) => s.id);
    }),
  );

  await setSessionTombstones(ctx, revokedIds, studentId);
  await recordPasswordChanged(ctx.prisma, studentId, 'ADMIN', now).catch(() => undefined);

  return { temporaryPassword };
}

function normalizeRecoveryIdentifier(raw: unknown): { kind: 'email' | 'phone'; value: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  if (trimmed.includes('@')) {
    try {
      return { kind: 'email', value: normalizeEmail(trimmed) };
    } catch {
      return null;
    }
  }
  try {
    return { kind: 'phone', value: normalizePhone(trimmed) };
  } catch {
    return null;
  }
}

/**
 * Phase B: Request a self-service password reset link by email or phone.
 * Applies to BOTH STUDENT and ADMIN accounts. Always responds `{ ok: true }`
 * with uniform shape so attackers cannot enumerate registered accounts.
 */
export async function requestPasswordReset(
  ctx: IdentityContext,
  rawBody: unknown,
  ip: string | undefined,
): Promise<{ ok: true }> {
  rejectPrivilegeFields(rawBody);
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Identifier is required.', { field: 'identifier' });
  }
  const body = rawBody as Record<string, unknown>;
  const rawIdentifier = body['identifier'];
  if (typeof rawIdentifier !== 'string' || rawIdentifier.trim().length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Identifier is required.', { field: 'identifier' });
  }

  const normalized = normalizeRecoveryIdentifier(rawIdentifier);
  // Key per-identifier rate limit BEFORE user lookup so known and unknown
  // identifiers behave identically.
  const idRateKey = sha256Hex(normalized ? `${normalized.kind}:${normalized.value}` : rawIdentifier.trim().toLowerCase());
  await ensureRedis(ctx.redis);
  const idLimit = await checkRateLimit(
    ctx.redis,
    'password-reset-id',
    idRateKey,
    PASSWORD_RESET_ID_LIMIT,
  );
  if (!idLimit.allowed) {
    throw rateLimited(idLimit.retryAfterSec);
  }

  if (!normalized) {
    return { ok: true };
  }

  const user = await ctx.prisma.user.findUnique({
    where: normalized.kind === 'email' ? { email: normalized.value } : { phone: normalized.value },
    select: { id: true, email: true, displayName: true, disabledAt: true },
  });

  if (!user || Boolean(user.disabledAt)) {
    return { ok: true };
  }

  const userLimit = await checkRateLimit(
    ctx.redis,
    'password-reset-user',
    sha256Hex(user.id),
    PASSWORD_RESET_ID_LIMIT,
  );
  if (!userLimit.allowed) {
    return { ok: true };
  }

  const nowMs = ctx.clock ? ctx.clock() : Date.now();
  const now = new Date(nowMs);
  const expiresAt = new Date(nowMs + RESET_TOKEN_TTL_MS);
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);

  try {
    await withEntityLocks([`user:${user.id}`], () =>
      ctx.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });
        await tx.passwordResetToken.create({
          data: {
            id: randomUUID(),
            userId: user.id,
            tokenHash,
            expiresAt,
            requestedIp: ip ?? null,
            createdAt: now,
          },
        });
      }),
    );
  } catch (err) {
    if (err instanceof ApiError && err.code === 'LOCK_UNAVAILABLE') {
      return { ok: true };
    }
    throw err;
  }

  const emailCfg = defaultEmailConfig(ctx);
  const resetUrl = `${emailCfg.appPublicUrl}/#/reset-password?token=${encodeURIComponent(rawToken)}`;
  const email = buildPasswordResetEmail({ displayName: user.displayName, resetUrl });

  // Dispatch asynchronously (fire-and-forget) so HTTP timing does not reveal
  // whether the account exists; errors are logged safely without body/token.
  const dispatch = sendEmail(emailCfg, { to: user.email, ...email }).catch(() => {
    getLogger().error({ event: 'password_reset_email_failed' }, 'failed to dispatch password reset email');
  });
  if (emailCfg.driver === 'console') {
    await dispatch;
  } else {
    runEmailInBackground(dispatch);
  }

  return { ok: true };
}

/**
 * Phase B: Confirm password reset using the single-use 30-minute token.
 * Uses conditional updateMany (`usedAt: null, expiresAt > now`) to prevent
 * concurrent double-use, revokes all sessions, clears mustChangePassword,
 * writes AuditEvent, and sends post-change email + in-app notification.
 */
export async function confirmPasswordReset(
  ctx: IdentityContext,
  rawBody: unknown,
  ip: string | undefined,
): Promise<{ ok: true }> {
  rejectPrivilegeFields(rawBody);
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired.');
  }
  const body = rawBody as Record<string, unknown>;
  const rawToken = body['token'];
  if (typeof rawToken !== 'string' || rawToken.trim().length < 16 || rawToken.length > 256) {
    throw new ApiError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired.');
  }
  const newPassword = validatePassword(body['newPassword']);

  const nowMs = ctx.clock ? ctx.clock() : Date.now();
  const now = new Date(nowMs);
  const tokenHash = sha256Hex(rawToken.trim());

  const tokenRow = await ctx.prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, email: true, displayName: true, disabledAt: true } } },
  });
  if (
    !tokenRow ||
    tokenRow.usedAt !== null ||
    tokenRow.expiresAt <= now ||
    Boolean(tokenRow.user.disabledAt)
  ) {
    throw new ApiError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired.');
  }

  const passwordHash = await hashPassword(newPassword, ctx.auth.argon2);

  const revokedIds = await withEntityLocks([`user:${tokenRow.userId}`], () =>
    ctx.prisma.$transaction(async (tx) => {
      if (typeof tx.user?.findUnique === 'function') {
        const currentUser = await tx.user.findUnique({
          where: { id: tokenRow.userId },
          select: { disabledAt: true },
        });
        if (Boolean(currentUser?.disabledAt)) {
          throw new ApiError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired.');
        }
      }
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: tokenRow.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw new ApiError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired.');
      }
      try {
        await tx.user.update({
          where: { id: tokenRow.userId },
          data: {
            passwordHash,
            passwordChangedAt: now,
            mustChangePassword: false,
          },
        });
      } catch (err) {
        // Restore reset token if password update failed under non-transactional D1.
        await tx.passwordResetToken
          .updateMany({ where: { id: tokenRow.id, usedAt: now }, data: { usedAt: null } })
          .catch(() => undefined);
        throw err;
      }
      const revokeUserSessionsAndPlayback = async (): Promise<string[]> => {
        const activeSessions = await tx.authSession.findMany({
          where: { userId: tokenRow.userId, revokedAt: null },
          select: { id: true },
        });
        if (activeSessions.length > 0) {
          await tx.authSession.updateMany({
            where: { userId: tokenRow.userId, revokedAt: null },
            data: { revokedAt: now, revokeReason: 'password-reset' },
          });
        }
        if (tx.playbackReference?.updateMany) {
          await tx.playbackReference
            .updateMany({
              where: { studentId: tokenRow.userId, provider: 'NO_DRM', status: 'ACTIVE' },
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
        return activeSessions.map((s) => s.id);
      };
      let revokedSessionIds: string[];
      try {
        revokedSessionIds = await revokeUserSessionsAndPlayback();
      } catch {
        revokedSessionIds = await revokeUserSessionsAndPlayback();
      }
      await tx.auditEvent
        .create({
          data: {
            actorUserId: tokenRow.userId,
            action: 'PASSWORD_RESET_CONFIRMED',
            entityType: 'User',
            entityId: tokenRow.userId,
            metadata: {
              method: 'EMAIL',
              ip: ip ?? null,
            },
          },
        })
        .catch((err) => {
          logAuditWriteFailure(err, {
            action: 'PASSWORD_RESET_CONFIRMED',
            entityType: 'User',
            entityId: tokenRow.userId,
          });
        });
      return revokedSessionIds;
    }),
  );

  await setSessionTombstones(ctx, revokedIds, tokenRow.userId);

  const emailCfg = defaultEmailConfig(ctx);
  const changedEmail = buildPasswordChangedEmail({ displayName: tokenRow.user.displayName });
  const dispatch = sendEmail(emailCfg, { to: tokenRow.user.email, ...changedEmail }).catch(() => {
    getLogger().error({ event: 'password_changed_email_failed' }, 'failed to dispatch password changed email');
  });
  if (emailCfg.driver === 'console') {
    await dispatch;
  } else {
    runEmailInBackground(dispatch);
  }

  await recordPasswordChanged(ctx.prisma, tokenRow.userId, 'EMAIL', now).catch(() => undefined);

  return { ok: true };
}

/** Cleanup job: delete password reset tokens older than 24 hours (§4.5). */
export async function cleanupExpiredPasswordResetTokens(
  prisma: PrismaClient,
  nowMs: number = Date.now(),
): Promise<{ deleted: number }> {
  const cutoff = new Date(nowMs - RESET_TOKEN_RETENTION_MS);
  const res = await prisma.passwordResetToken.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return { deleted: res.count };
}
