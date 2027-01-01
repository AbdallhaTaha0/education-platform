import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { IdentityContext } from './service.js';
import {
  createAdmin,
  login,
  loginWithGoogle,
  logout,
  logoutAll,
  ok,
  readCsrfCookie,
  readRefreshSecret,
  refresh,
  register,
} from './service.js';
import {
  ACCESS_COOKIE,
  csrfCookie,
  CSRF_COOKIE,
  CSRF_MAX_AGE_SEC,
  parseCookies,
  REFRESH_COOKIE,
  type CookieFlags,
} from './cookies.js';
import { csrfDigest, CSRF_HEADER, issueCsrfToken, verifyAnonymousCsrf } from './csrf.js';
import { ApiError } from './errors.js';
import {
  buildGoogleAuthStart,
  clearGoogleStateCookie,
  clearGoogleVerifiedCookie,
  completeGoogleCallback,
  readGoogleStateMeta,
  readVerifiedGoogleEmail,
  resolveOAuthOrigin,
  sanitizeGoogleNext,
  type GoogleAuthIntent,
} from './google-oauth.js';
import { bindSessionCsrf, getActiveSession, toSafeUser } from './store.js';
import { extractSessionMeta } from './session-meta.js';
import { sha256Hex, verifyAccessToken } from './tokens.js';
import {
  anonymizeStudent,
  updateProfile,
  studentDirectory,
  setStudentAccountStatus,
  listAdmins,
  setAdminAccountStatus,
  revokeUserSession,
  updateAdminPermissions,
  resetSubAdminPassword,
  readStudentWalletAdmin,
} from './profile.js';
import { ADMIN_PERMISSION_GROUPS, ADMIN_PRESETS } from './permissions.js';
import { readStudentProfile, editStudentProfile } from './student-profile.js';
import {
  adminResetStudentPassword,
  confirmPasswordReset,
  requestPasswordReset,
} from './password-recovery.js';
import {
  ADMIN_CREATE_LIMIT,
  ADMIN_PASSWORD_RESET_LIMIT,
  GOOGLE_OAUTH_LIMIT,
  LOGIN_LIMIT,
  PASSWORD_RESET_CONFIRM_LIMIT,
  PASSWORD_RESET_REQUEST_LIMIT,
  REFRESH_LIMIT,
  REGISTER_LIMIT,
} from './rateLimit.js';
import {
  rateLimit as limit,
  requireAdminPermission,
  requireAnonymousCsrf,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireSuperAdmin,
} from './middleware.js';

function asyncRoute(handler: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(next);
  };
}

function setCookies(res: Response, cookies: string[]): void {
  const existing = res.getHeader('Set-Cookie');
  const merged = Array.isArray(existing) ? [...existing.map(String), ...cookies] : cookies;
  res.setHeader('Set-Cookie', merged);
}

function appendNext(baseHash: string, next: string | null): string {
  if (!next) return baseHash;
  const sep = baseHash.includes('?') ? '&' : '?';
  return `${baseHash}${sep}next=${encodeURIComponent(next)}`;
}

function flagsOf(ctx: IdentityContext): CookieFlags {
  return { secure: ctx.auth.cookieSecure };
}

/** Best-effort verified access session id for credential-less logout.
 * Returns undefined for missing/invalid/expired tokens (logout then only
 * clears cookies, which is the correct idempotent no-op). */
function verifiedAccessSession(ctx: IdentityContext, req: Request): string | undefined {
  try {
    const token = parseCookies(req.headers.cookie)[ACCESS_COOKIE];
    if (!token) return undefined;
    const now = ctx.clock ? ctx.clock() : Date.now();
    return verifyAccessToken(token, ctx.auth, now).sid;
  } catch {
    return undefined;
  }
}

/** CSRF bootstrap with a session-lifetime invariant.
 *
 * - No access cookie: anonymous bootstrap, short standalone lifetime.
 * - Valid access cookie + active session: the new value is BOUND to that
 *   same session (never replaced with an unbound value) and its cookie
 *   lives at most for the session's remaining absolute lifetime.
 * - Stale access cookie (expired/revoked/invalid session): 401 without
 *   setting any cookie — a clear reauthentication signal, never a
 *   silently unusable session.
 */
function safeEqualHash(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function createAuthRouter(ctx: IdentityContext): Router {
  const router = Router();

  router.get(
    '/csrf',
    limit('auth-csrf', { windowSec: 60, max: 60 }),
    asyncRoute(async (req, res) => {
      const now = ctx.clock ? ctx.clock() : Date.now();
      const token = issueCsrfToken();
      const cookies = parseCookies(req.headers.cookie);
      const accessToken = cookies[ACCESS_COOKIE];
      if (!accessToken) {
        const refreshSecret = cookies[REFRESH_COOKIE];
        if (refreshSecret && ctx.prisma.refreshToken?.findUnique) {
          const refreshRow = await ctx.prisma.refreshToken.findUnique({
            where: { tokenHash: sha256Hex(refreshSecret) },
            select: { sessionId: true, consumed: true },
          });
          if (refreshRow && !refreshRow.consumed) {
            const tombstoned =
              ctx.redis &&
              typeof ctx.redis.hasTombstone === 'function' &&
              (await ctx.redis.hasTombstone(refreshRow.sessionId));
            const active = tombstoned
              ? null
              : await getActiveSession(ctx.prisma, refreshRow.sessionId, now);
            if (active?.ok && (active.user.disabledAt === null || active.user.disabledAt === undefined)) {
              const existingCsrf = cookies[CSRF_COOKIE];
              if (existingCsrf && active.csrfHash && safeEqualHash(csrfDigest(existingCsrf), active.csrfHash)) {
                res.status(200).json(ok({ ok: true }));
                return;
              }
              const bound = await bindSessionCsrf(ctx.prisma, refreshRow.sessionId, csrfDigest(token), now);
              if (bound) {
                const remainingSec = Math.max(
                  1,
                  Math.floor((active.absoluteExpiresAt.getTime() - now) / 1000),
                );
                setCookies(res, [csrfCookie(token, flagsOf(ctx), remainingSec)]);
                res.status(200).json(ok({ ok: true }));
                return;
              }
            }
          }
        }
        setCookies(res, [csrfCookie(token, flagsOf(ctx), CSRF_MAX_AGE_SEC)]);
        res.status(200).json(ok({ ok: true }));
        return;
      }
      let sessionId: string;
      let sub: string;
      try {
        const claims = verifyAccessToken(accessToken, ctx.auth, now);
        sessionId = claims.sid;
        sub = claims.sub;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
      }
      if (ctx.redis && typeof ctx.redis.hasTombstone === 'function' && (await ctx.redis.hasTombstone(sessionId))) {
        throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
      }
      const check = await getActiveSession(ctx.prisma, sessionId, now);
      if (!check.ok) {
        if (check.reason === 'expired')
          throw new ApiError(401, 'SESSION_EXPIRED', 'Session has expired.');
        if (check.reason === 'revoked')
          throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
        throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
      }
      if (check.user.id !== sub) {
        throw new ApiError(401, 'TOKEN_INVALID', 'Session is invalid.');
      }
      if (check.user.disabledAt !== null && check.user.disabledAt !== undefined) {
        throw new ApiError(
          403,
          'ACCOUNT_DISABLED',
          'Your account has been frozen by the administration. Please contact support.',
        );
      }
      // Avoid an unnecessary D1 write on GET /auth/csrf when the browser already
      // holds the active session's bound CSRF token.
      const existingCsrf = parseCookies(req.headers.cookie)[CSRF_COOKIE];
      if (existingCsrf && check.csrfHash && safeEqualHash(csrfDigest(existingCsrf), check.csrfHash)) {
        res.status(200).json(ok({ ok: true }));
        return;
      }
      const bound = await bindSessionCsrf(ctx.prisma, sessionId, csrfDigest(token), now);
      if (!bound) {
        throw new ApiError(401, 'SESSION_REVOKED', 'Session is invalid.');
      }
      const remainingSec = Math.max(
        1,
        Math.floor((check.absoluteExpiresAt.getTime() - now) / 1000),
      );
      setCookies(res, [csrfCookie(token, flagsOf(ctx), remainingSec)]);
      res.status(200).json(ok({ ok: true }));
    }),
  );

  router.get('/google/status', asyncRoute(async (req, res) => {
    const enabled = Boolean(ctx.auth.googleOAuth);
    const verifiedEmail = enabled ? readVerifiedGoogleEmail(ctx.auth, req.headers.cookie) : null;
    res.status(200).json(ok({ enabled, verifiedEmail }));
  }));

  router.get('/google/start', limit('google-oauth', GOOGLE_OAUTH_LIMIT), asyncRoute(async (req, res) => {
    if (!ctx.auth.googleOAuth) {
      throw new ApiError(503, 'GOOGLE_AUTH_UNCONFIGURED', 'Google verification is not configured.');
    }
    const intent: GoogleAuthIntent = req.query['intent'] === 'login' ? 'login' : 'register';
    const next = sanitizeGoogleNext(req.query['next']);
    const origin = resolveOAuthOrigin(
      req.get('host'),
      req.get('x-forwarded-proto'),
      ctx.auth.allowedOrigins,
    );
    const { redirectUrl, cookie } = buildGoogleAuthStart(
      ctx.auth.googleOAuth,
      ctx.auth,
      flagsOf(ctx),
      origin,
      intent,
      next,
    );
    setCookies(res, [cookie]);
    res.redirect(302, redirectUrl);
  }));

  router.get('/google/callback', limit('google-oauth', GOOGLE_OAUTH_LIMIT), asyncRoute(async (req, res) => {
    const stateMeta = readGoogleStateMeta(ctx.auth, req.headers.cookie);
    if (!ctx.auth.googleOAuth) {
      res.redirect(
        302,
        `/${appendNext(
          stateMeta.intent === 'login' ? '#/login?google=error' : '#/register?google=error',
          stateMeta.next,
        )}`,
      );
      return;
    }
    let intent: GoogleAuthIntent = stateMeta.intent;
    let next: string | null = stateMeta.next;
    try {
      const result = await completeGoogleCallback(
        ctx.auth.googleOAuth,
        ctx.auth,
        flagsOf(ctx),
        { code: req.query['code'], state: req.query['state'] },
        req.headers.cookie,
      );
      intent = result.intent;
      next = result.next;
      if (intent === 'login') {
        const session = await loginWithGoogle(ctx, result.email, extractSessionMeta(req));
        if (!session) {
          // Unknown account: never auto-create; keep verified-email cookie so Register pre-fills it.
          setCookies(res, result.cookies);
          res.redirect(302, `/${appendNext('#/register?google=verified', next)}`);
          return;
        }
        setCookies(res, [
          clearGoogleStateCookie(flagsOf(ctx)),
          clearGoogleVerifiedCookie(flagsOf(ctx)),
          ...session.cookies,
        ]);
        res.redirect(302, `/${next ?? '#/account'}`);
        return;
      }
      const existingUser = await ctx.prisma.user.findUnique({
        where: { email: result.email },
        select: { id: true },
      });
      if (existingUser) {
        setCookies(res, [
          clearGoogleStateCookie(flagsOf(ctx)),
          clearGoogleVerifiedCookie(flagsOf(ctx)),
        ]);
        res.redirect(302, `/${appendNext('#/register?google=exists', next)}`);
        return;
      }
      setCookies(res, result.cookies);
      res.redirect(302, `/${appendNext('#/register?google=verified', next)}`);
    } catch (err) {
      if (intent === 'login') {
        const code = err instanceof ApiError ? err.code : '';
        setCookies(res, [
          clearGoogleStateCookie(flagsOf(ctx)),
          clearGoogleVerifiedCookie(flagsOf(ctx)),
        ]);
        const target =
          code === 'ACCOUNT_DISABLED'
            ? '#/login?google=account_disabled'
            : code === 'ADMIN_GOOGLE_LOGIN_DISABLED'
              ? '#/login?google=disabled'
              : '#/login?google=error';
        res.redirect(302, `/${appendNext(target, next)}`);
        return;
      }
      setCookies(res, [clearGoogleStateCookie(flagsOf(ctx))]);
      res.redirect(302, `/${appendNext('#/register?google=error', next)}`);
    }
  }));

  router.post(
    '/register',
    limit('register', REGISTER_LIMIT),
    requireOrigin,
    requireAnonymousCsrf,
    asyncRoute(async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const csrfToken = cookies[CSRF_COOKIE] ?? '';
      const verifiedEmail = ctx.auth.googleOAuth
        ? readVerifiedGoogleEmail(ctx.auth, req.headers.cookie)
        : null;
      const result = await register(ctx, req.body, csrfToken, verifiedEmail, extractSessionMeta(req));
      if (ctx.auth.googleOAuth) result.cookies.push(clearGoogleVerifiedCookie(flagsOf(ctx)));
      setCookies(res, result.cookies);
      res.status(201).json(ok({ user: result.user }));
    }),
  );

  router.post(
    '/login',
    limit('login', LOGIN_LIMIT),
    requireOrigin,
    requireAnonymousCsrf,
    asyncRoute(async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const csrfToken = cookies[CSRF_COOKIE] ?? '';
      const result = await login(ctx, req.body, csrfToken, extractSessionMeta(req));
      setCookies(res, result.cookies);
      res.status(200).json(ok({ user: result.user }));
    }),
  );

  router.post(
    '/refresh',
    limit('refresh', REFRESH_LIMIT),
    requireOrigin,
    asyncRoute(async (req, res) => {
      const result = await refresh(ctx, {
        refreshSecret: readRefreshSecret(req.headers.cookie),
        csrfHeader: req.get(CSRF_HEADER),
        csrfCookie: readCsrfCookie(req.headers.cookie),
      });
      setCookies(res, result.cookies);
      res.status(200).json(ok({ user: result.user }));
    }),
  );

  router.post(
    '/password-reset/request',
    limit('password-reset-request', PASSWORD_RESET_REQUEST_LIMIT),
    requireOrigin,
    requireAnonymousCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      const result = await requestPasswordReset(ctx, req.body, req.ip);
      res.status(200).json(ok(result));
    }),
  );

  router.post(
    '/password-reset/confirm',
    limit('password-reset-confirm', PASSWORD_RESET_CONFIRM_LIMIT),
    requireOrigin,
    requireAnonymousCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      const result = await confirmPasswordReset(ctx, req.body, req.ip);
      res.status(200).json(ok(result));
    }),
  );

  router.post(
    '/logout',
    limit('auth-logout', { windowSec: 60, max: 30 }),
    requireOrigin,
    asyncRoute(async (req, res) => {
      const secret = readRefreshSecret(req.headers.cookie);
      let accessSessionId: string | undefined;
      if (secret) {
        // A presented credential must still prove CSRF intent.
        const cookies = parseCookies(req.headers.cookie);
        verifyAnonymousCsrf(req.get(CSRF_HEADER), cookies[CSRF_COOKIE]);
      } else {
        // No refresh cookie: fall back to the verified access-token session
        // so logout still revokes durably instead of clearing cookies only.
        // Failures stay anonymous — logout remains idempotent.
        accessSessionId = verifiedAccessSession(ctx, req);
        if (accessSessionId) {
          const cookies = parseCookies(req.headers.cookie);
          verifyAnonymousCsrf(req.get(CSRF_HEADER), cookies[CSRF_COOKIE]);
        }
      }
      const cleared = await logout(ctx, { refreshSecret: secret, accessSessionId });
      setCookies(res, cleared);
      res.status(200).json(ok({ ok: true }));
    }),
  );

  router.post(
    '/logout-all',
    limit('auth-logout-all', { windowSec: 60, max: 15 }),
    requireOrigin,
    requireAuth,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      const result = await logoutAll(ctx, req.auth?.userId ?? '');
      setCookies(res, result.cookies);
      res.status(200).json(ok({ ok: true, revoked: result.revoked.length }));
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const user = req.auth?.user ?? null;
      if (user && user.role === 'STUDENT' && typeof ctx.prisma.studentProfile?.findUnique === 'function') {
        let schoolYear: string | null = null;
        try {
          const profile = await ctx.prisma.studentProfile.findUnique({
            where: { userId: user.id },
            select: { schoolYear: true },
          });
          schoolYear = profile?.schoolYear ?? null;
        } catch {
          schoolYear = null;
        }
        res.status(200).json(ok({ user: { ...user, schoolYear } }));
        return;
      }
      res.status(200).json(ok({ user }));
    }),
  );
  router.post(
    '/accept-legal',
    limit('auth-accept-legal', { windowSec: 60, max: 20 }),
    requireOrigin,
    requireAuth,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      const consentCookie = `fayq_legal_consent=v1; Path=/; Max-Age=31536000; SameSite=Lax${ctx.auth.cookieSecure ? '; Secure' : ''}`;
      if (req.auth!.user.legalConsentAt !== null) {
        setCookies(res, [consentCookie]);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(ok({ user: req.auth!.user }));
        return;
      }
      const now = new Date(ctx.clock ? ctx.clock() : Date.now());
      const updated = await ctx.prisma.user.update({
        where: { id: req.auth!.userId },
        data: { legalConsentAt: now },
      });
      setCookies(res, [consentCookie]);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(ok({ user: toSafeUser(updated) }));
    }),
  );
  router.patch('/profile',limit('profile-edit',LOGIN_LIMIT),requireOrigin,requireAuth,requireSessionCsrf,asyncRoute(async(req,res)=>{
    res.json(ok(await updateProfile(ctx,req.auth!.userId,req.auth!.sessionId,req.body)));
  }));
  router.get('/student-profile',requireAuth,asyncRoute(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.json(ok(await readStudentProfile(ctx,req.auth!.userId)));
  }));
  router.patch('/student-profile',limit('student-profile-edit',LOGIN_LIMIT),requireOrigin,requireAuth,requireSessionCsrf,asyncRoute(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.json(ok(await editStudentProfile(ctx,req.auth!.userId,req.auth!.userId,req.auth!.sessionId,req.body)));
  }));

  return router;
}

const ADMIN_RETURN_HASH_RE = /^#\/admin(?:\/[a-zA-Z0-9_-]+)*$/;
const DEFAULT_ADMIN_RETURN_HASH = '#/admin/summary';

/** Restrict Cloudflare Access return targets to same-origin admin hash routes only. */
export function sanitizeAdminReturnHash(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_ADMIN_RETURN_HASH;
  let value = raw.trim();
  if (value.startsWith('/admin')) value = `#${value}`;
  if (value.length > 160 || !ADMIN_RETURN_HASH_RE.test(value)) return DEFAULT_ADMIN_RETURN_HASH;
  return value;
}

/** Authenticated ADMIN-only identity administration. */
export function createAdminRouter(ctx: IdentityContext): Router {
  const router = Router();
  // Intentionally unauthenticated inside the app: Cloudflare Access gates /api/admin/* at the edge.
  // Returns no data or state change; completes MFA cookie issuance and lands back in the SPA.
  router.get('/access-entry', (req, res) => {
    const lang = req.query['lang'] === 'en' ? 'en' : 'ar';
    const safeHash = sanitizeAdminReturnHash(req.query['returnTo']);
    res.setHeader('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    res.redirect(302, `/${lang}${safeHash}`);
  });
  router.get('/students',requireAuth,requireAdminPermission('students.view','students.manage','students.enrollments','parent_reports.manage'),asyncRoute(async(req,res)=>{res.json(ok(await studentDirectory(ctx,req.query)));}));
  router.get('/students/:studentId/profile',limit('admin-student-profile-read', { windowSec: 60, max: 60 }),requireAuth,requireAdminPermission('students.view','students.manage','students.enrollments','parent_reports.manage','grading.review'),asyncRoute(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.json(ok(await readStudentProfile(ctx,String(req.params.studentId),req.auth!.userId)));
  }));
  router.patch('/students/:studentId/profile',limit('admin-student-profile-edit',LOGIN_LIMIT),requireOrigin,requireAuth,requireAdminPermission('students.manage'),requireSessionCsrf,asyncRoute(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.json(ok(await editStudentProfile(ctx,String(req.params.studentId),req.auth!.userId,req.auth!.sessionId,req.body,true)));
  }));

  router.patch(
    '/students/:studentId/status',
    limit('admin-student-status', LOGIN_LIMIT),
    requireOrigin,
    requireAuth,
    requireAdminPermission('students.manage'),
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(ok(await setStudentAccountStatus(ctx, req.auth!.userId, String(req.params.studentId), req.body)));
    }),
  );

  router.post(
    '/students/:studentId/password-reset',
    limit('admin-password-reset', ADMIN_PASSWORD_RESET_LIMIT),
    requireOrigin,
    requireAuth,
    requireAdminPermission('students.manage'),
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await adminResetStudentPassword(
        ctx,
        req.auth!.userId,
        String(req.params.studentId),
        req.body,
        req.ip,
      );
      res.status(200).json(ok(result));
    }),
  );

  router.post(
    '/students/:studentId/anonymize',
    limit('admin-student-anonymize', ADMIN_PASSWORD_RESET_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await anonymizeStudent(
        ctx,
        req.auth!.userId,
        String(req.params.studentId),
        req.body,
      );
      res.status(200).json(ok(result));
    }),
  );

  router.get('/students/:studentId/wallet', limit('admin-student-wallet-read', { windowSec: 60, max: 60 }), requireAuth, requireAdminPermission('wallet.adjust', 'recharge.review'), asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok(await readStudentWalletAdmin(ctx, String(req.params.studentId))));
  }));

  router.get('/users/permissions-catalog', requireAuth, requireSuperAdmin, asyncRoute(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok({ groups: ADMIN_PERMISSION_GROUPS, presets: ADMIN_PRESETS }));
  }));

  router.get('/users', requireAuth, requireSuperAdmin, asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok(await listAdmins(ctx, req.query)));
  }));

  router.patch(
    '/users/:userId/permissions',
    limit('admin-user-permissions', LOGIN_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(ok(await updateAdminPermissions(ctx, req.auth!.userId, String(req.params.userId), req.body)));
    }),
  );

  router.post(
    '/users/:userId/password-reset',
    limit('admin-user-password-reset', ADMIN_PASSWORD_RESET_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(ok(await resetSubAdminPassword(ctx, req.auth!.userId, String(req.params.userId), req.body)));
    }),
  );

  router.patch(
    '/users/:userId/status',
    limit('admin-user-status', LOGIN_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(ok(await setAdminAccountStatus(ctx, req.auth!.userId, String(req.params.userId), req.body)));
    }),
  );

  router.delete(
    '/users/:userId/sessions/:sessionId',
    limit('admin-session-revoke', LOGIN_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok(
          await revokeUserSession(
            ctx,
            req.auth!.userId,
            String(req.params.userId),
            String(req.params.sessionId),
          ),
        ),
      );
    }),
  );

  router.post(
    '/users',
    limit('admin-create', ADMIN_CREATE_LIMIT),
    requireOrigin,
    requireAuth,
    requireSuperAdmin,
    requireSessionCsrf,
    asyncRoute(async (req, res) => {
      const created = await createAdmin(ctx, req.body, req.auth!.userId);
      res.status(201).json(ok({ user: created }));
    }),
  );

  return router;
}
