import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { createApp } from '../app.js';
import { loadConfig, type ServerConfig } from '../config.js';
import { getLogger } from '../logger.js';
import { CloudflareCache, type KVNamespaceLike, type RateLimiterLike } from '../infra/cache.js';
import { resolveRateLimiterForScope } from '../infra/rate-limit-scopes.js';
import {
  DurableObjectLockProvider,
  setLockProvider,
  type DurableObjectNamespaceLike,
} from '../infra/locks-do.js';
import { setWorkerR2BucketResolver, type R2BucketLike } from '../infra/storage.js';
import { setPackageBackgroundRunner, setPackageEdgeCachePurger } from '../modules/catalog/packages-public.js';
import { createDurableObjectPublisher } from '../modules/notifications/realtime-do.js';
import { setLiveSignalResolver, setSessionRevocationResolver } from '../modules/notifications/live-signal.js';
import {
  setEmailBackgroundRunner,
  setWorkerEmailBinding,
  type WorkerEmailBinding,
} from '../infra/email.js';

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

export interface RequestBindings {
  env: WorkerEnv;
}

export const D1_BOOKMARK_COOKIE = 'edu_d1_bm';

export function readD1BookmarkCookie(cookieHeader: string | null): string | undefined {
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

export interface D1SessionLike {
  getBookmark?: () => string | null;
}

export interface RequestContextStore {
  env: WorkerEnv;
  ctx?: ExecutionContextLike;
  bookmark?: string;
  d1Session?: D1SessionLike;
  prisma?: PrismaClient;
}

export const requestStorage = new AsyncLocalStorage<RequestContextStore>();

export function runInBackground(promise: Promise<unknown>): void {
  requestStorage.getStore()?.ctx?.waitUntil(promise);
}

export function registerWorkerHooks(ssrAssetVersion: string): void {
  setPackageBackgroundRunner((promise) => runInBackground(promise));
  setPackageEdgeCachePurger(async (packageIds) => {
    type EdgeCacheDeleteLike = { delete(req: Request): Promise<boolean> };
    const edgeCache = (globalThis as unknown as { caches?: { default?: EdgeCacheDeleteLike } }).caches?.default;
    if (!edgeCache) return;
    const origin = requestStorage.getStore()?.env.SEO_PUBLIC_ORIGIN;
    const base = typeof origin === 'string' && origin.startsWith('https://') ? origin.replace(/\/+$/, '') : 'https://fayqedu.com';
    const urls = new Set<string>([
      `${base}/api/catalog/packages`,
      `${base}/ar/courses?__v=${ssrAssetVersion}`,
      `${base}/en/courses?__v=${ssrAssetVersion}`,
    ]);
    for (const id of packageIds) {
      urls.add(`${base}/api/catalog/packages/${id}`);
      urls.add(`${base}/ar/package/${id}?__v=${ssrAssetVersion}`);
      urls.add(`${base}/en/package/${id}?__v=${ssrAssetVersion}`);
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

export function getIsolateRuntime(env: WorkerEnv): IsolateRuntime {
  if (!cachedRuntime) {
    cachedRuntime = buildIsolateRuntime(env);
  }
  return cachedRuntime;
}
