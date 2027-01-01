/**
 * Cookie-session API client. Auth credentials (edu_access/edu_refresh) are
 * HttpOnly: this module NEVER reads them, only sends them implicitly via
 * `credentials: 'include'`. The only cookie value ever read is the
 * JavaScript-readable CSRF synchronizer (edu_csrf). Nothing auth-related is
 * written to localStorage, sessionStorage, or IndexedDB — only the language
 * preference (owned by i18n.tsx).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LanguageProvider, useLang, type Lang } from './i18n';
import { clearLegalConsentCookie } from './features/identity/consent';

const API_BASE: string = (import.meta.env['VITE_API_BASE'] as string | undefined) || '/api';
const CSRF_COOKIE = 'edu_csrf';
const CSRF_HEADER = 'x-csrf-token';
const ADMIN_API_PATH_RE = /^\/admin(?:\/|\?|$)/;
const ADMIN_RETURN_HASH_RE = /^#\/admin(?:\/[a-zA-Z0-9_-]+)*$/;
const DEFAULT_ADMIN_RETURN_HASH = '#/admin/summary';

let adminAccessRequired = false;
const adminAccessListeners = new Set<() => void>();

function isAdminApiPath(path: string): boolean {
  return ADMIN_API_PATH_RE.test(path);
}

function setAdminAccessRequired(required: boolean): void {
  if (adminAccessRequired === required) return;
  adminAccessRequired = required;
  for (const listener of adminAccessListeners) listener();
}

export function isAdminAccessRequired(): boolean {
  return adminAccessRequired;
}

export function subscribeAdminAccessRequired(listener: () => void): () => void {
  adminAccessListeners.add(listener);
  return () => {
    adminAccessListeners.delete(listener);
  };
}

export function buildAdminAccessEntryUrl(lang: Lang, currentHash?: string): string {
  const raw = (currentHash ?? (typeof window !== 'undefined' ? window.location.hash : '')).split('?')[0]?.trim() ?? '';
  const safeHash = raw.length <= 160 && ADMIN_RETURN_HASH_RE.test(raw) ? raw : DEFAULT_ADMIN_RETURN_HASH;
  return `${API_BASE}/admin/access-entry?lang=${lang}&returnTo=${encodeURIComponent(safeHash)}`;
}

export interface SafeUser {
  id: string;
  email: string;
  phone: string;
  displayName: string;
  role: 'STUDENT' | 'ADMIN';
  isSuperAdmin?: boolean;
  adminPreset?: string | null;
  adminTitle?: string | null;
  permissions?: string[];
  schoolYear?: string | null;
  createdAt: string;
  mustChangePassword?: boolean;
  legalConsentAt?: string | null;
}

export interface ApiFailure {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/** Read ONLY the CSRF synchronizer value. Auth cookies are HttpOnly and
 * therefore invisible here by construction. */
export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${CSRF_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(CSRF_COOKIE.length + 1)) : null;
}

const AUTH_REFRESH_TIMEOUT_MS = 15_000;
let csrfPromise: Promise<string> | null = null;

async function ensureCsrf(force = false): Promise<string> {
  const existing = force ? null : readCsrfCookie();
  if (existing) return existing;
  if (!force && csrfPromise) return csrfPromise;
  const pending = (async () => {
    const res = await fetchWithTimeout(
      `${API_BASE}/auth/csrf`,
      {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      },
      AUTH_REFRESH_TIMEOUT_MS,
    );
    if (!res.ok) throw new ApiError(res.status, 'SERVICE_ERROR', 'Service unavailable.');
    const token = readCsrfCookie();
    if (!token) throw new ApiError(res.status, 'SERVICE_ERROR', 'Service unavailable.');
    return token;
  })();
  csrfPromise = pending;
  try {
    return await pending;
  } finally {
    if (csrfPromise === pending) csrfPromise = null;
  }
}

async function parseFailure(res: Response): Promise<ApiFailure> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
    };
    return {
      code: body.error?.code ?? 'SERVICE_ERROR',
      message: body.error?.message ?? 'Service unavailable.',
      details: body.error?.details,
    };
  } catch {
    return { code: 'SERVICE_ERROR', message: 'Service unavailable.' };
  }
}

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const REFRESHABLE = new Set(['SESSION_EXPIRED', 'TOKEN_INVALID', 'TOKEN_MISSING']);

function canAttemptRefresh(code: string): boolean {
  if (!REFRESHABLE.has(code)) return false;
  // An active session retains edu_csrf after the short-lived edu_access cookie
  // expires; a first-time anonymous visitor has neither cookie.
  return code !== 'TOKEN_MISSING' || Boolean(readCsrfCookie());
}

/** Coordinated refresh: at most one in-flight attempt shared by all callers.
 * Prevents refresh storms and infinite retry loops (single retry only). */
let refreshPromise: Promise<boolean> | null = null;

function refreshOnce(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const rotate = async (): Promise<boolean> => {
          // Another tab (or an earlier, delayed 401) may already have renewed
          // the shared cookies. Check them inside the origin-wide lock first.
          const current = await fetchWithTimeout(
            `${API_BASE}/auth/me`,
            {
              credentials: 'include',
              headers: { Accept: 'application/json' },
            },
            AUTH_REFRESH_TIMEOUT_MS,
          );
          if (current.ok) return true;
          if (current.status !== 401 || !canAttemptRefresh((await parseFailure(current)).code)) return false;
          let csrf = await ensureCsrf();
          let res = await fetchWithTimeout(
            `${API_BASE}/auth/refresh`,
            {
              method: 'POST',
              credentials: 'include',
              headers: { Accept: 'application/json', [CSRF_HEADER]: csrf },
            },
            AUTH_REFRESH_TIMEOUT_MS,
          );
          if (res.status === 403 && (await parseFailure(res.clone())).code === 'CSRF_INVALID') {
            // Refresh rejects CSRF before consuming the token; rebind via /auth/csrf and retry once.
            csrf = await ensureCsrf(true);
            res = await fetchWithTimeout(
              `${API_BASE}/auth/refresh`,
              {
                method: 'POST',
                credentials: 'include',
                headers: { Accept: 'application/json', [CSRF_HEADER]: csrf },
              },
              AUTH_REFRESH_TIMEOUT_MS,
            );
          }
          return res.ok;
        };
        return typeof navigator !== 'undefined' && navigator.locks
          ? await navigator.locks.request('fayq-session-refresh', rotate)
          : await rotate();
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

const DEFAULT_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const callerSignal = init.signal;
  if (typeof AbortController === 'undefined') {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      throw new ApiError(0, 'NETWORK_ERROR', 'Network error. Please check your connection.');
    }
  }
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }
  const timer = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : undefined;
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(0, 'TIMEOUT_ERROR', 'Request timed out.');
    }
    if (callerSignal?.aborted) {
      throw err;
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Network error. Please check your connection.');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

export interface ApiOptions {
  method?: string;
  body?: Record<string, unknown>;
  /** Retry once via refresh when the session may have expired. Default true for GET. */
  retryOnAuth?: boolean;
  /** Optional caller abort signal composed with the default request timeout. */
  signal?: AbortSignal;
  /** Optional per-request timeout override in milliseconds. */
  timeoutMs?: number;
}

/** Cookie transport shared by JSON, downloads and replayable FormData.
 * Mutations may opt in only when a refreshable 401 comes from authentication
 * middleware before business logic. Network/5xx failures are never replayed.
 */
let onAuthExhausted: ((code: string) => void) | null = null;
const AUTH_CHANNEL_NAME = 'fayq-auth-sync';

function broadcastAuthLogout(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    ch.postMessage({ type: 'logout' });
    ch.close();
  } catch {
    // Ignore in restricted contexts.
  }
}

function redirectToLogin(): void {
  clearLegalConsentCookie();
  const alreadyOnLogin = window.location.pathname === '/' && window.location.hash === '#/login';
  window.location.assign('/#/login');
  if (alreadyOnLogin) {
    window.location.reload();
  }
}

export async function apiResponse(
  path: string,
  options: RequestInit & { retryOnAuth?: boolean; timeoutMs?: number } = {},
): Promise<Response> {
  const { retryOnAuth, timeoutMs, ...init } = options;
  const method = (init.method ?? 'GET').toUpperCase();
  const adminPath = isAdminApiPath(path);
  const checkAdminAccess = (response: Response): Response => {
    if (!adminPath) return response;
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      setAdminAccessRequired(true);
      throw new ApiError(401, 'CLOUDFLARE_ACCESS_REQUIRED', 'Cloudflare Access verification required.');
    }
    if (response.status > 0) setAdminAccessRequired(false);
    return response;
  };
  const attempt = async (): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    // Refresh may rebind the CSRF cookie. Read it again for the retry.
    if (STATE_CHANGING.has(method)) headers.set(CSRF_HEADER, await ensureCsrf());
    const redirect = init.redirect ?? (adminPath ? 'manual' : undefined);
    return fetchWithTimeout(
      `${API_BASE}${path}`,
      {
        ...init,
        method,
        credentials: 'include',
        headers,
        ...(redirect !== undefined ? { redirect } : {}),
      },
      timeoutMs,
    );
  };

  let res = checkAdminAccess(await attempt());
  const retry = retryOnAuth ?? method === 'GET';
  if (res.status === 401 && retry) {
    const failure = await parseFailure(res.clone());
    if (canAttemptRefresh(failure.code) && (await refreshOnce())) {
      res = checkAdminAccess(await attempt());
    } else {
      onAuthExhausted?.(failure.code);
      throw new ApiError(res.status, failure.code, failure.message, failure.details);
    }
  }
  if (!res.ok) {
    const failure = await parseFailure(res);
    throw new ApiError(res.status, failure.code, failure.message, failure.details);
  }
  return res;
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const res = await apiResponse(path, {
    method: options.method,
    retryOnAuth: options.retryOnAuth,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    ...(options.body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.body),
    }),
  });
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status || 502, 'INVALID_RESPONSE', 'Unexpected non-JSON response from server.');
  }
}

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: SafeUser | null;
  lastAuthCode: string | null;
  reload: () => Promise<void>;
  logout: () => Promise<string | null>;
  logoutAll: () => Promise<string | null>;
  /** A protected request has exhausted coordinated refresh and still failed authentication. */
  invalidateSession: (code: string) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children, initialLang }: { children: ReactNode; initialLang?: Lang }): JSX.Element {
  return (
    <LanguageProvider initialLang={initialLang}>
      <AuthInner>{children}</AuthInner>
    </LanguageProvider>
  );
}

function AuthInner({ children }: { children: ReactNode }): JSX.Element {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<SafeUser | null>(null);
  const [lastAuthCode, setLastAuthCode] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    try {
      const body = await apiFetch<{ data: { user: SafeUser } }>('/auth/me', { retryOnAuth: true });
      if (!mounted.current) return;
      setUser(body.data.user);
      setStatus('authenticated');
      setLastAuthCode(null);
    } catch (err) {
      if (!mounted.current) return;
      setUser(null);
      setStatus('anonymous');
      if (err instanceof ApiError) setLastAuthCode(err.code);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const logout = useCallback(async (): Promise<string | null> => {
    try {
      await apiFetch('/auth/logout', { method: 'POST', retryOnAuth: false });
      broadcastAuthLogout();
      if (mounted.current) {
        setUser(null);
        setStatus('anonymous');
        setLastAuthCode(null);
      }
      redirectToLogin();
      return null;
    } catch (err) {
      // Server logout failed: the session may still be active, so keep the
      // authenticated state and surface the error instead of faking success.
      return err instanceof ApiError ? err.code : 'SERVICE_ERROR';
    }
  }, []);

  const logoutAll = useCallback(async (): Promise<string | null> => {
    try {
      await apiFetch('/auth/logout-all', { method: 'POST', retryOnAuth: false });
      broadcastAuthLogout();
      if (mounted.current) {
        setUser(null);
        setStatus('anonymous');
        setLastAuthCode(null);
      }
      redirectToLogin();
      return null;
    } catch (err) {
      return err instanceof ApiError ? err.code : 'SERVICE_ERROR';
    }
  }, []);

  const invalidateSession = useCallback((code: string) => {
    if (!mounted.current) return;
    setUser(null);
    setStatus('anonymous');
    setLastAuthCode(code);
  }, []);

  useEffect(() => {
    onAuthExhausted = invalidateSession;
    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
        ch.onmessage = (ev) => {
          if (ev.data?.type === 'logout' && mounted.current) {
            setUser(null);
            setStatus('anonymous');
            setLastAuthCode('SESSION_REVOKED');
          }
        };
      } catch {
        ch = null;
      }
    }
    return () => {
      if (onAuthExhausted === invalidateSession) onAuthExhausted = null;
      ch?.close();
    };
  }, [invalidateSession]);

  const value = useMemo(
    () => ({ status, user, lastAuthCode, reload, logout, logoutAll, invalidateSession }),
    [status, user, lastAuthCode, reload, logout, logoutAll, invalidateSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export { useLang };
