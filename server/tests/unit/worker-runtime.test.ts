import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import type { WorkerEnv } from '../../src/worker.js';

const spies = vi.hoisted(() => ({
  createAppCalls: 0,
  handleNotificationsWebSocket: vi.fn(
    async (_request: Request, _deps: { userRealtimeDo: unknown }) =>
      new Response('ws-ok', { status: 200 }),
  ),
}));

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {},
}));

vi.mock('../../../client/dist-ssr/entry-server.mjs', () => ({
  renderPublicPage: () => ({ head: '', body: '' }),
}));

vi.mock('../../../client/dist/index.html', () => ({
  default: '<!doctype html><html><head></head><body><div id="root"></div></body></html>',
}));

vi.mock('../../src/app.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../src/app.js')>();
  return {
    ...mod,
    createApp: (...args: Parameters<typeof mod.createApp>) => {
      spies.createAppCalls += 1;
      return mod.createApp(...args);
    },
  };
});

vi.mock('../../src/modules/notifications/realtime-do.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../src/modules/notifications/realtime-do.js')>();
  return {
    ...mod,
    handleNotificationsWebSocket: spies.handleNotificationsWebSocket,
  };
});

function createMockDb(options: {
  email: string;
  delayMs?: number;
  hasPendingDeletion?: boolean;
}) {
  const prepareCalls: string[] = [];
  const db = {
    prepare(sql: string) {
      prepareCalls.push(sql);
      return {
        bind(..._args: unknown[]) {
          return {
            async raw(_opts?: { columnNames?: boolean }) {
              if (options.delayMs) {
                await new Promise((resolve) => setTimeout(resolve, options.delayMs));
              }
              if (sql.includes('SupportContact')) {
                return [
                  ['id', 'email', 'phone', 'addressAr', 'addressEn', 'version'],
                  [1, options.email, '+201000000001', null, null, 1],
                ];
              }
              if (sql.includes('hasDeletion')) {
                return [
                  ['hasDeletion', 'hasPlayback', 'hasMaterial', 'hasEvent', 'hasSignal'],
                  [options.hasPendingDeletion ? 1 : 0, 0, 0, 0, 0],
                ];
              }
              if (sql.includes('CatalogDeletionOperation') && options.hasPendingDeletion && !sql.includes('ORDER BY')) {
                return [['id'], ['del-op-1']];
              }
              return [[]];
            },
            async run() {
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
  return { db, prepareCalls };
}

function createMockDoNamespace() {
  const idFromNameCalls: string[] = [];
  const fetchCalls: string[] = [];
  const ns = {
    idFromName(name: string) {
      idFromNameCalls.push(name);
      return { name };
    },
    get(_id: unknown) {
      return {
        async fetch(input: string | URL | Request) {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          fetchCalls.push(url);
          if (url.endsWith('/ratelimit')) {
            return new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (url.endsWith('/acquire')) {
            return new Response(JSON.stringify({ token: 'do-token-1' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ released: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      };
    },
  };
  return { ns, idFromNameCalls, fetchCalls };
}

function createMockKv() {
  const map = new Map<string, string>();
  const ops: string[] = [];
  const kv = {
    async get(key: string) {
      ops.push(`get:${key}`);
      return map.get(key) ?? null;
    },
    async put(key: string, value: string) {
      ops.push(`put:${key}`);
      map.set(key, value);
    },
    async delete(key: string) {
      ops.push(`del:${key}`);
      map.delete(key);
    },
  };
  return { kv, ops };
}

function makeEnv(overrides: {
  email?: string;
  delayMs?: number;
  hasPendingDeletion?: boolean;
} = {}) {
  const { db, prepareCalls } = createMockDb({
    email: overrides.email ?? 'support@fayq.example',
    delayMs: overrides.delayMs,
    hasPendingDeletion: overrides.hasPendingDeletion,
  });
  const mutex = createMockDoNamespace();
  const realtime = createMockDoNamespace();
  const kv = createMockKv();
  const env: WorkerEnv = {
    NODE_ENV: 'test',
    COOKIE_SECURE: 'false',
    AUTH_JWT_SECRET: 'test-secret-at-least-thirty-two-characters-long',
    ARGON2_MEMORY_KB: '1024',
    ARGON2_TIME_COST: '1',
    ARGON2_PARALLELISM: '1',
    LOG_LEVEL: 'silent',
    DB: db,
    SESSION_KV: kv.kv,
    MUTEX_DO: mutex.ns,
    USER_REALTIME_DO: realtime.ns,
  };
  return { env, prepareCalls, mutex, realtime, kv };
}

describe('Cloudflare Worker isolate caching & AsyncLocalStorage bindings', () => {
  beforeEach(() => {
    vi.resetModules();
    spies.createAppCalls = 0;
    spies.handleNotificationsWebSocket.mockClear();
  });

  it('caches Express app and PrismaClient once per isolate across fetch, ws, and scheduled', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const a = makeEnv();
    const b = makeEnv();
    const waitPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
      passThroughOnException: () => undefined,
    };

    const res1 = await worker.fetch(new Request('https://one.example/api/health/live'), a.env, ctx);
    expect(res1.status).toBe(200);

    const res2 = await worker.fetch(new Request('https://one.example/api/features'), b.env, ctx);
    expect(res2.status).toBe(200);

    const wsRes = await worker.fetch(new Request('https://one.example/api/notifications/ws'), b.env, ctx);
    expect(wsRes.status).toBe(200);
    expect(spies.handleNotificationsWebSocket).toHaveBeenCalledTimes(1);
    expect(spies.handleNotificationsWebSocket.mock.calls[0]?.[1]?.userRealtimeDo).toBe(b.env.USER_REALTIME_DO);

    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, b.env, ctx);
    await Promise.all(waitPromises);

    expect(spies.createAppCalls).toBe(1);
    expect(b.prepareCalls.length).toBeGreaterThan(0);
  });

  it('fails closed to https://fayqedu.com when ALLOWED_ORIGINS is unset (DO-19)', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const first = makeEnv();
    const second = makeEnv();
    const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined };

    await worker.fetch(new Request('https://primary.example/api/health/live'), first.env, ctx);

    // Explicit production origin succeeds even when ALLOWED_ORIGINS is omitted
    const allowedRes = await worker.fetch(
      new Request('https://fayqedu.com/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://fayqedu.com' },
      }),
      second.env,
      ctx,
    );
    expect(allowedRes.status).toBe(200);

    // Unlisted requestOrigin is NOT dynamically appended and must fail closed with 403
    const previewRes = await worker.fetch(
      new Request('https://preview.example/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://preview.example' },
      }),
      second.env,
      ctx,
    );
    expect(previewRes.status).toBe(403);

    const forbiddenRes = await worker.fetch(
      new Request('https://preview.example/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://untrusted.example' },
      }),
      second.env,
      ctx,
    );
    expect(forbiddenRes.status).toBe(403);
    expect(spies.createAppCalls).toBe(1);
  });

  it('isolates D1 and MUTEX_DO bindings per concurrent request via AsyncLocalStorage', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const envA = makeEnv({ email: 'alpha@fayq.example', delayMs: 25 });
    const envB = makeEnv({ email: 'beta@fayq.example', delayMs: 5 });
    const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined };

    const [resA, resB] = await Promise.all([
      worker.fetch(new Request('https://app.example/api/support/contact'), envA.env, ctx),
      worker.fetch(new Request('https://app.example/api/support/contact'), envB.env, ctx),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const bodyA = (await resA.json()) as { data: { contact: { email: string } } };
    const bodyB = (await resB.json()) as { data: { contact: { email: string } } };
    expect(bodyA.data.contact.email).toBe('alpha@fayq.example');
    expect(bodyB.data.contact.email).toBe('beta@fayq.example');
    expect(envA.prepareCalls.some((s) => s.includes('SupportContact'))).toBe(true);
    expect(envB.prepareCalls.some((s) => s.includes('SupportContact'))).toBe(true);

    // Concurrent rate-limited endpoints use each request's own MUTEX_DO namespace
    const [loginA, loginB] = await Promise.all([
      worker.fetch(
        new Request('https://app.example/api/auth/login', {
          method: 'POST',
          headers: { Origin: 'https://app.example' },
        }),
        envA.env,
        ctx,
      ),
      worker.fetch(
        new Request('https://app.example/api/auth/login', {
          method: 'POST',
          headers: { Origin: 'https://app.example' },
        }),
        envB.env,
        ctx,
      ),
    ]);
    expect(loginA.status).toBe(403);
    expect(loginB.status).toBe(403);
    expect(envA.mutex.fetchCalls.some((u) => u.endsWith('/ratelimit'))).toBe(true);
    expect(envB.mutex.fetchCalls.some((u) => u.endsWith('/ratelimit'))).toBe(true);

    // Concurrent authenticated endpoints route SESSION_KV tombstones per request via AsyncLocalStorage
    const tokenConfig = {
      secret: 'test-secret-at-least-thirty-two-characters-long',
      issuer: 'fayq-education-platform',
      audience: 'fayq-education-platform',
    };
    const tokA = signAccessToken({ sub: 'u-a', role: 'STUDENT', sid: 'sess-a' }, tokenConfig).token;
    const tokB = signAccessToken({ sub: 'u-b', role: 'STUDENT', sid: 'sess-b' }, tokenConfig).token;
    await envA.kv.kv.put('sessrev:sess-a', '1');
    await envB.kv.kv.put('sessrev:sess-b', '1');
    const [meA, meB] = await Promise.all([
      worker.fetch(
        new Request('https://app.example/api/auth/me', {
          headers: { Cookie: `edu_access=${tokA}` },
        }),
        envA.env,
        ctx,
      ),
      worker.fetch(
        new Request('https://app.example/api/auth/me', {
          headers: { Cookie: `edu_access=${tokB}` },
        }),
        envB.env,
        ctx,
      ),
    ]);
    expect(meA.status).toBe(401);
    expect(meB.status).toBe(401);
    // requireAuth uses isolate-local tombstones + authoritative D1 check (0 per-request KV reads).
    expect(envA.kv.ops).not.toContain('get:sessrev:sess-a');
    expect(envA.kv.ops).not.toContain('get:sessrev:sess-b');
    expect(envB.kv.ops).not.toContain('get:sessrev:sess-b');
    expect(envB.kv.ops).not.toContain('get:sessrev:sess-a');
    expect(envA.kv.ops).toContain('put:sessrev:sess-a');
    expect(envA.kv.ops).not.toContain('put:sessrev:sess-b');
    expect(envB.kv.ops).toContain('put:sessrev:sess-b');
    expect(envB.kv.ops).not.toContain('put:sessrev:sess-a');

    // Same-env concurrent findUnique queries (Prisma DataLoader batchLoader) also succeed
    const [batchA1, batchA2] = await Promise.all([
      worker.fetch(new Request('https://app.example/api/support/contact'), envA.env, ctx),
      worker.fetch(new Request('https://app.example/api/support/contact'), envA.env, ctx),
    ]);
    expect(batchA1.status).toBe(200);
    expect(batchA2.status).toBe(200);
    expect(((await batchA1.json()) as { data: { contact: { email: string } } }).data.contact.email).toBe('alpha@fayq.example');
    expect(((await batchA2.json()) as { data: { contact: { email: string } } }).data.contact.email).toBe('alpha@fayq.example');
  });

  it('keeps AsyncLocalStorage bindings active inside scheduled waitUntil work', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const cronEnv = makeEnv({ hasPendingDeletion: true });
    const waitPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
      passThroughOnException: () => undefined,
    };

    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, cronEnv.env, ctx);
    expect(waitPromises).toHaveLength(1);
    await Promise.all(waitPromises);

    expect(cronEnv.prepareCalls.some((s) => s.includes('CatalogDeletionOperation'))).toBe(true);
    expect(cronEnv.mutex.fetchCalls.some((u) => u.endsWith('/acquire'))).toBe(true);
    expect(cronEnv.mutex.fetchCalls.some((u) => u.endsWith('/release'))).toBe(true);
  });

  it('preserves redirect/meta headers and skips edge-cache put for 308 and robots.txt', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const env = makeEnv();
    const putCalls: string[] = [];
    const origCaches = (globalThis as unknown as { caches?: unknown }).caches;
    (globalThis as unknown as { caches: unknown }).caches = {
      default: {
        match: vi.fn(async () => undefined),
        put: vi.fn(async (req: Request) => {
          putCalls.push(req.url);
        }),
      },
    };
    const waitPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
      passThroughOnException: () => undefined,
    };
    try {
      const rootRes = await worker.fetch(new Request('https://fayqedu.com/'), env.env, ctx);
      expect(rootRes.status).toBe(308);
      expect(rootRes.headers.get('location')).toBe('/ar');
      expect(rootRes.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400');

      const coursesRes = await worker.fetch(new Request('https://fayqedu.com/courses'), env.env, ctx);
      expect(coursesRes.status).toBe(308);
      expect(coursesRes.headers.get('location')).toBe('/ar/courses');
      expect(coursesRes.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400');

      const robotsRes = await worker.fetch(new Request('https://fayqedu.com/robots.txt'), env.env, ctx);
      expect(robotsRes.status).toBe(200);
      expect(robotsRes.headers.get('cache-control')).toBe('public, max-age=300');
      expect(robotsRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");

      await Promise.all(waitPromises);
      expect(putCalls).toHaveLength(0);
    } finally {
      (globalThis as unknown as { caches?: unknown }).caches = origCaches;
    }
  });

  it('routes learning-progress, learning-view-heartbeat, and materials-read to native bindings with zero DO ratelimit fetches', async () => {
    const { CloudflareCache } = await import('../../src/infra/cache.js');
    const { DurableObjectLockProvider } = await import('../../src/infra/locks-do.js');
    const { resolveRateLimiterForScope } = await import('../../src/infra/rate-limit-scopes.js');

    const mutex = createMockDoNamespace();
    const kv = createMockKv();
    const calls: string[] = [];
    const bindings = {
      RL_PLAYBACK: { limit: async ({ key }: { key: string }) => { calls.push(`RL_PLAYBACK:${key}`); return { success: true }; } },
      RL_HEARTBEAT: { limit: async ({ key }: { key: string }) => { calls.push(`RL_HEARTBEAT:${key}`); return { success: true }; } },
      RL_MATERIALS: { limit: async ({ key }: { key: string }) => { calls.push(`RL_MATERIALS:${key}`); return { success: true }; } },
    };
    const cache = new CloudflareCache(
      kv.kv,
      new DurableObjectLockProvider(mutex.ns),
      (scope) => resolveRateLimiterForScope(scope, bindings),
    );

    expect((await cache.checkRateLimit('learning-progress', '1.2.3.4', { windowSec: 60, max: 600 })).allowed).toBe(true);
    expect((await cache.checkRateLimit('learning-view-heartbeat', '1.2.3.4', { windowSec: 60, max: 120 })).allowed).toBe(true);
    expect((await cache.checkRateLimit('materials-read', '1.2.3.4', { windowSec: 60, max: 300 })).allowed).toBe(true);
    expect(calls).toEqual([
      'RL_PLAYBACK:learning-progress:1.2.3.4',
      'RL_HEARTBEAT:learning-view-heartbeat:1.2.3.4',
      'RL_MATERIALS:materials-read:1.2.3.4',
    ]);
    expect(mutex.fetchCalls.filter((u) => u.endsWith('/ratelimit'))).toHaveLength(0);
  });

  it('logs structured errors on daily cron job failure and continues running remaining daily jobs', async () => {
    const { getLogger } = await import('../../src/logger.js');
    const errorSpy = vi.spyOn(getLogger(), 'error').mockImplementation(() => undefined as never);
    const { default: worker } = await import('../../src/worker.js');

    let firstQuery = true;
    const seenTables: string[] = [];
    const env = makeEnv();
    env.env.DB = {
      prepare(sql: string) {
        seenTables.push(sql);
        return {
          bind(..._args: unknown[]) {
            return {
              async raw() {
                if (firstQuery) {
                  firstQuery = false;
                  throw new Error('simulated D1 daily proof cleanup failure');
                }
                return [[]];
              },
              async run() {
                return { meta: { changes: 0 } };
              },
            };
          },
        };
      },
    };

    const waitPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
      passThroughOnException: () => undefined,
    };

    try {
      await worker.scheduled({ cron: '0 2 * * *', scheduledTime: Date.now() }, env.env, ctx);
      await Promise.all(waitPromises);

      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          job: 'cleanupExpiredProofs',
          errMessage: expect.stringContaining('simulated D1 daily proof cleanup failure'),
        }),
        'daily cron job failed',
      );
      // Subsequent daily jobs still executed after cleanupExpiredProofs failed
      expect(seenTables.length).toBeGreaterThan(2);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('forwards unprefixed private app and /packages paths to the SEO router while rejecting protocol-relative paths', async () => {
    const { default: worker } = await import('../../src/worker.js');
    const env = makeEnv();
    const ctx = {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    };

    const walletRes = await worker.fetch(new Request('https://fayqedu.com/wallet'), env.env, ctx);
    expect(walletRes.status).toBe(302);
    expect(walletRes.headers.get('location')).toBe('/ar#/wallet');
    expect(walletRes.headers.get('x-robots-tag')).toContain('noindex');

    const packagesRes = await worker.fetch(new Request('https://fayqedu.com/packages'), env.env, ctx);
    expect(packagesRes.status).toBe(308);
    expect(packagesRes.headers.get('location')).toBe('/ar/courses');

    const protoRelRes = await worker.fetch(new Request('https://fayqedu.com//courses'), env.env, ctx);
    expect(protoRelRes.status).toBe(404);
  });
});
