import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from './errors.js';
import { type CookieFlags } from './cookies.js';
import { normalizeEmail } from './validation.js';
import type { TokenConfig } from './tokens.js';

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export type GoogleAuthIntent = 'register' | 'login';

export const GOOGLE_STATE_COOKIE = 'edu_google_oauth_state';
export const GOOGLE_VERIFIED_COOKIE = 'edu_google_verified_email';

const STATE_TTL_SEC = 600; // 10 minutes
const VERIFIED_TTL_SEC = 900; // 15 minutes
const GOOGLE_FETCH_TIMEOUT_MS = 5_000;
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const SAFE_STUDENT_RETURN =
  /^#\/(?:dashboard|wallet|notifications|purchases|account(?:\/profile)?|practice|checkout(?:\/result)?|learn\/[^?#]+|package\/[^/?#]+|purchase\/[^/?#]+|assessment\/[^/?#]+)(?:\?[^#]*)?$/;
const MAX_NEXT_LENGTH = 256;

export function sanitizeGoogleNext(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_NEXT_LENGTH) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  if (!trimmed.startsWith('#/')) return null;
  const qIdx = trimmed.indexOf('?');
  const pathRaw = qIdx === -1 ? trimmed : trimmed.slice(0, qIdx);
  const queryPart = qIdx === -1 ? '' : trimmed.slice(qIdx);
  const collapsedPath = pathRaw.slice(1).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  const collapsed = '#' + (collapsedPath || '/');
  const lower = collapsed.toLowerCase();
  if (lower.startsWith('#/admin')) return null;
  let canonicalPath = lower;
  for (const prefix of ['#/learn/', '#/package/', '#/purchase/', '#/assessment/']) {
    if (lower.startsWith(prefix)) {
      canonicalPath = prefix + collapsed.slice(prefix.length);
      break;
    }
  }
  const normalized = canonicalPath + queryPart;
  return SAFE_STUDENT_RETURN.test(normalized) ? normalized : null;
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = GOOGLE_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } catch {
    throw new ApiError(502, 'GOOGLE_AUTH_FAILED', 'Could not reach Google verification service.');
  } finally {
    clearTimeout(timer);
  }
}

const GOOGLE_STATE_COOKIE_PATH = '/api/auth/google/callback';
const GOOGLE_VERIFIED_COOKIE_PATH = '/api/auth';

function formatLaxCookie(
  name: string,
  value: string,
  flags: CookieFlags,
  maxAgeSec: number,
  path: string,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (flags.secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearGoogleStateCookie(flags: CookieFlags): string {
  return formatLaxCookie(GOOGLE_STATE_COOKIE, '', flags, 0, GOOGLE_STATE_COOKIE_PATH);
}

export function clearGoogleVerifiedCookie(flags: CookieFlags): string {
  return formatLaxCookie(GOOGLE_VERIFIED_COOKIE, '', flags, 0, GOOGLE_VERIFIED_COOKIE_PATH);
}

export function resolveOAuthOrigin(
  hostHeader: string | undefined,
  protoHeader: string | undefined,
  allowedOrigins: string[],
): string {
  if (hostHeader) {
    const proto = protoHeader?.split(',')[0]?.trim() || 'https';
    const candidate = `${proto}://${hostHeader.trim()}`;
    if (allowedOrigins.includes(candidate)) return candidate;
    const httpsCandidate = `https://${hostHeader.trim()}`;
    if (allowedOrigins.includes(httpsCandidate)) return httpsCandidate;
  }
  const fallback = allowedOrigins[0];
  if (!fallback) {
    throw new ApiError(500, 'SERVICE_ERROR', 'No allowed origin configured for OAuth.');
  }
  return fallback;
}

export function buildGoogleAuthStart(
  oauth: GoogleOAuthConfig,
  tokenCfg: TokenConfig,
  flags: CookieFlags,
  origin: string,
  intent: GoogleAuthIntent = 'register',
  next?: string | null,
): { redirectUrl: string; cookie: string } {
  const safeIntent: GoogleAuthIntent = intent === 'login' ? 'login' : 'register';
  const safeNext = sanitizeGoogleNext(next);
  const state = randomBytes(24).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  const redirectUri = `${origin}/api/auth/google/callback`;
  const signedState = jwt.sign(
    {
      purpose: 'google-oauth-state',
      state,
      redirectUri,
      codeVerifier,
      intent: safeIntent,
      ...(safeNext ? { next: safeNext } : {}),
    },
    tokenCfg.secret,
    {
      algorithm: 'HS256',
      expiresIn: STATE_TTL_SEC,
      issuer: tokenCfg.issuer,
      audience: tokenCfg.audience,
    },
  );
  const params = new URLSearchParams({
    client_id: oauth.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return {
    redirectUrl: `${GOOGLE_AUTH_URL}?${params.toString()}`,
    cookie: formatLaxCookie(
      GOOGLE_STATE_COOKIE,
      signedState,
      flags,
      STATE_TTL_SEC,
      GOOGLE_STATE_COOKIE_PATH,
    ),
  };
}

function readCookie(header: string | undefined, targetName: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() !== targetName) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

function verifyGoogleJwt(token: string, tokenCfg: TokenConfig): string | jwt.JwtPayload {
  const verifyOptions = {
    algorithms: ['HS256' as const],
    issuer: tokenCfg.issuer,
    audience: tokenCfg.audience,
  };
  try {
    return jwt.verify(token, tokenCfg.secret, verifyOptions);
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError || !tokenCfg.previousSecret) {
      throw err;
    }
    return jwt.verify(token, tokenCfg.previousSecret, verifyOptions);
  }
}

export function readVerifiedGoogleEmail(
  tokenCfg: TokenConfig,
  cookieHeader: string | undefined,
): string | null {
  const raw = readCookie(cookieHeader, GOOGLE_VERIFIED_COOKIE);
  if (!raw) return null;
  try {
    const payload = verifyGoogleJwt(raw, tokenCfg);
    if (
      typeof payload !== 'object' ||
      payload === null ||
      payload['purpose'] !== 'google-register-email' ||
      typeof payload['email'] !== 'string'
    ) {
      return null;
    }
    return normalizeEmail(payload['email']);
  } catch {
    return null;
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function readGoogleStateMeta(
  tokenCfg: TokenConfig,
  cookieHeader: string | undefined,
): { intent: GoogleAuthIntent; next: string | null } {
  const stateCookie = readCookie(cookieHeader, GOOGLE_STATE_COOKIE);
  if (!stateCookie) return { intent: 'register', next: null };
  try {
    const payload = verifyGoogleJwt(stateCookie, tokenCfg);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      payload['purpose'] === 'google-oauth-state'
    ) {
      return {
        intent: payload['intent'] === 'login' ? 'login' : 'register',
        next: sanitizeGoogleNext(payload['next']),
      };
    }
  } catch {
    // Fall back to register intent when cookie is missing/expired/invalid.
  }
  return { intent: 'register', next: null };
}

export function readGoogleStateIntent(
  tokenCfg: TokenConfig,
  cookieHeader: string | undefined,
): GoogleAuthIntent {
  return readGoogleStateMeta(tokenCfg, cookieHeader).intent;
}

export async function completeGoogleCallback(
  oauth: GoogleOAuthConfig,
  tokenCfg: TokenConfig,
  flags: CookieFlags,
  query: { code?: unknown; state?: unknown },
  cookieHeader: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<{ email: string; intent: GoogleAuthIntent; next: string | null; cookies: string[] }> {
  const code = typeof query.code === 'string' ? query.code.trim() : '';
  const state = typeof query.state === 'string' ? query.state.trim() : '';
  const stateCookie = readCookie(cookieHeader, GOOGLE_STATE_COOKIE);
  if (!code || !state || !stateCookie) {
    throw new ApiError(400, 'GOOGLE_AUTH_INVALID', 'Invalid Google verification callback.');
  }

  let expectedState = '';
  let redirectUri = '';
  let codeVerifier = '';
  let intent: GoogleAuthIntent = 'register';
  let next: string | null = null;
  try {
    const payload = verifyGoogleJwt(stateCookie, tokenCfg);
    if (
      typeof payload !== 'object' ||
      payload === null ||
      payload['purpose'] !== 'google-oauth-state' ||
      typeof payload['state'] !== 'string' ||
      typeof payload['redirectUri'] !== 'string' ||
      typeof payload['codeVerifier'] !== 'string' ||
      payload['codeVerifier'].length < 32
    ) {
      throw new Error('invalid state payload');
    }
    if (payload['intent'] === 'login') {
      intent = 'login';
    } else if (payload['intent'] !== undefined && payload['intent'] !== 'register') {
      throw new Error('invalid state intent');
    }
    next = sanitizeGoogleNext(payload['next']);
    expectedState = payload['state'];
    redirectUri = payload['redirectUri'];
    codeVerifier = payload['codeVerifier'];
  } catch {
    throw new ApiError(400, 'GOOGLE_AUTH_EXPIRED', 'Google verification expired. Please try again.');
  }

  if (!safeEqual(state, expectedState)) {
    throw new ApiError(400, 'GOOGLE_AUTH_INVALID', 'Google verification state mismatch.');
  }

  const tokenRes = await fetchWithTimeout(fetchFn, GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    throw new ApiError(502, 'GOOGLE_AUTH_FAILED', 'Could not verify with Google.');
  }
  const tokenData = (await tokenRes.json()) as { access_token?: unknown };
  if (typeof tokenData.access_token !== 'string' || !tokenData.access_token) {
    throw new ApiError(502, 'GOOGLE_AUTH_FAILED', 'Google did not return an access token.');
  }

  const userRes = await fetchWithTimeout(fetchFn, GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) {
    throw new ApiError(502, 'GOOGLE_AUTH_FAILED', 'Could not read Google account email.');
  }
  const userInfo = (await userRes.json()) as { email?: unknown; email_verified?: unknown };
  if (userInfo.email_verified !== true || typeof userInfo.email !== 'string') {
    throw new ApiError(400, 'GOOGLE_EMAIL_UNVERIFIED', 'Your Google account email is not verified.');
  }

  const email = normalizeEmail(userInfo.email);
  const signedEmail = jwt.sign(
    { purpose: 'google-register-email', email },
    tokenCfg.secret,
    {
      algorithm: 'HS256',
      expiresIn: VERIFIED_TTL_SEC,
      issuer: tokenCfg.issuer,
      audience: tokenCfg.audience,
    },
  );
  return {
    email,
    intent,
    next,
    cookies: [
      clearGoogleStateCookie(flags),
      formatLaxCookie(
        GOOGLE_VERIFIED_COOKIE,
        signedEmail,
        flags,
        VERIFIED_TTL_SEC,
        GOOGLE_VERIFIED_COOKIE_PATH,
      ),
    ],
  };
}
