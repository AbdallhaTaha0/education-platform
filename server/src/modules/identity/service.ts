import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../infra/cache.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { getLogger } from '../../logger.js';
import { requestStorage } from '../../worker/runtime.js';
import { evaluateAndAlertSessionAnomaly } from '../platform-ops/session-anomaly-alert.js';
import type { SessionMeta } from './session-meta.js';
import { ensureRedis } from '../../infra/redis.js';
import { pushSessionRevoked } from '../notifications/live-signal.js';
import { ApiError, ok } from './errors.js';
import type { EmailConfig } from '../../infra/email.js';
import type { StorageClient } from '../../infra/storage.js';
import { logAuditWriteFailure } from '../catalog/audit.js';
import type { GoogleOAuthConfig } from './google-oauth.js';
import { protectNationalId, validateStudentDetails, type StudentDataKeys } from './student-data.js';
import {
  normalizeDisplayName,
  normalizeEmail,
  normalizePhone,
  rejectPrivilegeFields,
  resolveRegistrationDisplayName,
  validatePassword,
  PASSWORD_MAX_LENGTH,
} from './validation.js';
import { hashPassword, needsPasswordRehash, verifyPassword, type Argon2Params } from './password.js';
import {
  ADMIN_PERMISSIONS,
  isValidAdminPreset,
  normalizeAdminPermissions,
  type AdminPermission,
} from './permissions.js';
import { LOGIN_ACCOUNT_LIMIT, checkRateLimit, rateLimited } from './rateLimit.js';
import {
  ACCESS_TOKEN_TTL_SEC,
  generateRefreshSecret,
  sha256Hex,
  signAccessToken,
  type Clock,
  type TokenConfig,
} from './tokens.js';
import {
  accessCookie,
  clearAuthCookies,
  csrfCookie,
  parseCookies,
  refreshCookie,
  REFRESH_COOKIE,
  type CookieFlags,
} from './cookies.js';
import { csrfDigest, issueCsrfToken } from './csrf.js';
import {
  createSessionFamily,
  getActiveSession,
  mapUniqueViolation,
  newSessionTiming,
  revokeAllUserSessions,
  revokeSessionFamily,
  rotateRefreshCredential,
  toSafeUser,
  tombstoneKey,
  SESSION_TOMBSTONE_TTL_SEC,
  type SafeUser,
} from './store.js';

export interface AuthConfig extends TokenConfig {
  studentDataKeys?: StudentDataKeys;
  googleOAuth?: GoogleOAuthConfig;
  email?: EmailConfig;
  allowedOrigins: string[];
  cookieSecure: boolean;
  argon2: Argon2Params;
}

export interface IdentityContext {
  prisma: PrismaClient;
  redis: Redis;
  auth: AuthConfig;
  storage?: StorageClient | null;
  clock?: Clock;
}

export interface SessionCookies {
  user: SafeUser;
  cookies: string[];
}

function nowOf(ctx: IdentityContext): number {
  return ctx.clock ? ctx.clock() : Date.now();
}

async function lookupSessionUserId(
  prisma: IdentityContext['prisma'],
  sessionId: string,
): Promise<string | undefined> {
  try {
    const row = await prisma.authSession?.findUnique?.({
      where: { id: sessionId },
      select: { userId: true },
    });
    return row?.userId;
  } catch {
    return undefined;
  }
}

/** Write a revocation tombstone so every replica denies the family at once.
 * TTL covers the maximum remaining access-token lifetime. */
async function tombstone(ctx: IdentityContext, sessionId: string, userId?: string): Promise<void> {
  await ensureRedis(ctx.redis);
  if (typeof ctx.redis.setTombstone === 'function') {
    await ctx.redis.setTombstone(sessionId, SESSION_TOMBSTONE_TTL_SEC);
  } else {
    await ctx.redis.set(tombstoneKey(sessionId), '1', 'EX', SESSION_TOMBSTONE_TTL_SEC);
  }
  if (userId) {
    await pushSessionRevoked(userId, sessionId);
  }
}

function cookieFlags(ctx: IdentityContext): CookieFlags {
  return { secure: ctx.auth.cookieSecure };
}

/** Lazy process-wide dummy hash so unknown identifiers cost one Argon2id
 * verification, matching the failure shape (and rough timing) of a wrong
 * password without revealing whether the identifier exists. */
let dummyHashPromise: Promise<string> | null = null;

function dummyHash(ctx: IdentityContext): Promise<string> {
  if (!dummyHashPromise) {
    const { pepper: _omitPepper, ...unpepperedParams } = ctx.auth.argon2;
    dummyHashPromise = hashPassword(`dummy:${randomUUID()}`, unpepperedParams);
  }
  return dummyHashPromise;
}

async function buildSessionCookies(
  ctx: IdentityContext,
  user: SafeUser,
  role: 'STUDENT' | 'ADMIN',
  sessionId: string,
  refreshSecret: string,
  absoluteExpiresAt: Date,
  csrfToken: string,
): Promise<string[]> {
  const now = nowOf(ctx);
  const { token } = signAccessToken({ sub: user.id, role, sid: sessionId }, ctx.auth, now);
  const remainingSec = Math.max(1, Math.floor((absoluteExpiresAt.getTime() - now) / 1000));
  return [
    accessCookie(token, cookieFlags(ctx)),
    refreshCookie(refreshSecret, remainingSec, cookieFlags(ctx)),
    // Session-bound CSRF never outlives the session it protects.
    csrfCookie(csrfToken, cookieFlags(ctx), remainingSec),
  ];
}

async function establishSession(
  ctx: IdentityContext,
  user: SafeUser,
  role: 'STUDENT' | 'ADMIN',
  csrfToken: string,
  expectedPasswordHash: string,
  meta?: SessionMeta,
): Promise<SessionCookies> {
  const now = nowOf(ctx);
  const timing = newSessionTiming(now);
  // Single-session login: create new session and revoke all prior sessions
  // atomically under the same user:<id> lock so concurrent logins cannot
  // mutually revoke each other.
  const revokedIds = await createSessionFamily(ctx.prisma, {
    sessionId: timing.sessionId,
    userId: user.id,
    csrfHash: csrfDigest(csrfToken),
    absoluteExpiresAt: timing.absoluteExpiresAt,
    refreshSecret: timing.refreshSecret,
    expectedPasswordHash,
    revokePrior: { reason: 'new-login', now: new Date(now) },
    ...(meta ? { meta } : {}),
  });
  for (const id of revokedIds) {
    await tombstone(ctx, id, user.id);
  }
  if (role === 'STUDENT' && revokedIds.length > 0 && typeof ctx.prisma.sessionAnomalyReview?.findUnique === 'function') {
    const task = evaluateAndAlertSessionAnomaly(
      ctx.prisma,
      user.id,
      user.displayName,
      new Date(now),
    ).catch(() => undefined);
    const workerCtx = requestStorage.getStore()?.ctx;
    if (workerCtx && typeof workerCtx.waitUntil === 'function') {
      workerCtx.waitUntil(task);
    } else {
      void task;
    }
  }
  getLogger().info(
    { userId: user.id, sessionId: timing.sessionId, revokedPriorSessions: revokedIds.length },
    'session established',
  );
  return {
    user,
    cookies: await buildSessionCookies(
      ctx,
      user,
      role,
      timing.sessionId,
      timing.refreshSecret,
      timing.absoluteExpiresAt,
      csrfToken,
    ),
  };
}

export interface RegisterInput {
  nationalId?: unknown;
  parentPhone: unknown;
  schoolYear: unknown;
  governorate: unknown;
  schoolName?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  displayName?: unknown;
  email: unknown;
  phone: unknown;
  password: unknown;
}

const REGISTRATION_CONFLICT_MESSAGE =
  'Unable to complete registration with the provided details.';

async function assertNoRegistrationConflict(
  prisma: PrismaClient,
  email: string,
  phone: string,
  nationalIdFingerprint: string | null,
): Promise<void> {
  const [conflict, profileConflict] = await Promise.all([
    prisma.user.findFirst({
      where: { OR: [{ email }, { phone }] },
      select: { email: true, phone: true },
    }),
    nationalIdFingerprint
      ? prisma.studentProfile.findUnique({
          where: { nationalIdFingerprint },
          select: { userId: true },
        })
      : Promise.resolve(null),
  ]);
  if (conflict || profileConflict) {
    throw new ApiError(409, 'REGISTRATION_CONFLICT', REGISTRATION_CONFLICT_MESSAGE);
  }
}

/** Public registration always creates STUDENT. Privilege fields are rejected. */
export async function register(
  ctx: IdentityContext,
  raw: unknown,
  csrfToken: string,
  verifiedGoogleEmail?: string | null,
  sessionMeta?: SessionMeta,
): Promise<SessionCookies> {
  rejectPrivilegeFields(raw);
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as RegisterInput;
  const displayName = resolveRegistrationDisplayName(body);
  const email = normalizeEmail(body.email);
  if (ctx.auth.googleOAuth) {
    if (!verifiedGoogleEmail) {
      throw new ApiError(400, 'GOOGLE_EMAIL_REQUIRED', 'Verify your Google account before registering.', {
        field: 'email',
      });
    }
    if (verifiedGoogleEmail !== email) {
      throw new ApiError(400, 'GOOGLE_EMAIL_MISMATCH', 'Email must match your verified Google account.', {
        field: 'email',
      });
    }
  }
  const phone = normalizePhone(body.phone);
  const password = validatePassword(body.password);
  const userId = randomUUID();
  const details = validateStudentDetails(body as unknown as Record<string, unknown>, true);
  if (details.parentPhone === phone) {
    throw new ApiError(
      400,
      'PARENT_PHONE_SAME_AS_STUDENT',
      'Parent phone number cannot be the same as student phone number.',
      { field: 'parentPhone' },
    );
  }
  const hasNationalId =
    typeof body.nationalId === 'string'
      ? body.nationalId.trim().length > 0
      : body.nationalId !== undefined && body.nationalId !== null;
  const protectedId = hasNationalId
    ? protectNationalId(body.nationalId, ctx.auth.studentDataKeys, userId)
    : undefined;
  const nationalIdFingerprint = protectedId?.nationalIdFingerprint ?? null;

  await assertNoRegistrationConflict(ctx.prisma, email, phone, nationalIdFingerprint);
  const passwordHash = await hashPassword(password, ctx.auth.argon2);
  const now = nowOf(ctx);
  const timing = newSessionTiming(now);
  const sessionCsrfToken = issueCsrfToken();
  const registrationLocks = [
    `register:email:${email}`,
    `register:phone:${phone}`,
    ...(nationalIdFingerprint ? [`register:nid:${nationalIdFingerprint}`] : []),
  ];
  await withEntityLocks(
    registrationLocks,
    async () => {
      await assertNoRegistrationConflict(ctx.prisma, email, phone, nationalIdFingerprint);
      try {
        await ctx.prisma.$transaction([
          ctx.prisma.user.create({
            data: { id: userId, email, phone, displayName, passwordHash, role: 'STUDENT', studentProfile: { create: { ...details, ...(protectedId ?? {}) } } },
          }),
          ctx.prisma.authSession.create({
            data: {
              id: timing.sessionId,
              userId,
              csrfHash: csrfDigest(sessionCsrfToken),
              absoluteExpiresAt: timing.absoluteExpiresAt,
              deviceClass: sessionMeta?.deviceClass ?? null,
              deviceSignature: sessionMeta?.deviceSignature ?? null,
              cfAsn: sessionMeta?.cfAsn ?? null,
              cfCountry: sessionMeta?.cfCountry ?? null,
              cfCity: sessionMeta?.cfCity ?? null,
            },
          }),
          ctx.prisma.refreshToken.create({
            data: { sessionId: timing.sessionId, tokenHash: sha256Hex(timing.refreshSecret) },
          }),
        ]);
      } catch (err) {
        // @prisma/adapter-d1 runs $transaction queries individually without rollback;
        // remove any partially created row for this fresh userId so failed registrations never leave orphans.
        await ctx.prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
        const mapped = mapUniqueViolation(err);
        if (mapped) {
          throw new ApiError(409, 'REGISTRATION_CONFLICT', REGISTRATION_CONFLICT_MESSAGE);
        }
        throw new ApiError(500, 'STUDENT_PROFILE_UNAVAILABLE', 'Could not create your account.');
      }
    },
  );
  const created = await ctx.prisma.user.findUniqueOrThrow({ where: { id: userId } });
  getLogger().info({ userId }, 'student registered');
  return {
    user: toSafeUser(created),
    cookies: await buildSessionCookies(
      ctx,
      toSafeUser(created),
      'STUDENT',
      timing.sessionId,
      timing.refreshSecret,
      timing.absoluteExpiresAt,
      sessionCsrfToken,
    ),
  };
}

export interface LoginInput {
  identifier: unknown;
  password: unknown;
}

/** One identifier field accepts either normalized email or normalized phone.
 * Unknown identifiers and wrong passwords share one public failure shape. */
export async function login(
  ctx: IdentityContext,
  raw: unknown,
  csrfToken: string,
  sessionMeta?: SessionMeta,
): Promise<SessionCookies> {
  rejectPrivilegeFields(raw);
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as LoginInput;
  const password = typeof body.password === 'string' ? body.password : '';
  // Reject values outside the account password contract before hashing or
  // looking up an identifier; retain the same generic login failure.
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/phone or password is incorrect.');
  }

  let email: string | null = null;
  let phone: string | null = null;
  if (typeof body.identifier === 'string' && body.identifier.includes('@')) {
    try {
      email = normalizeEmail(body.identifier);
    } catch {
      email = null;
    }
  } else {
    try {
      phone = normalizePhone(body.identifier);
    } catch {
      phone = null;
    }
  }
  const normalizedIdentifier = email ?? phone;
  if (normalizedIdentifier && ctx.redis && typeof ctx.redis.checkRateLimit === 'function') {
    await ensureRedis(ctx.redis);
    const idLimit = await checkRateLimit(
      ctx.redis,
      'login:id',
      sha256Hex(normalizedIdentifier),
      LOGIN_ACCOUNT_LIMIT,
    );
    if (!idLimit.allowed) {
      throw rateLimited(idLimit.retryAfterSec);
    }
  }

  const user =
    email !== null
      ? await ctx.prisma.user.findUnique({
          where: { email },
          include: { adminPermissions: { select: { permission: true } } },
        })
      : phone !== null
        ? await ctx.prisma.user.findUnique({
            where: { phone },
            include: { adminPermissions: { select: { permission: true } } },
          })
        : null;
  const pepper = ctx.auth.argon2.pepper;
  const verified = user
    ? await verifyPassword(user.passwordHash, password, pepper)
    : await verifyPassword(await dummyHash(ctx), password).then(() => false);
  if (!user || !verified) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/phone or password is incorrect.');
  }
  if (user.role !== 'STUDENT' && user.role !== 'ADMIN') {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/phone or password is incorrect.');
  }
  if (user.disabledAt !== null && user.disabledAt !== undefined) {
    throw new ApiError(
      403,
      'ACCOUNT_DISABLED',
      'Your account has been frozen by the administration. Please contact support.',
    );
  }
  let effectivePasswordHash = user.passwordHash;
  if (needsPasswordRehash(user.passwordHash, ctx.auth.argon2)) {
    try {
      const upgraded = await hashPassword(password, ctx.auth.argon2);
      const rehashed = await ctx.prisma.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, disabledAt: null },
        data: { passwordHash: upgraded },
      });
      if (rehashed.count === 1) {
        effectivePasswordHash = upgraded;
      } else {
        const latest = await ctx.prisma.user.findUnique({
          where: { id: user.id },
          select: { passwordHash: true, disabledAt: true },
        });
        if (
          latest &&
          latest.disabledAt === null &&
          (await verifyPassword(latest.passwordHash, password, pepper))
        ) {
          effectivePasswordHash = latest.passwordHash;
        }
      }
    } catch {
      // Non-fatal: login still succeeds and rehash will retry on next login.
    }
  }
  getLogger().info({ userId: user.id }, 'login succeeded');
  return establishSession(ctx, toSafeUser(user), user.role, issueCsrfToken(), effectivePasswordHash, sessionMeta);
}

/** Sign in an existing account using a Google-verified email. Never auto-creates accounts. */
export async function loginWithGoogle(
  ctx: IdentityContext,
  verifiedEmail: string,
  sessionMeta?: SessionMeta,
): Promise<(SessionCookies & { mustChangePassword: boolean }) | null> {
  const email = normalizeEmail(verifiedEmail);
  const user = await ctx.prisma.user.findUnique({ where: { email } });
  if (!user) {
    return null;
  }
  if (user.role === 'ADMIN') {
    throw new ApiError(
      403,
      'ADMIN_GOOGLE_LOGIN_DISABLED',
      'Admin accounts must sign in with password.',
    );
  }
  if (user.role !== 'STUDENT') {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/phone or password is incorrect.');
  }
  if (user.disabledAt !== null && user.disabledAt !== undefined) {
    throw new ApiError(
      403,
      'ACCOUNT_DISABLED',
      'Your account has been frozen by the administration. Please contact support.',
    );
  }
  const safeUser = toSafeUser(user);
  getLogger().info({ userId: user.id }, 'google login succeeded');
  const session = await establishSession(
    ctx,
    safeUser,
    user.role,
    issueCsrfToken(),
    user.passwordHash,
    sessionMeta,
  );
  return { ...session, mustChangePassword: safeUser.mustChangePassword };
}

export interface RefreshInput {
  refreshSecret: string | undefined;
  csrfHeader: string | undefined;
  csrfCookie: string | undefined;
}

/** Rotate credentials atomically. Returns fresh cookies; JSON carries no
 * bearer or refresh token. A replayed credential commits the family
 * revocation first; the tombstone and TOKEN_REUSED follow the commit. */
export async function refresh(ctx: IdentityContext, input: RefreshInput): Promise<SessionCookies> {
  if (!input.refreshSecret) {
    throw new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.');
  }
  const csrfToken = issueCsrfToken();
  const outcome = await rotateRefreshCredential(ctx.prisma, {
    refreshSecret: input.refreshSecret,
    csrfHash: csrfDigest(csrfToken),
    csrf: { header: input.csrfHeader, cookie: input.csrfCookie },
    clock: ctx.clock,
  });
  if (outcome.status === 'rotated') {
    getLogger().info({ userId: outcome.user.id, sessionId: outcome.sessionId }, 'refresh rotated');
    return {
      user: toSafeUser(outcome.user),
      cookies: await buildSessionCookies(
        ctx,
        toSafeUser(outcome.user),
        outcome.user.role,
        outcome.sessionId,
        outcome.newRefreshSecret,
        outcome.absoluteExpiresAt,
        csrfToken,
      ),
    };
  }
  if (outcome.status === 'reused') {
    const ownerUserId = await lookupSessionUserId(ctx.prisma, outcome.sessionId);
    await tombstone(ctx, outcome.sessionId, ownerUserId);
    getLogger().warn({ sessionId: outcome.sessionId }, 'refresh reuse revoked family');
    throw new ApiError(401, 'TOKEN_REUSED', 'Session is invalid.');
  }
  if (outcome.status === 'disabled') {
    const ownerUserId = await lookupSessionUserId(ctx.prisma, outcome.sessionId);
    await tombstone(ctx, outcome.sessionId, ownerUserId);
    throw new ApiError(
      403,
      'ACCOUNT_DISABLED',
      'Your account has been frozen by the administration. Please contact support.',
    );
  }
  if (outcome.status === 'revoked') {
    throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
  }
  if (outcome.status === 'expired') {
    throw new ApiError(401, 'SESSION_EXPIRED', 'Session has expired.');
  }
  throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
}

export interface LogoutInput {
  refreshSecret: string | undefined;
  /** Verified access-token session id, used when no refresh cookie exists. */
  accessSessionId: string | undefined;
}

/** Durably revoke the identified server-side session and clear cookies.
 *
 * A 200 response means the session was revoked in PostgreSQL (or was
 * already absent — idempotent). A PostgreSQL revocation failure propagates
 * as a controlled 500 and MUST NOT return success: the caller must not
 * assume the session died. Redis tombstoning is best-effort only after the
 * durable commit, because PostgreSQL remains authoritative.
 */
export async function logout(ctx: IdentityContext, input: LogoutInput): Promise<string[]> {
  let sessionId: string | undefined;
  if (input.refreshSecret) {
    const row = await ctx.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(input.refreshSecret) },
      select: { sessionId: true },
    });
    sessionId = row?.sessionId ?? input.accessSessionId;
  } else {
    sessionId = input.accessSessionId;
  }
  if (!sessionId) {
    return clearAuthCookies(cookieFlags(ctx));
  }
  const now = nowOf(ctx);
  const ownerUserId = await lookupSessionUserId(ctx.prisma, sessionId);
  const revoked = await revokeSessionFamily(ctx.prisma, sessionId, 'logout', now);
  try {
    await tombstone(ctx, sessionId, ownerUserId);
  } catch (err) {
    // Tombstone is a cross-replica accelerator only; PostgreSQL already
    // committed the revocation and stays authoritative.
    getLogger().warn({ err, sessionId }, 'logout tombstone best-effort failed');
  }
  getLogger().info({ sessionId, revoked }, 'session logged out');
  return clearAuthCookies(cookieFlags(ctx));
}

/** Revoke every session of the current user; other users are untouched. */
export async function logoutAll(
  ctx: IdentityContext,
  userId: string,
): Promise<{ revoked: string[]; cookies: string[] }> {
  const now = nowOf(ctx);
  const ids = await revokeAllUserSessions(ctx.prisma, userId, 'logout-all', now);
  for (const id of ids) {
    await tombstone(ctx, id, userId);
  }
  getLogger().info({ userId, revoked: ids.length }, 'all sessions logged out');
  return { revoked: ids, cookies: clearAuthCookies(cookieFlags(ctx)) };
}

export interface AdminCreateInput {
  displayName: unknown;
  email: unknown;
  phone: unknown;
  password: unknown;
  isSuperAdmin?: unknown;
  adminPreset?: unknown;
  adminTitle?: unknown;
  permissions?: unknown;
  mustChangePassword?: unknown;
  currentPassword?: unknown;
}

/** Only an authenticated Super Admin reaches here (middleware).
 * Supports creating either a scoped Sub-Admin (isSuperAdmin=false, >=1 valid permission)
 * or a full Super Admin (isSuperAdmin=true, requires actor currentPassword confirmation). */
export async function createAdmin(
  ctx: IdentityContext,
  raw: unknown,
  actorUserId?: string,
): Promise<SafeUser> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const body = raw as AdminCreateInput;
  const displayName = normalizeDisplayName(body.displayName);
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const password = validatePassword(body.password);

  const isSuperAdmin = body.isSuperAdmin === undefined ? true : Boolean(body.isSuperAdmin);
  const mustChangePassword =
    body.mustChangePassword === undefined ? true : Boolean(body.mustChangePassword);

  let adminTitle: string | null = null;
  if (body.adminTitle !== undefined && body.adminTitle !== null) {
    if (typeof body.adminTitle !== 'string') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid adminTitle.');
    }
    const trimmed = body.adminTitle.trim();
    if (trimmed.length > 80) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'adminTitle is too long.');
    }
    adminTitle = trimmed || null;
  }

  let adminPreset: string;
  let grantedPermissions: AdminPermission[];

  if (isSuperAdmin) {
    // Require password confirmation when called by an existing Super Admin API actor.
    if (actorUserId) {
      if (
        typeof body.currentPassword !== 'string' ||
        body.currentPassword.length === 0 ||
        body.currentPassword.length > PASSWORD_MAX_LENGTH
      ) {
        throw new ApiError(
          400,
          'PASSWORD_CONFIRMATION_REQUIRED',
          'Please confirm your current password to create a super administrator.',
        );
      }
      const actor = await ctx.prisma.user.findUnique({
        where: { id: actorUserId },
        select: { role: true, isSuperAdmin: true, disabledAt: true, passwordHash: true },
      });
      if (!actor || actor.role !== 'ADMIN' || !actor.isSuperAdmin || actor.disabledAt !== null) {
        throw new ApiError(403, 'SUPER_ADMIN_REQUIRED', 'Super administrator access is required.');
      }
      const matched = await verifyPassword(actor.passwordHash, body.currentPassword, ctx.auth.argon2.pepper);
      if (!matched) {
        throw new ApiError(403, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
      }
    }
    adminPreset = 'SUPER_ADMIN';
    grantedPermissions = [...ADMIN_PERMISSIONS];
  } else {
    const normalized = normalizeAdminPermissions(body.permissions);
    if (!normalized || normalized.length === 0) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Sub-admin accounts require at least one permission.',
      );
    }
    if (body.adminPreset !== undefined && !isValidAdminPreset(body.adminPreset)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid adminPreset.');
    }
    adminPreset = typeof body.adminPreset === 'string' ? body.adminPreset : 'CUSTOM';
    grantedPermissions = normalized;
  }

  const conflict = await ctx.prisma.user.findFirst({
    where: { OR: [{ email }, { phone }] },
    select: { email: true, phone: true },
  });
  if (conflict) {
    if (conflict.email === email)
      throw new ApiError(409, 'EMAIL_TAKEN', 'Email is already registered.');
    throw new ApiError(409, 'PHONE_TAKEN', 'Phone is already registered.');
  }
  const passwordHash = await hashPassword(password, ctx.auth.argon2);
  try {
    const created = await ctx.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          phone,
          displayName,
          passwordHash,
          role: 'ADMIN',
          isSuperAdmin,
          adminPreset,
          adminTitle,
          mustChangePassword,
          createdByUserId: actorUserId ?? null,
        },
      });
      if (!isSuperAdmin) {
        for (const permission of grantedPermissions) {
          await tx.adminPermissionGrant.create({
            data: { userId: user.id, permission, grantedByUserId: actorUserId ?? null },
          });
        }
      }
      return {
        ...user,
        adminPermissions: isSuperAdmin
          ? []
          : grantedPermissions.map((permission) => ({ permission })),
      };
    });
    if (ctx.prisma.auditEvent) {
      const action = isSuperAdmin ? 'ADMIN_USER_CREATED' : 'SUB_ADMIN_CREATED';
      await ctx.prisma.auditEvent
        .create({
          data: {
            actorUserId: actorUserId ?? created.id,
            action,
            entityType: 'User',
            entityId: created.id,
            metadata: {
              role: 'ADMIN',
              isSuperAdmin,
              adminPreset,
              adminTitle,
              permissions: grantedPermissions,
              mustChangePassword,
            },
          },
        })
        .catch((err) => {
          logAuditWriteFailure(err, {
            action,
            entityType: 'User',
            entityId: created.id,
          });
        });
    }
    getLogger().info({ userId: created.id, isSuperAdmin, adminPreset }, 'admin created');
    return toSafeUser(created);
  } catch (err) {
    const mapped = mapUniqueViolation(err);
    if (mapped) throw mapped;
    throw err;
  }
}

/** Read the presented refresh secret from the request cookies. */
export function readRefreshSecret(cookieHeader: string | undefined): string | undefined {
  const parsed = parseCookies(cookieHeader);
  return parsed[REFRESH_COOKIE];
}

/** Read the presented CSRF cookie value. */
export function readCsrfCookie(cookieHeader: string | undefined): string | undefined {
  return parseCookies(cookieHeader)['edu_csrf'];
}

export { ACCESS_TOKEN_TTL_SEC, ok };
export type { SafeUser };
