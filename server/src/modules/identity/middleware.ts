import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../infra/cache.js';
import { ApiError } from './errors.js';
import { ACCESS_COOKIE, REFRESH_COOKIE, parseCookies } from './cookies.js';
import { CSRF_HEADER, verifyAnonymousCsrf, verifySessionCsrf } from './csrf.js';
import { checkRateLimit, rateLimited, type RateLimit } from './rateLimit.js';
import { getActiveSession, SESSION_TOMBSTONE_TTL_SEC, toSafeUser, tombstoneKey } from './store.js';
import { ensureRedis } from '../../infra/redis.js';
import { verifyAccessToken, type Clock, type TokenConfig } from './tokens.js';
import type { SafeUser } from './store.js';
import { hasAdminPermission, type AdminPermission } from './permissions.js';

export const RBAC_GUARD_META = Symbol('fayq.rbacGuard');

export interface RbacGuardMeta {
  kind: 'super-admin' | 'permission';
  permissions: readonly AdminPermission[];
}

export type GuardedMiddleware = ((req: Request, res: Response, next: NextFunction) => void) & {
  [RBAC_GUARD_META]?: RbacGuardMeta;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        role: 'STUDENT' | 'ADMIN';
        isSuperAdmin: boolean;
        permissions: readonly AdminPermission[];
        sessionId: string;
        user: SafeUser;
        csrfHash?: string | null;
      };
    }
  }
}

export interface GuardDeps {
  prisma: PrismaClient;
  redis: Redis;
  auth: TokenConfig & { allowedOrigins: string[] };
  clock?: Clock;
}

function nowMs(deps: GuardDeps): number {
  return deps.clock ? deps.clock() : Date.now();
}

/** Fixed-window Redis rate limit shared across replicas. */
export function rateLimit(scope: string, limit: RateLimit) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const deps = req.app.get('identity') as GuardDeps;
    try {
      await ensureRedis(deps.redis);
      const result = await checkRateLimit(deps.redis, scope, req.ip ?? 'unknown', limit);
      if (!result.allowed) {
        const err = rateLimited(result.retryAfterSec);
        (_res as Response).setHeader('Retry-After', String(result.retryAfterSec));
        next(err);
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Exact approved Origin for every state-changing identity request. Browsers
 * always send Origin on these fetches; missing or unlisted origins fail
 * closed with 403. No Referer fallback, no wildcards. */
export function requireOrigin(req: Request, _res: Response, next: NextFunction): void {
  const deps = req.app.get('identity') as GuardDeps;
  const rawOrigin = req.get('Origin');
  // Normalize only a bare root trailing slash (e.g. http://host:port/ -> http://host:port)
  // to match parseOrigins() in config.ts; paths or mismatched hosts still fail closed with 403.
  const origin =
    rawOrigin && /^https?:\/\/[^/?#]+\/$/.test(rawOrigin) ? rawOrigin.slice(0, -1) : rawOrigin;
  if (!origin || !deps.auth.allowedOrigins.includes(origin)) {
    next(new ApiError(403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed.'));
    return;
  }
  next();
}

/** Double-submit CSRF for pre-session requests (register/login). */
export function requireAnonymousCsrf(req: Request, _res: Response, next: NextFunction): void {
  try {
    const cookies = parseCookies(req.headers.cookie);
    verifyAnonymousCsrf(req.get(CSRF_HEADER), cookies['edu_csrf']);
    next();
  } catch (err) {
    next(err);
  }
}

/** Authenticate via the HttpOnly access cookie and the durable server
 * session. Logout/revocation take effect immediately: the Redis tombstone
 * short-circuits, and PostgreSQL is the per-request authority. */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const deps = req.app.get('identity') as GuardDeps;
  void (async () => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[ACCESS_COOKIE];
    if (!token) {
      if (cookies[REFRESH_COOKIE]) {
        throw new ApiError(401, 'SESSION_EXPIRED', 'Session has expired.');
      }
      throw new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.');
    }
    const now = nowMs(deps);
    const claims = verifyAccessToken(token, deps.auth, now);
    await ensureRedis(deps.redis);
    const hasTombstone =
      typeof deps.redis.hasTombstone === 'function'
        ? await deps.redis.hasTombstone(claims.sid)
        : Boolean(await deps.redis.exists(tombstoneKey(claims.sid)));
    if (hasTombstone) {
      throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
    }
    const check = await getActiveSession(deps.prisma, claims.sid, now);
    if (!check.ok) {
      if (check.reason === 'revoked') {
        if (typeof deps.redis.setTombstone === 'function') {
          await deps.redis.setTombstone(claims.sid, SESSION_TOMBSTONE_TTL_SEC);
        } else {
          await deps.redis.set(tombstoneKey(claims.sid), '1', 'EX', SESSION_TOMBSTONE_TTL_SEC);
        }
        throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
      }
      if (check.reason === 'expired')
        throw new ApiError(401, 'SESSION_EXPIRED', 'Session has expired.');
      throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
    }
    if (check.user.id !== claims.sub) {
      throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
    }
    if (check.user.role !== 'STUDENT' && check.user.role !== 'ADMIN') {
      throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
    }
    if (check.user.disabledAt !== null && check.user.disabledAt !== undefined) {
      throw new ApiError(
        403,
        'ACCOUNT_DISABLED',
        'Your account has been frozen by the administration. Please contact support.',
      );
    }
    const fullPath = `${req.baseUrl}${req.path}`;
    const allowedDuringForcedChange =
      (req.method === 'GET' && fullPath === '/auth/me') ||
      (req.method === 'PATCH' && fullPath === '/auth/profile') ||
      (req.method === 'POST' && (fullPath === '/auth/logout' || fullPath === '/auth/logout-all'));
    if (check.user.mustChangePassword && !allowedDuringForcedChange) {
      throw new ApiError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'You must change your temporary password before continuing.',
      );
    }
    const allowedBeforeLegalConsent =
      (req.method === 'GET' && fullPath === '/auth/me') ||
      (req.method === 'POST' &&
        (fullPath === '/auth/accept-legal' || fullPath === '/auth/logout' || fullPath === '/auth/logout-all')) ||
      (Boolean(check.user.mustChangePassword) && req.method === 'PATCH' && fullPath === '/auth/profile');
    if (
      check.user.role === 'STUDENT' &&
      check.user.legalConsentAt === null &&
      !allowedBeforeLegalConsent
    ) {
      throw new ApiError(
        403,
        'LEGAL_CONSENT_REQUIRED',
        'You must accept the legal terms before continuing.',
      );
    }
    const safeUser = toSafeUser(check.user);
    req.auth = {
      userId: check.user.id,
      role: check.user.role,
      isSuperAdmin: safeUser.isSuperAdmin,
      permissions: safeUser.permissions,
      sessionId: claims.sid,
      csrfHash: check.csrfHash,
      user: safeUser,
    };
    next();
  })().catch(next);
}

/** Authenticated role denial → 403 (never 401 once identity is proven). */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.'));
    return;
  }
  if (req.auth.role !== 'ADMIN') {
    next(new ApiError(403, 'FORBIDDEN', 'Admin access is required.'));
    return;
  }
  next();
}

/** Strictly Super-Admin-only guard → 403 for Students and Sub-Admins. */
export const requireSuperAdmin: GuardedMiddleware = Object.assign(
  function requireSuperAdminImpl(req: Request, _res: Response, next: NextFunction): void {
    if (!req.auth) {
      next(new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.'));
      return;
    }
    if (req.auth.role !== 'ADMIN') {
      next(new ApiError(403, 'FORBIDDEN', 'Admin access is required.'));
      return;
    }
    if (!req.auth.isSuperAdmin) {
      next(new ApiError(403, 'SUPER_ADMIN_REQUIRED', 'Super administrator access is required.'));
      return;
    }
    next();
  },
  {
    [RBAC_GUARD_META]: {
      kind: 'super-admin' as const,
      permissions: [] as const,
    },
  },
);

/** Granular admin permission guard. Super Admins pass all checks; Sub-Admins must hold
 * at least one of the listed permissions. Fail-closed with 403 PERMISSION_DENIED. */
export function requireAdminPermission(...anyOf: AdminPermission[]): GuardedMiddleware {
  if (anyOf.length === 0) {
    throw new Error('requireAdminPermission requires at least one permission key');
  }
  const middleware: GuardedMiddleware = function requireAdminPermissionImpl(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void {
    if (!req.auth) {
      next(new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.'));
      return;
    }
    if (req.auth.role !== 'ADMIN') {
      next(new ApiError(403, 'FORBIDDEN', 'Admin access is required.'));
      return;
    }
    if (!hasAdminPermission(req.auth, anyOf)) {
      next(new ApiError(403, 'PERMISSION_DENIED', 'You do not have permission for this action.'));
      return;
    }
    next();
  };
  middleware[RBAC_GUARD_META] = {
    kind: 'permission',
    permissions: Object.freeze([...anyOf]),
  };
  return middleware;
}

/** Authenticated student-only role guard → 403 for ADMIN. */
export function requireStudent(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.'));
    return;
  }
  if (req.auth.role !== 'STUDENT') {
    next(new ApiError(403, 'FORBIDDEN', 'Student access is required.'));
    return;
  }
  next();
}

/** Session-bound CSRF for authenticated state-changing requests. */
export function requireSessionCsrf(req: Request, _res: Response, next: NextFunction): void {
  const deps = req.app.get('identity') as GuardDeps;
  void (async () => {
    if (!req.auth) throw new ApiError(401, 'TOKEN_MISSING', 'Authentication is required.');
    // Reuse csrfHash already fetched by requireAuth to avoid a duplicate D1 query.
    let csrfHash = req.auth.csrfHash;
    if (csrfHash === undefined) {
      const session = await deps.prisma.authSession.findUnique({
        where: { id: req.auth.sessionId },
        select: { csrfHash: true },
      });
      csrfHash = session?.csrfHash ?? null;
    }
    const cookies = parseCookies(req.headers.cookie);
    verifySessionCsrf(req.get(CSRF_HEADER), cookies['edu_csrf'], csrfHash);
    next();
  })().catch(next);
}
