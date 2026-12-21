// @ts-expect-error Cloudflare Workers runtime built-in module
import { DurableObject } from 'cloudflare:workers';
import { AsyncLocalStorage } from 'node:async_hooks';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { createApp } from './app.js';
import { loadConfig, type ServerConfig } from './config.js';
import { getLogger } from './logger.js';
import { CloudflareCache, type KVNamespaceLike, type RateLimiterLike } from './infra/cache.js';
import { resolveRateLimiterForScope } from './infra/rate-limit-scopes.js';
import {
  DurableObjectLockProvider,
  MutexDurableObject as BaseMutexDurableObject,
  setLockProvider,
  withEntityLocks,
  type DurableObjectNamespaceLike,
} from './infra/locks-do.js';
import { createStorageClient, setWorkerR2BucketResolver, type R2BucketLike } from './infra/storage.js';
import { createDrmClient } from './modules/catalog/drmClient.js';
import { reconcilePendingOperations } from './modules/catalog/deletion/reconciler.js';
import { reconcileRetiredMedia } from './modules/catalog/media/retirement.js';
import { packageReconcileProbeSql, reconcilePackages } from './modules/catalog/packages-hooks.js';
import { setPackageBackgroundRunner, setPackageEdgeCachePurger } from './modules/catalog/packages-public.js';
import { reconcileExpiredSessions } from './modules/learning/expiry/reconciler.js';
import { reconcileMaterialObjects } from './modules/learning/materials/service.js';
import { cleanupNotifications, runNotificationDeliveryPass } from './modules/notifications/delivery.js';
import {
  createDurableObjectPublisher,
  handleNotificationsWebSocket,
  UserRealtimeDurableObject as BaseUserRealtimeDurableObject,
} from './modules/notifications/realtime-do.js';
import { setLiveSignalResolver, setSessionRevocationResolver } from './modules/notifications/live-signal.js';
import { HTML_CSP, setEdgeSsrBundle, type SiteData } from './modules/seo/router.js';
import { cleanupExpiredProofs, reconcileOrphanWalletEntries } from './modules/wallet/cleanup/service.js';
import { cleanupExpiredPasswordResetTokens } from './modules/identity/password-recovery.js';
import { cleanupExpiredAuthSessions } from './modules/identity/store.js';
import { cleanupOperationalRetention } from './modules/platform-ops/retention.js';
import {
  setEmailBackgroundRunner,
  setWorkerEmailBinding,
  type WorkerEmailBinding,
} from './infra/email.js';
// @ts-expect-error Prebuilt Vite SSR bundle emitted by `npm --prefix client run build:cloudflare`
import { renderPublicPage } from '../../client/dist-ssr/entry-server.mjs';
// @ts-expect-error Raw index.html template emitted by `npm --prefix client run build:cloudflare`
import EDGE_INDEX_HTML from '../../client/dist/index.html';

export class MutexDurableObject extends (DurableObject as new (ctx: unknown, env: unknown) => object) {
  private readonly impl: BaseMutexDurableObject;
  constructor(ctx: ConstructorParameters<typeof BaseMutexDurableObject>[0], env: unknown) {
    super(ctx, env);
    this.impl = new BaseMutexDurableObject(ctx, env);
  }
  fetch(request: Request): Promise<Response> {
    return this.impl.fetch(request);
  }
  alarm(): Promise<void> {
    return this.impl.alarm();
  }
}

export class UserRealtimeDurableObject extends (DurableObject as new (ctx: unknown, env: unknown) => object) {
  private readonly impl: BaseUserRealtimeDurableObject;
  constructor(ctx: ConstructorParameters<typeof BaseUserRealtimeDurableObject>[0], env: unknown) {
    super(ctx, env);
    this.impl = new BaseUserRealtimeDurableObject(ctx, env);
  }
  fetch(request: Request): Promise<Response> {
    return this.impl.fetch(request);
  }
  webSocketMessage(ws: WebSocket): Promise<void> {
    return this.impl.webSocketMessage(ws);
  }
  webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    return this.impl.webSocketClose(ws, code, reason);
  }
  webSocketError(ws: WebSocket): Promise<void> {
    return this.impl.webSocketError(ws);
  }
  alarm(): Promise<void> {
    return this.impl.alarm();
  }
}

setEdgeSsrBundle({
  html: EDGE_INDEX_HTML as string,
  renderPublicPage: renderPublicPage as (data: SiteData) => { head: string; body: string },
});

const SSR_ASSET_VERSION = (
  (EDGE_INDEX_HTML as string).match(/\/assets\/[^"'?\s]+/g)?.join(',') ?? 'v1'
).replace(/[^a-zA-Z0-9._-]/g, '');

export interface WorkerEnv {
  DB: unknown;
  SESSION_KV: KVNamespaceLike;
  MUTEX_DO: DurableObjectNamespaceLike;
  USER_REALTIME_DO: DurableObjectNamespaceLike;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  MEDIA_BUCKET?: unknown;
  EMAIL?: WorkerEmailBinding;
  RL_LOGIN?: RateLimiterLike;
  RL_REFRESH?: RateLimiterLike;
  RL_PUBLIC?: RateLimiterLike;
  RL_PLAYBACK?: RateLimiterLike;
  RL_HEARTBEAT?: RateLimiterLike;
  RL_MATERIALS?: RateLimiterLike;
  PASSWORD_PEPPER?: string;
  AUTH_JWT_SECRET_PREVIOUS?: string;
  [key: string]: unknown;
}

export interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

function buildConfig(env: WorkerEnv): ServerConfig {
  const stringEnv: NodeJS.ProcessEnv = {
    DATABASE_URL: 'file:d1.sqlite',
    REDIS_URL: 'cloudflare://kv',
    AUTH_ISSUER: 'fayq-education-platform',
    AUTH_AUDIENCE: 'fayq-education-platform',
  };
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string') stringEnv[k] = v;
  }
  if (!stringEnv.ALLOWED_ORIGINS?.trim()) {
    stringEnv.ALLOWED_ORIGINS = 'https://fayqedu.com';
  }
  return loadConfig(stringEnv);
}

export interface RequestBindings {
  env: WorkerEnv;
}

const D1_BOOKMARK_COOKIE = 'edu_d1_bm';

function readD1BookmarkCookie(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === D1_BOOKMARK_COOKIE) {
      const value = part.slice(idx + 1).trim();
      if (/^[A-Za-z0-9._-]{1,128}$/.test(value)) return value;
    }
  }
  return undefined;
}

interface D1SessionLike {
  getBookmark?: () => string | null;
}

interface RequestContextStore {
  env: WorkerEnv;
  ctx?: ExecutionContextLike;
  bookmark?: string;
  d1Session?: D1SessionLike;
  prisma?: PrismaClient;
}

const requestStorage = new AsyncLocalStorage<RequestContextStore>();

export function runInBackground(promise: Promise<unknown>): void {
  requestStorage.getStore()?.ctx?.waitUntil(promise);
}

setPackageBackgroundRunner((promise) => runInBackground(promise));
setPackageEdgeCachePurger(async (packageIds) => {
  type EdgeCacheDeleteLike = { delete(req: Request): Promise<boolean> };
  const edgeCache = (globalThis as unknown as { caches?: { default?: EdgeCacheDeleteLike } }).caches?.default;
  if (!edgeCache) return;
  const origin = requestStorage.getStore()?.env.SEO_PUBLIC_ORIGIN;
  const base = typeof origin === 'string' && origin.startsWith('https://') ? origin.replace(/\/+$/, '') : 'https://fayqedu.com';
  const urls = new Set<string>([
    `${base}/api/catalog/packages`,
    `${base}/ar/courses?__v=${SSR_ASSET_VERSION}`,
    `${base}/en/courses?__v=${SSR_ASSET_VERSION}`,
  ]);
  for (const id of packageIds) {
    urls.add(`${base}/api/catalog/packages/${id}`);
    urls.add(`${base}/ar/package/${id}?__v=${SSR_ASSET_VERSION}`);
    urls.add(`${base}/en/package/${id}?__v=${SSR_ASSET_VERSION}`);
  }
  await Promise.all([...urls].map((u) => edgeCache.delete(new Request(u, { method: 'GET' })).catch(() => false)));
});

setLiveSignalResolver(() => {
  const ns = requestStorage.getStore()?.env.USER_REALTIME_DO;
  return ns ? createDurableObjectPublisher(ns) : null;
});

setSessionRevocationResolver(() => {
  const ns = requestStorage.getStore()?.env.USER_REALTIME_DO;
  if (!ns) return null;
  return async (userId: string, sessionId: string) => {
    const stub = ns.get(ns.idFromName(userId));
    const res = await stub.fetch('https://realtime.internal/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revokedSessionId: sessionId }),
    });
    await res.body?.cancel().catch(() => undefined);
  };
});

function currentEnv(): WorkerEnv | undefined {
  return requestStorage.getStore()?.env;
}

/**
 * Forward property access and method calls to the current request's live
 * Cloudflare binding stored in `requestStorage`, ensuring cached isolate objects
 * never retain or share I/O handles across requests.
 */
function scopedBindingProxy<T extends object>(getter: (env: WorkerEnv) => T): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      const env = currentEnv();
      if (!env) {
        throw new Error('Worker request bindings accessed outside of active request context.');
      }
      const target = getter(env);
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Instantiate a fresh PrismaClient + PrismaD1 adapter per Cloudflare Worker
 * request so no DataLoader batch, Promise gate, or D1 I/O handle is ever shared
 * across concurrent requests on the same isolate.
 */
function createRequestPrisma(
  db: WorkerEnv['DB'],
  bookmark?: string,
): { prisma: PrismaClient; d1Session?: D1SessionLike } {
  const hasSession =
    Boolean(db) && typeof (db as { withSession?: (constraint?: string) => unknown }).withSession === 'function';
  const sessionDb = hasSession
    ? (db as { withSession: (constraint?: string) => unknown }).withSession(bookmark || 'first-primary')
    : db;
  const adapter = new PrismaD1(sessionDb as unknown as ConstructorParameters<typeof PrismaD1>[0]);
  const prisma = new PrismaClient({ adapter });
  const origTransaction = prisma.$transaction.bind(prisma);
  prisma.$transaction = (async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: PrismaClient) => Promise<unknown>)(prisma);
    }
    return origTransaction(arg as never);
  }) as typeof prisma.$transaction;
  return { prisma, d1Session: hasSession ? (sessionDb as D1SessionLike) : undefined };
}

function getRequestPrisma(): PrismaClient {
  const store = requestStorage.getStore();
  if (!store) {
    throw new Error('Worker Prisma client accessed outside of active request context.');
  }
  if (!store.prisma) {
    const created = createRequestPrisma(store.env.DB, store.bookmark);
    store.prisma = created.prisma;
    store.d1Session = created.d1Session;
  }
  return store.prisma;
}

let warnedMissingPasswordPepper = false;

function buildIsolateRuntime(env: WorkerEnv) {
  const config = buildConfig(env);
  if (config.isProduction && !config.argon2.pepper && !warnedMissingPasswordPepper) {
    warnedMissingPasswordPepper = true;
    getLogger().warn(
      'PASSWORD_PEPPER is not configured in production; password hashing is running without an application pepper',
    );
  }
  const lockProvider = new DurableObjectLockProvider(
    scopedBindingProxy((e) => e.MUTEX_DO as unknown as object) as unknown as DurableObjectNamespaceLike,
  );
  setLockProvider(lockProvider);
  setEmailBackgroundRunner((promise) => runInBackground(promise));
  setWorkerEmailBinding({
    send: async (message) => {
      const binding = requestStorage.getStore()?.env.EMAIL ?? env.EMAIL;
      if (!binding) throw new Error('Cloudflare send_email binding (EMAIL) is not configured.');
      return binding.send(message);
    },
  });
  setWorkerR2BucketResolver(() => requestStorage.getStore()?.env.MEDIA_BUCKET as R2BucketLike | undefined);
  const cache = new CloudflareCache(
    scopedBindingProxy((e) => e.SESSION_KV as unknown as object) as unknown as KVNamespaceLike,
    lockProvider,
    (scope) => resolveRateLimiterForScope(scope, currentEnv()),
  );
  const prisma = new Proxy({} as PrismaClient, {
    get(_target, prop) {
      const target = getRequestPrisma();
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const app = createApp({ config, redisClient: cache, prisma });
  return { config, lockProvider, cache, prisma, app };
}

type IsolateRuntime = ReturnType<typeof buildIsolateRuntime>;

let cachedRuntime: IsolateRuntime | null = null;

function getIsolateRuntime(env: WorkerEnv): IsolateRuntime {
  if (!cachedRuntime) {
    cachedRuntime = buildIsolateRuntime(env);
  }
  return cachedRuntime;
}

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
const UPLOAD_MAX_BODY_BYTES = 12 * 1024 * 1024;

function maxBodyBytesForPath(pathAndQuery: string): number {
  const pathname = pathAndQuery.split('?')[0] ?? '';
  if (
    pathname === '/wallet/recharge-requests' ||
    pathname.startsWith('/wallet/recharge-requests/') ||
    pathname.includes('/essay-image') ||
    /^\/assessments\/.+\/essay/i.test(pathname) ||
    /^\/admin\/learning\/lessons\/[^/]+\/resources$/i.test(pathname)
  ) {
    return UPLOAD_MAX_BODY_BYTES;
  }
  return DEFAULT_MAX_BODY_BYTES;
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return Buffer.alloc(0);
  }
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!request.body) {
    const ab = await request.arrayBuffer();
    return ab.byteLength > maxBytes ? null : Buffer.from(ab);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
}

/**
 * Bridge a Fetch API Request into the single modular Express application
 * and collect its HTTP status, headers, and body into a Fetch API Response.
 */
async function dispatchExpress(
  app: ReturnType<typeof createApp>,
  request: Request,
  pathAndQuery: string,
  clientIp: string,
): Promise<Response> {
  const maxBytes = maxBodyBytesForPath(pathAndQuery);
  const bodyBuf = await readBoundedBody(request, maxBytes);
  if (bodyBuf === null) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds allowed size.' },
      }),
      { status: 413, headers: { 'content-type': 'application/json' } },
    );
  }

  return new Promise<Response>((resolve, reject) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: clientIp, configurable: true });
    const req = new IncomingMessage(socket);
    if (req.socket && !req.socket.remoteAddress) {
      try {
        Object.defineProperty(req.socket, 'remoteAddress', { value: clientIp, configurable: true });
      } catch {
        // Ignore if read-only in runtime shim
      }
    }
    Object.defineProperty(req, 'ip', { value: clientIp, configurable: true, writable: true });
    req.method = request.method;
    req.url = pathAndQuery;
    req.headers = {};
    request.headers.forEach((value, key) => {
      req.headers[key.toLowerCase()] = value;
    });
    if (bodyBuf.length > 0 && !req.headers['content-length']) {
      req.headers['content-length'] = String(bodyBuf.length);
    }

    // Feed body buffer directly into IncomingMessage without allocating a throwaway Readable.
    if (bodyBuf.length > 0) {
      req.push(bodyBuf);
    }
    req.push(null);

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return origWrite(chunk as string, ...(rest as []));
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const headers = new Headers();
      for (const [key, val] of Object.entries(res.getHeaders())) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          for (const v of val) headers.append(key, String(v));
        } else {
          headers.set(key, String(val));
        }
      }
      const status = res.statusCode || 200;
      const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);
      resolve(new Response(body, { status, headers }));
      return origEnd(chunk as string, ...(rest as []));
    }) as typeof res.end;

    try {
      (app as unknown as (req: IncomingMessage, res: ServerResponse) => void)(req, res);
    } catch (err) {
      reject(err);
    }
  });
}

const SSR_PATHS = new Set([
  '/',
  '/ar',
  '/en',
  '/courses',
  '/packages',
  '/support',
  '/about',
  '/about-us',
  '/delivery',
  '/shipping',
  '/contact',
  '/contact-us',
  '/terms',
  '/privacy',
  '/refunds',
  '/checkout',
  '/checkout/result',
  '/sitemap.xml',
  '/robots.txt',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/account',
  '/account/profile',
  '/dashboard',
  '/wallet',
  '/wallet/recharge',
  '/purchases',
  '/notifications',
  '/practice',
  '/admin',
  '/signin',
  '/signup',
  '/profile',
]);

function isSsrPath(pathname: string): boolean {
  if (pathname.startsWith('//') || pathname.startsWith('/\\')) return false;
  const lower = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (SSR_PATHS.has(lower)) return true;
  return (
    lower.startsWith('/ar/') ||
    lower.startsWith('/en/') ||
    lower.startsWith('/courses/') ||
    lower.startsWith('/package/') ||
    lower.startsWith('/packages/') ||
    lower.startsWith('/learn/') ||
    lower.startsWith('/purchase/') ||
    lower.startsWith('/assessment/') ||
    lower.startsWith('/admin/')
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContextLike): Promise<Response> {
    const url = new URL(request.url);
    // Canonicalize www -> apex so Google indexes a single host and avoids duplicate content.
    if (url.hostname === 'www.fayqedu.com') {
      const targetPath = url.pathname === '/' ? '/ar' : url.pathname;
      return Response.redirect(`https://fayqedu.com${targetPath}${url.search}`, 301);
    }

    const cookieHeader = request.headers.get('cookie') ?? '';
    const hasAuthCookie =
      cookieHeader.includes('edu_access=') || cookieHeader.includes('edu_refresh=');
    const isMutating =
      request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS';
    const usePrimaryD1 =
      hasAuthCookie ||
      isMutating ||
      url.pathname.startsWith('/api/auth/') ||
      url.pathname === '/api/notifications/ws';
    const bookmark = usePrimaryD1 ? 'first-primary' : readD1BookmarkCookie(cookieHeader);
    return requestStorage.run({ env, ctx, bookmark }, async () => {
      const clientIp = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';

      // 1. Native WebSocket upgrade for per-user realtime notifications
      if (url.pathname === '/api/notifications/ws') {
        const { config, cache, prisma } = getIsolateRuntime(env);
        const wsLimit = await cache.checkRateLimit('notifications-ws', clientIp, {
          windowSec: 60,
          max: 60,
        });
        if (!wsLimit.allowed) {
          return new Response(
            JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }),
            {
              status: 429,
              headers: {
                'content-type': 'application/json',
                'cache-control': 'no-store',
                'retry-after': String(wsLimit.retryAfterSec),
              },
            },
          );
        }
        return handleNotificationsWebSocket(request, {
          prisma,
          cache,
          jwtSecret: config.jwtSecret,
          ...(config.jwtSecretPrevious ? { jwtSecretPrevious: config.jwtSecretPrevious } : {}),
          authIssuer: config.authIssuer,
          authAudience: config.authAudience,
          allowedOrigins: config.allowedOrigins,
          userRealtimeDo: env.USER_REALTIME_DO,
        });
      }

      // 2. Platform API routes (/api/* -> /*)
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/seo' || url.pathname.startsWith('/api/seo/')) {
          const seo404Headers: Record<string, string> = {
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex',
            'X-Content-Type-Options': 'nosniff',
          };
          if (url.protocol === 'https:') {
            seo404Headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
          }
          return new Response('Not found', {
            status: 404,
            headers: seo404Headers,
          });
        }
        const coverVersion = url.searchParams.get('v')?.trim() ?? '';
        const isCoverImage =
          request.method === 'GET' &&
          /^\/api\/catalog\/courses\/[^/]+\/cover$/.test(url.pathname) &&
          coverVersion.length >= 8;
        const isPublicCatalogGet =
          request.method === 'GET' &&
          (url.pathname === '/api/catalog/courses' ||
            url.pathname === '/api/catalog/packages' ||
            /^\/api\/catalog\/packages\/[^/]+$/.test(url.pathname) ||
            url.pathname === '/api/catalog/subjects' ||
            url.pathname === '/api/catalog/teachers' ||
            url.pathname === '/api/support/contact' ||
            /^\/api\/catalog\/courses\/[^/]+\/outline$/.test(url.pathname) ||
            /^\/api\/catalog\/plans\/[^/]+$/.test(url.pathname));
        const cacheablePublicApi = isCoverImage || isPublicCatalogGet;
        type EdgeCacheLike = {
          match(req: Request): Promise<Response | undefined>;
          put(req: Request, res: Response): Promise<void>;
        };
        const edgeCaches = (globalThis as unknown as { caches?: { default?: EdgeCacheLike } }).caches;
        const edgeCache = cacheablePublicApi ? edgeCaches?.default : undefined;
        const cacheKey = cacheablePublicApi ? new Request(url.toString(), { method: 'GET' }) : null;
        if (edgeCache && cacheKey) {
          const cached = await edgeCache.match(cacheKey).catch(() => undefined);
          if (cached) return cached;
        }

        const { app } = getIsolateRuntime(env);
        const stripped = url.pathname.slice(4) || '/';
        const response = await dispatchExpress(app, request, `${stripped}${url.search}`, clientIp);
        const headers = new Headers(response.headers);
        if (cacheablePublicApi && response.status === 200) {
          headers.set(
            'Cache-Control',
            isCoverImage
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=30, stale-while-revalidate=60',
          );
        } else {
          headers.set('Cache-Control', 'no-store');
        }
        headers.set('X-Robots-Tag', 'noindex');
        headers.set('X-Content-Type-Options', 'nosniff');
        if (url.protocol === 'https:') {
          headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        // Persist D1 session bookmark across requests on non-cacheable API responses
        // so read-your-writes holds across Cloudflare D1 read replicas.
        if (!cacheablePublicApi) {
          const nextBookmark = requestStorage.getStore()?.d1Session?.getBookmark?.();
          if (nextBookmark && /^[A-Za-z0-9._-]{1,128}$/.test(nextBookmark)) {
            const secureAttr = url.protocol === 'https:' ? '; Secure' : '';
            headers.append(
              'Set-Cookie',
              `${D1_BOOKMARK_COOKIE}=${nextBookmark}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=60${secureAttr}`,
            );
          }
        }
        const finalRes = new Response(response.body, { status: response.status, headers });
        if (edgeCache && cacheKey && response.status === 200) {
          ctx.waitUntil(edgeCache.put(cacheKey, finalRes.clone()).catch(() => undefined));
        }
        return finalRes;
      }

      // 3. Public bilingual SSR & SEO routes (with 60s versioned edge cache for anonymous 200 HTML GETs)
      if (isSsrPath(url.pathname)) {
        type EdgeCacheLike = {
          match(req: Request): Promise<Response | undefined>;
          put(req: Request, res: Response): Promise<void>;
        };
        const edgeCaches = (globalThis as unknown as { caches?: { default?: EdgeCacheLike } }).caches;
        const edgeCache = edgeCaches?.default;
        const isMetaEndpoint = url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt';
        const canEdgeCache =
          Boolean(edgeCache) &&
          request.method === 'GET' &&
          !url.search &&
          !isMetaEndpoint &&
          url.pathname !== '/' &&
          !(request.headers.get('cookie') ?? '').includes('edu_access=');
        const cacheUrl = canEdgeCache ? new URL(url.toString()) : null;
        if (cacheUrl) cacheUrl.searchParams.set('__v', SSR_ASSET_VERSION);
        const cacheKey = cacheUrl ? new Request(cacheUrl.toString(), { method: 'GET' }) : null;
        if (edgeCache && cacheKey) {
          const cached = await edgeCache.match(cacheKey).catch(() => undefined);
          if (cached) {
            const cachedHeaders = new Headers(cached.headers);
            cachedHeaders.set('Cache-Control', 'no-cache, must-revalidate');
            return new Response(cached.body, { status: cached.status, headers: cachedHeaders });
          }
        }
        const { app } = getIsolateRuntime(env);
        const seoPath = url.pathname === '/' ? '/seo/' : `/seo${url.pathname}`;
        const response = await dispatchExpress(app, request, `${seoPath}${url.search}`, clientIp);
        const headers = new Headers(response.headers);
        headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        const isRedirect = response.status >= 300 && response.status < 400;
        if (!isRedirect && !(isMetaEndpoint && response.status === 200)) {
          headers.set('Cache-Control', 'no-cache, must-revalidate');
        }
        if (url.protocol === 'https:') {
          headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        const finalRes = new Response(response.body, { status: response.status, headers });
        if (edgeCache && cacheKey && response.status === 200) {
          const edgeHeaders = new Headers(headers);
          edgeHeaders.set('Cache-Control', 'public, max-age=60');
          ctx.waitUntil(
            edgeCache
              .put(cacheKey, new Response(finalRes.clone().body, { status: finalRes.status, headers: edgeHeaders }))
              .catch(() => undefined),
          );
        }
        return finalRes;
      }

      // 4. Static hashed assets served from edge ASSETS binding
      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        const headers = new Headers(assetRes.headers);
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        headers.set('X-Frame-Options', 'DENY');
        headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        if (url.protocol === 'https:') {
          headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        const contentType = (assetRes.headers.get('content-type') ?? '').toLowerCase();
        if (url.pathname.startsWith('/assets/') && assetRes.ok) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (contentType.includes('text/html')) {
          headers.set('Content-Security-Policy', HTML_CSP);
          headers.set('Cache-Control', 'no-cache, must-revalidate');
        } else if (assetRes.ok) {
          headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        }
        return new Response(assetRes.body, { status: assetRes.status, headers });
      }

      return new Response('Not found', { status: 404 });
    });
  },

  async scheduled(
    controller: ScheduledControllerLike,
    env: WorkerEnv,
    ctx: ExecutionContextLike,
  ): Promise<void> {
    return requestStorage.run({ env, ctx }, async () => {
      const { config, cache, prisma } = getIsolateRuntime(env);
      const storage = createStorageClient(config);
      const publisher = createDurableObjectPublisher(env.USER_REALTIME_DO);

      const run = async () => {
        if (controller.cron === '0 2 * * *') {
          const logger = getLogger();
          const runDailyJob = async (job: string, fn: () => Promise<unknown>): Promise<void> => {
            try {
              await fn();
            } catch (err) {
              const raw = err instanceof Error ? err.message : String(err);
              const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
              const summary = lines.length > 1 ? (lines[lines.length - 1] ?? raw) : raw;
              const errMessage = summary.slice(0, 300);
              logger.error({ job, errMessage }, 'daily cron job failed');
            }
          };
          await withEntityLocks(['cron:daily-cleanup'], async (signal) => {
            await runDailyJob('cleanupExpiredProofs', () =>
              cleanupExpiredProofs(prisma, 100, 'system', storage),
            );
            if (signal.aborted) return;
            await runDailyJob('reconcileOrphanWalletEntries', () =>
              reconcileOrphanWalletEntries(prisma),
            );
            if (signal.aborted) return;
            await runDailyJob('cleanupNotifications', () =>
              cleanupNotifications(prisma),
            );
            if (signal.aborted) return;
            await runDailyJob('cleanupExpiredPasswordResetTokens', () =>
              cleanupExpiredPasswordResetTokens(prisma),
            );
            if (signal.aborted) return;
            await runDailyJob('cleanupExpiredAuthSessions', () =>
              cleanupExpiredAuthSessions(prisma),
            );
            if (signal.aborted) return;
            await runDailyJob('cleanupOperationalRetention', () =>
              cleanupOperationalRetention(prisma),
            );
          });
          return;
        }

        // Cost-guard optimization: run 1 single D1 query to check whether any maintenance work exists
        // before acquiring any MutexDurableObject lock or running reconcilers (0 DO calls when idle).
        const nowDate = new Date();
        const expiringHorizon = new Date(nowDate.getTime() + 72 * 60 * 60 * 1000);
        const staleCutoff = new Date(nowDate.getTime() - 3_600_000);
        const incompletePkgCutoff = new Date(nowDate.getTime() - 15 * 60 * 1000);
        const [flags] = await prisma.$queryRaw<
          Array<{
            hasDeletion: number | bigint;
            hasRetiredMedia: number | bigint;
            hasPlayback: number | bigint;
            hasMaterial: number | bigint;
            hasEvent: number | bigint;
            hasSignal: number | bigint;
            hasExpiredSub: number | bigint;
            hasExpiringSoonSub: number | bigint;
            hasUnboundOrStalePkgSlot: number | bigint;
            hasPendingPkgFulfillment: number | bigint;
            hasIncompletePkgPurchase: number | bigint;
          }>
        >(Prisma.sql`
          SELECT
            EXISTS(SELECT 1 FROM "CatalogDeletionOperation" WHERE "status" IN ('PENDING', 'RUNNING') LIMIT 1) AS hasDeletion,
            EXISTS(SELECT 1 FROM "MediaMapping" WHERE "retiredAt" IS NOT NULL AND ("retirementNextAttempt" IS NULL OR "retirementNextAttempt" <= ${nowDate}) LIMIT 1) AS hasRetiredMedia,
            EXISTS(SELECT 1 FROM "PlaybackReference" WHERE "status" = 'ACTIVE' LIMIT 1) AS hasPlayback,
            EXISTS(SELECT 1 FROM "MaterialObject" WHERE ("state" = 'PENDING' AND "updatedAt" <= ${staleCutoff}) OR "state" IN ('DELETE', 'DELETE_REQUIRED') LIMIT 1) AS hasMaterial,
            EXISTS(SELECT 1 FROM "NotificationEvent" WHERE "deliveryStatus" IN ('PENDING', 'PROCESSING') AND "nextAttemptAt" <= ${nowDate} LIMIT 1) AS hasEvent,
            EXISTS(SELECT 1 FROM "NotificationInboxState" WHERE "revision" > "deliveredRevision" AND "signalNextAttemptAt" <= ${nowDate} LIMIT 1) AS hasSignal,
            EXISTS(
              SELECT 1 FROM "Subscription" s
              JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT'
              LEFT JOIN "NotificationExpiryMarker" m ON m."studentId" = s."studentId" AND m."courseId" = s."courseId"
              CROSS JOIN "NotificationRollout" r
              WHERE r.id = 1 AND s."revokedAt" IS NULL AND s."startsAt" <= ${nowDate} AND s."expiresAt" IS NOT NULL AND s."expiresAt" <= ${nowDate} AND s."expiresAt" > r."installedAt"
                AND (m."recordedExpiry" IS NULL OR s."expiresAt" > m."recordedExpiry")
                AND NOT EXISTS (
                  SELECT 1 FROM "Subscription" s2
                  WHERE s2."studentId" = s."studentId"
                    AND s2."courseId" = s."courseId"
                    AND s2."revokedAt" IS NULL
                    AND s2."startsAt" <= ${nowDate}
                    AND (s2."expiresAt" IS NULL OR s2."expiresAt" > ${nowDate})
                )
              LIMIT 1
            ) AS hasExpiredSub,
            EXISTS(
              SELECT 1 FROM "Subscription" s
              JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT' AND u."disabledAt" IS NULL
              WHERE s."revokedAt" IS NULL AND s."startsAt" <= ${nowDate} AND s."expiresAt" IS NOT NULL
                AND s."expiresAt" > ${nowDate} AND s."expiresAt" <= ${expiringHorizon}
              LIMIT 1
            ) AS hasExpiringSoonSub,
            ${packageReconcileProbeSql(nowDate, incompletePkgCutoff)}
        `);

        if (Number(flags?.hasDeletion ?? 0) > 0) {
          await withEntityLocks(['cron:deletion'], async () => {
            await reconcilePendingOperations(prisma, config, createDrmClient, cache);
          });
        }

        if (storage && Number(flags?.hasRetiredMedia ?? 0) > 0) {
          await withEntityLocks(['cron:retired-media'], async () => {
            await reconcileRetiredMedia(prisma, storage, cache, nowDate);
          });
        }

        const hasPlayback = Number(flags?.hasPlayback ?? 0) > 0;
        const hasMaterial = Boolean(storage) && Number(flags?.hasMaterial ?? 0) > 0;
        if (hasPlayback || hasMaterial) {
          await withEntityLocks(['cron:learning-expiry'], async (signal) => {
            if (hasPlayback) {
              await reconcileExpiredSessions(prisma, cache, createDrmClient(config), Date.now());
            }
            if (hasMaterial && storage && !signal.aborted) {
              await reconcileMaterialObjects({ prisma, storage, now: Date.now });
            }
          });
        }

        const hasEvent = Number(flags?.hasEvent ?? 0) > 0;
        const hasSignal = Number(flags?.hasSignal ?? 0) > 0;
        const hasExpiredSub = Number(flags?.hasExpiredSub ?? 0) > 0;
        const hasExpiringSoonSub = Number(flags?.hasExpiringSoonSub ?? 0) > 0;
        if (hasEvent || hasSignal || hasExpiredSub || hasExpiringSoonSub) {
          await runNotificationDeliveryPass(prisma, publisher, Date.now, {
            hasEvent,
            hasSignal,
            hasExpiredSub,
            hasExpiringSoonSub,
          });
        }

        const hasPackageWork =
          Number(flags?.hasUnboundOrStalePkgSlot ?? 0) > 0 ||
          Number(flags?.hasPendingPkgFulfillment ?? 0) > 0 ||
          Number(flags?.hasIncompletePkgPurchase ?? 0) > 0;
        if (hasPackageWork) {
          await reconcilePackages(prisma, 20_000, nowDate);
        }
      };

      ctx.waitUntil(requestStorage.run({ env, ctx }, run));
    });
  },
};
