import type { PrismaClient, User } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { ApiError } from './errors.js';
import { verifySessionCsrf } from './csrf.js';
import type { SessionMeta } from './session-meta.js';
import {
  ADMIN_PERMISSIONS,
  filterValidAdminPermissions,
  type AdminPermission,
} from './permissions.js';
import {
  REFRESH_ABSOLUTE_TTL_SEC,
  generateRefreshSecret,
  sha256Hex,
  type Clock,
} from './tokens.js';

export type UserWithPermissions = User & {
  adminPermissions?: Array<{ permission: string }>;
};

export interface SafeUser {
  id: string;
  email: string;
  phone: string;
  displayName: string;
  role: User['role'];
  createdAt: Date;
  mustChangePassword: boolean;
  legalConsentAt: Date | null;
  isSuperAdmin: boolean;
  adminPreset: string | null;
  adminTitle: string | null;
  permissions: AdminPermission[];
}

export function resolveAdminPermissions(user: UserWithPermissions): AdminPermission[] {
  if (user.role !== 'ADMIN') return [];
  if (user.isSuperAdmin) return [...ADMIN_PERMISSIONS];
  const raw = user.adminPermissions?.map((g) => g.permission) ?? [];
  return filterValidAdminPermissions(raw);
}

export function toSafeUser(user: UserWithPermissions): SafeUser {
  const isAdmin = user.role === 'ADMIN';
  const superAdmin = isAdmin && Boolean(user.isSuperAdmin);
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt,
    mustChangePassword: Boolean(user.mustChangePassword),
    legalConsentAt: user.legalConsentAt ?? null,
    isSuperAdmin: superAdmin,
    adminPreset: isAdmin ? (superAdmin ? 'SUPER_ADMIN' : (user.adminPreset ?? 'CUSTOM')) : null,
    adminTitle: isAdmin ? (user.adminTitle ?? null) : null,
    permissions: resolveAdminPermissions(user),
  };
}

export interface NewSession {
  sessionId: string;
  refreshSecret: string;
  absoluteExpiresAt: Date;
}

export type SessionCheck =
  | {
      ok: true;
      sessionId: string;
      user: UserWithPermissions;
      absoluteExpiresAt: Date;
      csrfHash: string | null;
    }
  | { ok: false; reason: 'missing' | 'revoked' | 'expired' };

/** Durable session authority is D1/SQLite. KV holds only revocation
 * tombstones — never positive session state — so a revocation cannot
 * leave a stale authorization window. */
export const SESSION_TOMBSTONE_TTL_SEC = 900;

export function tombstoneKey(sessionId: string): string {
  return `sessrev:${sessionId}`;
}

/** Create a session family with its first refresh credential. */
export async function createSessionFamily(
  prisma: PrismaClient,
  input: {
    sessionId: string;
    userId: string;
    csrfHash: string | null;
    absoluteExpiresAt: Date;
    refreshSecret: string;
    expectedPasswordHash?: string;
    revokePrior?: { reason: string; now: Date };
    meta?: Partial<SessionMeta>;
  },
): Promise<string[]> {
  const sessionMetaData = {
    deviceClass: input.meta?.deviceClass ?? null,
    deviceSignature: input.meta?.deviceSignature ?? null,
    cfAsn: input.meta?.cfAsn ?? null,
    cfCountry: input.meta?.cfCountry ?? null,
    cfCity: input.meta?.cfCity ?? null,
  };
  if (input.expectedPasswordHash !== undefined) {
    return withEntityLocks([`user:${input.userId}`], async () => {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { passwordHash: true },
        });
        if (user?.passwordHash !== input.expectedPasswordHash) {
          throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/phone or password is incorrect.');
        }
        await tx.authSession.create({
          data: {
            id: input.sessionId,
            userId: input.userId,
            csrfHash: input.csrfHash,
            absoluteExpiresAt: input.absoluteExpiresAt,
            ...sessionMetaData,
          },
        });
        await tx.refreshToken.create({
          data: { sessionId: input.sessionId, tokenHash: sha256Hex(input.refreshSecret) },
        });
        if (input.revokePrior) {
          const prior = await tx.authSession.findMany({
            where: {
              userId: input.userId,
              revokedAt: null,
              id: { not: input.sessionId },
            },
            select: { id: true },
          });
          if (prior.length > 0) {
            const ids = prior.map((s) => s.id);
            await tx.authSession.updateMany({
              where: { userId: input.userId, revokedAt: null, id: { not: input.sessionId } },
              data: { revokedAt: input.revokePrior.now, revokeReason: input.revokePrior.reason },
            });
            for (const idChunk of chunkForIn(ids, 4)) {
              await tx.refreshToken.updateMany({
                where: { sessionId: { in: idChunk }, consumed: false },
                data: { consumed: true, consumedAt: input.revokePrior.now },
              });
            }
            return ids;
          }
        }
        return [];
      });
    });
  }
  await prisma.$transaction([
    prisma.authSession.create({
      data: {
        id: input.sessionId,
        userId: input.userId,
        csrfHash: input.csrfHash,
        absoluteExpiresAt: input.absoluteExpiresAt,
        ...sessionMetaData,
      },
    }),
    prisma.refreshToken.create({
      data: { sessionId: input.sessionId, tokenHash: sha256Hex(input.refreshSecret) },
    }),
  ]);
  return [];
}

export function newSessionTiming(nowMs: number): NewSession {
  return {
    sessionId: crypto.randomUUID(),
    refreshSecret: generateRefreshSecret(),
    absoluteExpiresAt: new Date(nowMs + REFRESH_ABSOLUTE_TTL_SEC * 1000),
  };
}

/** Authoritative per-request session check against D1/SQLite. */
export async function getActiveSession(
  prisma: PrismaClient,
  sessionId: string,
  nowMs: number,
): Promise<SessionCheck> {
  const session = await prisma.authSession.findUnique({
    where: { id: sessionId },
    include: {
      user: {
        include: {
          adminPermissions: { select: { permission: true } },
        },
      },
    },
  });
  if (!session) return { ok: false, reason: 'missing' };
  if (session.revokedAt) return { ok: false, reason: 'revoked' };
  if (session.absoluteExpiresAt.getTime() <= nowMs) return { ok: false, reason: 'expired' };
  return {
    ok: true,
    sessionId: session.id,
    user: session.user,
    absoluteExpiresAt: session.absoluteExpiresAt,
    csrfHash: session.csrfHash,
  };
}

/** Rebind the session synchronizer (CSRF bootstrap on an active session). */
export async function bindSessionCsrf(
  prisma: PrismaClient,
  sessionId: string,
  csrfHash: string,
  nowMs: number,
): Promise<boolean> {
  const updated = await prisma.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { csrfHash, lastUsedAt: new Date(nowMs) },
  });
  return updated.count === 1;
}

export type RotationOutcome =
  | {
      status: 'rotated';
      user: UserWithPermissions;
      sessionId: string;
      newRefreshSecret: string;
      absoluteExpiresAt: Date;
    }
  | { status: 'reused'; sessionId: string }
  | { status: 'revoked'; sessionId: string }
  | { status: 'disabled'; sessionId: string }
  | { status: 'expired'; sessionId: string }
  | { status: 'invalid' };

export interface RotationInput {
  refreshSecret: string;
  csrfHash: string;
  csrf?: { header: string | undefined; cookie: string | undefined };
  clock?: Clock;
}

/**
 * Rotate a refresh credential atomically under the `refresh:<tokenHash>` entity lock.
 * Exactly one concurrent holder of the same credential can succeed; contenders
 * serialize on the lock and observe consumption (reuse).
 */
export async function rotateRefreshCredential(
  prisma: PrismaClient,
  input: RotationInput,
): Promise<RotationOutcome> {
  const nowMs = input.clock ? input.clock() : Date.now();
  const presentedHash = sha256Hex(input.refreshSecret);
  return withEntityLocks([`refresh:${presentedHash}`], async () =>
    prisma.$transaction(async (tx) => {
      const row = await tx.refreshToken.findUnique({
        where: { tokenHash: presentedHash },
        select: { id: true, sessionId: true, consumed: true },
      });
      if (!row) {
        return { status: 'invalid' } as const;
      }
      const persistFamilyRevocation = async (reason: string): Promise<void> => {
        await tx.authSession.update({
          where: { id: row.sessionId },
          data: { revokedAt: new Date(nowMs), revokeReason: reason },
        });
        await tx.refreshToken.updateMany({
          where: { sessionId: row.sessionId, consumed: false },
          data: { consumed: true, consumedAt: new Date(nowMs) },
        });
      };
      if (row.consumed) {
        await persistFamilyRevocation('reuse');
        return { status: 'reused', sessionId: row.sessionId } as const;
      }
      const session = await tx.authSession.findUnique({
        where: { id: row.sessionId },
        include: {
          user: {
            include: {
              adminPermissions: { select: { permission: true } },
            },
          },
        },
      });
      if (!session || session.revokedAt) {
        await tx.refreshToken.update({
          where: { id: row.id },
          data: { consumed: true, consumedAt: new Date(nowMs) },
        });
        return { status: 'revoked', sessionId: row.sessionId } as const;
      }
      if (session.user.disabledAt !== null && session.user.disabledAt !== undefined) {
        await persistFamilyRevocation('account-disabled');
        return { status: 'disabled', sessionId: row.sessionId } as const;
      }
      if (session.absoluteExpiresAt.getTime() <= nowMs) {
        await tx.refreshToken.update({
          where: { id: row.id },
          data: { consumed: true, consumedAt: new Date(nowMs) },
        });
        return { status: 'expired', sessionId: row.sessionId } as const;
      }
      if (input.csrf !== undefined) {
        verifySessionCsrf(input.csrf.header, input.csrf.cookie, session.csrfHash);
      }
      const newSecret = generateRefreshSecret();
      const consumed = await tx.refreshToken.updateMany({
        where: { id: row.id, consumed: false },
        data: { consumed: true, consumedAt: new Date(nowMs) },
      });
      if (consumed.count !== 1) {
        await persistFamilyRevocation('reuse');
        return { status: 'reused', sessionId: row.sessionId } as const;
      }
      let createdToken: { id: string };
      try {
        createdToken = await tx.refreshToken.create({
          data: { sessionId: session.id, tokenHash: sha256Hex(newSecret) },
          select: { id: true },
        });
      } catch (err) {
        await tx.refreshToken
          .updateMany({
            where: { id: row.id, consumed: true },
            data: { consumed: false, consumedAt: null },
          })
          .catch(() => undefined);
        throw err;
      }
      let sessionUpdated: { count: number };
      try {
        sessionUpdated = await tx.authSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastUsedAt: new Date(nowMs), csrfHash: input.csrfHash },
        });
      } catch (err) {
        await tx.refreshToken
          .deleteMany({ where: { id: createdToken.id } })
          .catch(() => undefined);
        await tx.refreshToken
          .updateMany({
            where: { id: row.id, consumed: true },
            data: { consumed: false, consumedAt: null },
          })
          .catch(() => undefined);
        throw err;
      }
      if (sessionUpdated.count !== 1) {
        await tx.refreshToken
          .deleteMany({ where: { id: createdToken.id } })
          .catch(() => undefined);
        return { status: 'revoked', sessionId: row.sessionId } as const;
      }
      return {
        status: 'rotated',
        user: session.user,
        sessionId: session.id,
        newRefreshSecret: newSecret,
        absoluteExpiresAt: session.absoluteExpiresAt,
      } as const;
    }),
  );
}

/** Revoke one session family and consume its outstanding credentials. */
export async function revokeSessionFamily(
  prisma: PrismaClient,
  sessionId: string,
  reason: string,
  nowMs: number,
): Promise<number> {
  const updated = await prisma.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(nowMs), revokeReason: reason },
  });
  await prisma.refreshToken.updateMany({
    where: { sessionId, consumed: false },
    data: { consumed: true, consumedAt: new Date(nowMs) },
  });
  return updated.count;
}

/**
 * Bounded daily retention cleanup for long-expired or long-revoked auth sessions
 * (cascades consumed RefreshToken rows) to keep AuthSession/RefreshToken lean on D1.
 */
export async function cleanupExpiredAuthSessions(
  prisma: PrismaClient,
  nowMs: number = Date.now(),
  retentionDays = 30,
  batchLimit = 500,
): Promise<number> {
  const cutoff = new Date(nowMs - retentionDays * 86_400_000);
  const old = await prisma.authSession.findMany({
    where: {
      OR: [{ absoluteExpiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: batchLimit,
  });
  if (old.length === 0) return 0;
  let removed = 0;
  for (const idChunk of chunkForIn(old.map((s) => s.id), 2)) {
    const res = await prisma.authSession.deleteMany({ where: { id: { in: idChunk } } });
    removed += res.count;
  }
  return removed;
}

/** Revoke every session family of a user (logout-all or single-session login). */
export async function revokeAllUserSessions(
  prisma: PrismaClient,
  userId: string,
  reason: string,
  nowMs: number,
  excludeSessionId?: string,
): Promise<string[]> {
  return withEntityLocks([`user:${userId}`], async () => {
    const sessions = await prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
      },
      select: { id: true },
    });
    const ids = sessions.map((s) => s.id);
    if (ids.length === 0) return ids;
    const ops: Array<Promise<unknown>> = [
      prisma.authSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
        },
        data: { revokedAt: new Date(nowMs), revokeReason: reason },
      }),
      ...chunkForIn(ids, 4).map((idChunk) =>
        prisma.refreshToken.updateMany({
          where: { sessionId: { in: idChunk }, consumed: false },
          data: { consumed: true, consumedAt: new Date(nowMs) },
        }),
      ),
    ];
    // Free any active NO_DRM playback slot from revoked sessions so a newly
    // logged-in device is never blocked by the 1-stream cap from the kicked device.
    if (prisma.playbackReference?.updateMany) {
      ops.push(
        prisma.playbackReference.updateMany({
          where: { studentId: userId, provider: 'NO_DRM', status: 'ACTIVE' },
          data: {
            status: 'TERMINATED',
            terminationStatus: 'COMPLETED',
            pendingEndReason: null,
            nextTerminationAt: null,
            endedAt: new Date(nowMs),
          },
        }),
      );
    }
    await Promise.all(ops);
    return ids;
  });
}

/** Map a Prisma/D1 unique violation to the public conflict shape. */
export function mapUniqueViolation(err: unknown): ApiError | null {
  if (typeof err !== 'object' || err === null) return null;
  const record = err as { code?: unknown; meta?: { target?: unknown }; message?: unknown };
  const rawMessage = typeof record.message === 'string' ? record.message : '';
  const isUnique =
    record.code === 'P2002' || rawMessage.includes('UNIQUE constraint failed');
  if (!isUnique) return null;

  const rawTarget = record.meta?.target;
  const targetText = Array.isArray(rawTarget)
    ? rawTarget.map(String).join(' ')
    : typeof rawTarget === 'string'
      ? rawTarget
      : rawMessage;

  if (targetText.includes('nationalIdFingerprint'))
    return new ApiError(409, 'NATIONAL_ID_TAKEN', 'National ID is already registered.', {
      field: 'nationalId',
    });
  if (targetText.includes('email'))
    return new ApiError(409, 'EMAIL_TAKEN', 'Email is already registered.');
  if (targetText.includes('phone'))
    return new ApiError(409, 'PHONE_TAKEN', 'Phone is already registered.');
  return new ApiError(409, 'EMAIL_TAKEN', 'Account already exists.');
}
