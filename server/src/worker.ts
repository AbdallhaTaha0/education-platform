// @ts-expect-error Cloudflare Workers runtime built-in module
import { DurableObject } from 'cloudflare:workers';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Readable } from 'node:stream';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { createApp } from './app.js';
import { loadConfig, type ServerConfig } from './config.js';
import { CloudflareCache, type KVNamespaceLike } from './infra/cache.js';
import {
  DurableObjectLockProvider,
  MutexDurableObject as BaseMutexDurableObject,
  setLockProvider,
  withEntityLocks,
  type DurableObjectNamespaceLike,
} from './infra/locks-do.js';
import { createStorageClient } from './infra/storage.js';
import { createDrmClient } from './modules/catalog/drmClient.js';
import { reconcilePendingOperations } from './modules/catalog/deletion/reconciler.js';
import { reconcileExpiredSessions } from './modules/learning/expiry/reconciler.js';
import { reconcileMaterialObjects } from './modules/learning/materials/service.js';
import { cleanupNotifications, runNotificationDeliveryPass } from './modules/notifications/delivery.js';
import {
  createDurableObjectPublisher,
  handleNotificationsWebSocket,
  UserRealtimeDurableObject as BaseUserRealtimeDurableObject,
} from './modules/notifications/realtime-do.js';
import { setEdgeSsrBundle, type SiteData } from './modules/seo/router.js';
import { cleanupExpiredProofs } from './modules/wallet/cleanup/service.js';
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
  alarm(): Promise<void> {
    return this.impl.alarm();
  }
}

setEdgeSsrBundle({
  html: EDGE_INDEX_HTML as string,
  renderPublicPage: renderPublicPage as (data: SiteData) => { head: string; body: string },
});

export interface WorkerEnv {
  DB: unknown;
  SESSION_KV: KVNamespaceLike;
  MUTEX_DO: DurableObjectNamespaceLike;
  USER_REALTIME_DO: DurableObjectNamespaceLike;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  MEDIA_BUCKET?: unknown;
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

function buildConfig(env: WorkerEnv, requestOrigin?: string): ServerConfig {
  const stringEnv: NodeJS.ProcessEnv = {
    DATABASE_URL: 'file:d1.sqlite',
    REDIS_URL: 'cloudflare://kv',
    AUTH_ISSUER: 'fayq-education-platform',
    AUTH_AUDIENCE: 'fayq-education-platform',
  };
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string') stringEnv[k] = v;
  }
  if (requestOrigin && /^https?:\/\//.test(requestOrigin)) {
    const existing = stringEnv.ALLOWED_ORIGINS
      ? stringEnv.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    if (!existing.includes(requestOrigin)) {
      existing.push(requestOrigin);
    }
    stringEnv.ALLOWED_ORIGINS = existing.join(',');
  } else if (!stringEnv.ALLOWED_ORIGINS) {
    stringEnv.ALLOWED_ORIGINS = 'https://fayq-education-platform.workers.dev';
  }
  return loadConfig(stringEnv);
}

export interface RequestBindings {
  env: WorkerEnv;
}

const envStorage = new AsyncLocalStorage<WorkerEnv>();
const envIds = new WeakMap<WorkerEnv, number>();
let nextEnvId = 1;
let activePrismaEnv: WorkerEnv | undefined;

function getEnvId(env: WorkerEnv): number {
  let id = envIds.get(env);
  if (id === undefined) {
    id = nextEnvId++;
    envIds.set(env, id);
  }
  return id;
}

/**
 * Forward property access and method calls to the current request's live
 * Cloudflare binding stored in `envStorage`, ensuring cached isolate objects
 * never retain or share I/O handles across requests.
 */
function scopedBindingProxy<T extends object>(
  getter: (env: WorkerEnv) => T,
  resolveEnv: () => WorkerEnv | undefined = () => envStorage.getStore(),
): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      const env = resolveEnv();
      if (!env) {
        throw new Error('Worker request bindings accessed outside of active request context.');
      }
      const target = getter(env);
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

interface PrismaDataLoaderOptions {
  batchBy: (req: object) => string | undefined;
  singleLoader: (req: object) => Promise<unknown>;
  batchLoader: (requests: object[]) => Promise<unknown[]>;
}

interface PrismaRequestHandlerInternal {
  request: (req: object) => Promise<unknown>;
  dataloader?: { options?: PrismaDataLoaderOptions };
}

/**
 * Prisma's Rust/WASM QueryEngine drops or shares Node/Workers AsyncLocalStorage
 * across native/WASM microtask boundaries when invoked concurrently. Scope each
 * engine execution through a per-isolate FIFO gate that carries the caller's
 * captured WorkerEnv and isolates DataLoader batches per request env.
 */
function bindPrismaRequestScope(prisma: PrismaClient): void {
  const handler = (prisma as unknown as { _requestHandler?: PrismaRequestHandlerInternal })._requestHandler;
  const options = handler?.dataloader?.options;
  if (!handler || !options) return;

  const requestEnvMap = new WeakMap<object, WorkerEnv>();
  let engineGate = Promise.resolve();

  const runWithPrismaEnv = async <T>(env: WorkerEnv | undefined, fn: () => Promise<T>): Promise<T> => {
    const prevGate = engineGate;
    let release!: () => void;
    engineGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prevGate;
    const prevEnv = activePrismaEnv;
    activePrismaEnv = env;
    try {
      return env ? await envStorage.run(env, fn) : await fn();
    } finally {
      activePrismaEnv = prevEnv;
      release();
    }
  };

  const origRequest = handler.request.bind(handler);
  handler.request = (req: object) => {
    const env = envStorage.getStore();
    if (env && req && typeof req === 'object') {
      requestEnvMap.set(req, env);
    }
    return origRequest(req);
  };

  const origBatchBy = options.batchBy.bind(options);
  options.batchBy = (req: object) => {
    const key = origBatchBy(req);
    if (!key) return key;
    const env = requestEnvMap.get(req);
    return env ? `${key}::${getEnvId(env)}` : key;
  };

  const origSingleLoader = options.singleLoader.bind(options);
  options.singleLoader = (req: object) =>
    runWithPrismaEnv(requestEnvMap.get(req), () => origSingleLoader(req));

  const origBatchLoader = options.batchLoader.bind(options);
  options.batchLoader = (requests: object[]) => {
    const first = Array.isArray(requests) ? requests[0] : undefined;
    return runWithPrismaEnv(first ? requestEnvMap.get(first) : undefined, () => origBatchLoader(requests));
  };
}

function buildIsolateRuntime(env: WorkerEnv, requestOrigin?: string) {
  const config = buildConfig(env, requestOrigin);
  const lockProvider = new DurableObjectLockProvider(
    scopedBindingProxy((e) => e.MUTEX_DO as unknown as object) as unknown as DurableObjectNamespaceLike,
  );
  setLockProvider(lockProvider);
  const cache = new CloudflareCache(
    scopedBindingProxy((e) => e.SESSION_KV as unknown as object) as unknown as KVNamespaceLike,
    lockProvider,
  );
  const adapter = new PrismaD1(
    scopedBindingProxy(
      (e) => e.DB as object,
      () => activePrismaEnv ?? envStorage.getStore(),
    ) as unknown as ConstructorParameters<typeof PrismaD1>[0],
  );
  const prisma = new PrismaClient({ adapter });
  bindPrismaRequestScope(prisma);
  const origTransaction = prisma.$transaction.bind(prisma);
  prisma.$transaction = (async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: PrismaClient) => Promise<unknown>)(prisma);
    }
    if (Array.isArray(arg)) {
      const results: unknown[] = [];
      for (const op of arg) {
        results.push(await op);
      }
      return results;
    }
    return origTransaction(arg as never);
  }) as typeof prisma.$transaction;
  const app = createApp({ config, redisClient: cache, prisma });
  return { config, lockProvider, cache, prisma, app };
}

type IsolateRuntime = ReturnType<typeof buildIsolateRuntime>;

let cachedRuntime: IsolateRuntime | null = null;

function getIsolateRuntime(env: WorkerEnv, requestOrigin?: string): IsolateRuntime {
  if (!cachedRuntime) {
    cachedRuntime = buildIsolateRuntime(env, requestOrigin);
  } else if (
    requestOrigin &&
    /^https?:\/\//.test(requestOrigin) &&
    !requestOrigin.includes('*') &&
    !cachedRuntime.config.allowedOrigins.includes(requestOrigin)
  ) {
    cachedRuntime.config.allowedOrigins.push(requestOrigin);
  }
  return cachedRuntime;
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
  const bodyBuf =
    request.method === 'GET' || request.method === 'HEAD'
      ? Buffer.alloc(0)
      : Buffer.from(await request.arrayBuffer());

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

    // Feed body stream into IncomingMessage
    const stream = Readable.from(bodyBuf.length > 0 ? [bodyBuf] : []);
    req.push = stream.push.bind(req);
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
  '/support',
  '/terms',
  '/privacy',
  '/refunds',
  '/sitemap.xml',
  '/robots.txt',
]);

function isSsrPath(pathname: string): boolean {
  if (SSR_PATHS.has(pathname)) return true;
  return (
    pathname.startsWith('/ar/') ||
    pathname.startsWith('/en/') ||
    pathname.startsWith('/courses/') ||
    pathname.startsWith('/packages/')
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContextLike): Promise<Response> {
    return envStorage.run(env, async () => {
      const url = new URL(request.url);
      const clientIp = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';

      // 1. Native WebSocket upgrade for per-user realtime notifications
      if (url.pathname === '/api/notifications/ws') {
        const { config, cache, prisma } = getIsolateRuntime(env, url.origin);
        return handleNotificationsWebSocket(request, {
          prisma,
          cache,
          jwtSecret: config.jwtSecret,
          authIssuer: config.authIssuer,
          authAudience: config.authAudience,
          allowedOrigins: config.allowedOrigins,
          userRealtimeDo: env.USER_REALTIME_DO,
        });
      }

      // 2. Platform API routes (/api/* -> /*)
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const { app } = getIsolateRuntime(env, url.origin);
        const stripped = url.pathname.slice(4) || '/';
        const response = await dispatchExpress(app, request, `${stripped}${url.search}`, clientIp);
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Robots-Tag', 'noindex');
        return new Response(response.body, { status: response.status, headers });
      }

      // 3. Public bilingual SSR & SEO routes
      if (isSsrPath(url.pathname)) {
        const { app } = getIsolateRuntime(env, url.origin);
        const seoPath = url.pathname === '/' ? '/seo/' : `/seo${url.pathname}`;
        const response = await dispatchExpress(app, request, `${seoPath}${url.search}`, clientIp);
        const headers = new Headers(response.headers);
        headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        return new Response(response.body, { status: response.status, headers });
      }

      // 4. Static hashed assets served from edge ASSETS binding
      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        const headers = new Headers(assetRes.headers);
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        headers.set('X-Frame-Options', 'SAMEORIGIN');
        headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        if (url.pathname.startsWith('/assets/') && assetRes.ok) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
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
    return envStorage.run(env, async () => {
      const { config, cache, prisma } = getIsolateRuntime(env);
      const storage = createStorageClient(config);
      const publisher = createDurableObjectPublisher(env.USER_REALTIME_DO);

      const run = async () => {
        if (controller.cron === '0 2 * * *') {
          await withEntityLocks(['cron:daily-cleanup'], async () => {
            await cleanupExpiredProofs(prisma, 100, 'system', storage);
            await cleanupNotifications(prisma);
          });
          return;
        }

        // Cost-guard optimization ($5 Workers Paid Plan): check D1 first (25B included row reads)
        // and only acquire a MutexDurableObject lock when pending work actually exists (0 DO calls when idle).
        const pendingDeletion = await prisma.catalogDeletionOperation.findFirst({
          where: { status: { in: ['PENDING', 'RUNNING'] } },
          select: { id: true },
        });
        if (pendingDeletion) {
          await withEntityLocks(['cron:deletion'], async () => {
            await reconcilePendingOperations(prisma, config, createDrmClient, cache);
          });
        }

        const nowDate = new Date();
        const [duePlayback, dueMaterial] = await Promise.all([
          prisma.playbackReference.findFirst({
            where: { status: 'ACTIVE' },
            select: { id: true },
          }),
          storage
            ? prisma.materialObject.findFirst({
                where: { state: 'PENDING', updatedAt: { lte: new Date(nowDate.getTime() - 60_000) } },
                select: { storageKey: true },
              })
            : Promise.resolve(null),
        ]);
        if (duePlayback || dueMaterial) {
          await withEntityLocks(['cron:learning-expiry'], async () => {
            await reconcileExpiredSessions(prisma, cache, createDrmClient(config), Date.now());
            if (storage) {
              await reconcileMaterialObjects({ prisma, storage, now: Date.now });
            }
          });
        }

        const [dueEvent, dueSignal] = await Promise.all([
          prisma.notificationEvent.findFirst({
            where: {
              deliveryStatus: { in: ['PENDING', 'PROCESSING'] },
              nextAttemptAt: { lte: nowDate },
            },
            select: { id: true },
          }),
          prisma.notification.findFirst({
            where: { signalPending: true, nextSignalAt: { lte: nowDate } },
            select: { id: true },
          }),
        ]);
        if (dueEvent || dueSignal) {
          await runNotificationDeliveryPass(prisma, publisher);
        }
      };

      ctx.waitUntil(envStorage.run(env, run));
    });
  },
};
