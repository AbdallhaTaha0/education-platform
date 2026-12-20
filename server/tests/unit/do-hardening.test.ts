import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { InMemoryCache } from '../../src/infra/cache.js';
import {
  DurableObjectLockProvider,
  MutexDurableObject,
  setLockProvider,
  LocalAsyncMutex,
} from '../../src/infra/locks-do.js';
import { ApiError } from '../../src/modules/identity/errors.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import { logout, logoutAll, refresh, type IdentityContext } from '../../src/modules/identity/service.js';
import { adminResetStudentPassword, confirmPasswordReset } from '../../src/modules/identity/password-recovery.js';
import { updateProfile } from '../../src/modules/identity/profile.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import {
  createDurableObjectPublisher,
  handleNotificationsWebSocket,
  UserRealtimeDurableObject,
} from '../../src/modules/notifications/realtime-do.js';
import {
  pushSessionRevoked,
  setSessionRevocationResolver,
} from '../../src/modules/notifications/live-signal.js';
import { runNotificationDeliveryPass } from '../../src/modules/notifications/delivery.js';
import type { WorkerEnv } from '../../src/worker.js';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      public readonly ctx: unknown,
      public readonly env: unknown,
    ) {}
  },
}));

vi.mock('../../../client/dist-ssr/entry-server.mjs', () => ({
  renderPublicPage: () => ({ head: '', body: '' }),
}));

vi.mock('../../../client/dist/index.html', () => ({
  default: '<!doctype html><html><head></head><body><div id="root"></div></body></html>',
}));

const TOKEN_CFG = {
  secret: 'test-secret-at-least-thirty-two-characters-long',
  issuer: 'fayq-education-platform',
  audience: 'fayq-education-platform',
};

const ARGON_CFG = { memoryKb: 1024, timeCost: 1, parallelism: 1 };

interface MockWs {
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

function makeWsCtx(initialSockets: Array<{ tags: string[]; ws: MockWs }> = []) {
  const sockets = [...initialSockets];
  const alarms: number[] = [];
  const deleteAlarm = vi.fn(async () => undefined);
  const setAlarm = vi.fn(async (ts: number | Date) => {
    alarms.push(typeof ts === 'number' ? ts : ts.getTime());
  });
  const ctx = {
    acceptWebSocket: vi.fn((ws: MockWs, tags: string[] = []) => {
      sockets.push({ ws, tags });
    }),
    getWebSockets: vi.fn((tag?: string) =>
      sockets
        .filter((s) => !tag || s.tags.includes(tag))
        .map((s) => s.ws),
    ),
    getTags: vi.fn((ws: MockWs) => sockets.find((s) => s.ws === ws)?.tags ?? []),
    storage: {
      setAlarm,
      deleteAlarm,
    },
  };
  return { ctx, sockets, alarms, setAlarm, deleteAlarm };
}

function makeFakeStorage() {
  const data = new Map<string, unknown>();
  let alarmAt: number | null = null;
  return {
    data,
    getAlarm: () => alarmAt,
    storage: {
      get: vi.fn(async <T = unknown>(key: string) => data.get(key) as T | undefined),
      put: vi.fn(async (key: string, value: unknown) => {
        data.set(key, value);
      }),
      delete: vi.fn(async (key: string) => data.delete(key)),
      setAlarm: vi.fn(async (scheduledTime: number | Date) => {
        alarmAt = typeof scheduledTime === 'number' ? scheduledTime : scheduledTime.getTime();
      }),
      deleteAlarm: vi.fn(async () => {
        alarmAt = null;
      }),
    },
  };
}

describe('Durable Objects & Realtime WebSockets hardening', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setLockProvider(new LocalAsyncMutex());
    setSessionRevocationResolver(() => null);
  });

  it('DO-01: worker session revocation resolver targets bare userId DO and cancels response body', async () => {
    const idFromNameCalls: string[] = [];
    const cancelSpy = vi.fn(async () => undefined);
    const realtimeNs = {
      idFromName: vi.fn((name: string) => {
        idFromNameCalls.push(name);
        return { name };
      }),
      get: vi.fn(() => ({
        fetch: vi.fn(async () => ({
          ok: true,
          status: 200,
          body: { cancel: cancelSpy },
        }) as unknown as Response),
      })),
    };
    const { default: worker } = await import('../../src/worker.js');
    const csrf = issueCsrfToken();
    const csrfHash = csrfDigest(csrf);
    const { token: accessToken } = signAccessToken({ sub: 'user-42', role: 'STUDENT', sid: 'sess-42' }, TOKEN_CFG);

    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return {
              async raw() {
                if (sql.includes('AuthSession')) {
                  return [['id', 'userId'], ['sess-42', 'user-42']];
                }
                return [[]];
              },
              async run() {
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    };
    const env: WorkerEnv = {
      NODE_ENV: 'test',
      COOKIE_SECURE: 'false',
      AUTH_JWT_SECRET: TOKEN_CFG.secret,
      ARGON2_MEMORY_KB: '1024',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '1',
      LOG_LEVEL: 'silent',
      DB: db,
      SESSION_KV: {
        get: async () => null,
        put: async () => undefined,
        delete: async () => undefined,
      },
      MUTEX_DO: {
        idFromName: (n: string) => n,
        get: () => ({
          fetch: async () =>
            new Response(JSON.stringify({ token: 't1', allowed: true, retryAfterSec: 0 }), {
              status: 200,
            }),
        }),
      },
      USER_REALTIME_DO: realtimeNs,
    };
    const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined };

    const res = await worker.fetch(
      new Request('https://fayqedu.com/api/auth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://fayqedu.com',
          Cookie: `edu_access=${accessToken}; edu_csrf=${csrf}`,
          'x-csrf-token': csrf,
        },
      }),
      env,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(idFromNameCalls).toEqual(['user-42']);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(csrfHash).toHaveLength(64);
  });

  it('DO-02: all session revocation paths push WebSocket revocation with userId and sessionId', async () => {
    const revocations: Array<{ userId: string; sessionId: string }> = [];
    setSessionRevocationResolver(() => async (userId, sessionId) => {
      revocations.push({ userId, sessionId });
    });

    const studentId = '11111111-1111-4111-8111-111111111111';
    const adminId = '22222222-2222-4222-8222-222222222222';
    const nowMs = Date.now();
    const passwordHash = await hashPassword('OldPass123!', ARGON_CFG);
    const cache = new InMemoryCache(() => nowMs);
    const tx = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === adminId
            ? { id: adminId, role: 'ADMIN', passwordHash, email: 'admin@b.c', displayName: 'Admin' }
            : { id: studentId, role: 'STUDENT', passwordHash, email: 'a@b.c', displayName: 'A' },
        ),
        update: vi.fn(async () => ({ id: studentId, role: 'STUDENT', email: 'a@b.c', displayName: 'A', mustChangePassword: false })),
      },
      authSession: {
        findUnique: vi.fn(async () => ({
          id: 'sess-current',
          userId: studentId,
          revokedAt: null,
          absoluteExpiresAt: new Date(nowMs + 60_000),
          csrfHash: 'h',
          user: { id: studentId, role: 'STUDENT', disabledAt: null },
        })),
        findMany: vi.fn(async () => [{ id: 'sess-other-1' }, { id: 'sess-other-2' }]),
        update: vi.fn(async () => ({})),
        updateMany: vi.fn(async () => ({ count: 2 })),
      },
      refreshToken: {
        findUnique: vi.fn(async () => ({ id: 'rt-1', sessionId: 'sess-reused', consumed: true })),
        updateMany: vi.fn(async () => ({ count: 1 })),
        update: vi.fn(async () => ({})),
      },
      passwordResetToken: {
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      auditEvent: {
        create: vi.fn(async () => ({})),
      },
    };
    const prisma = {
      ...tx,
      authSession: {
        ...tx.authSession,
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          userId: studentId,
        })),
      },
      passwordResetToken: {
        findUnique: vi.fn(async () => ({
          id: 'prt-1',
          userId: studentId,
          usedAt: null,
          expiresAt: new Date(nowMs + 60_000),
          user: { id: studentId, email: 'a@b.c', displayName: 'A' },
        })),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const ctx: IdentityContext = {
      prisma,
      redis: cache,
      auth: {
        ...TOKEN_CFG,
        cookieSecure: false,
        allowedOrigins: ['https://fayqedu.com'],
        argon2: ARGON_CFG,
        email: { driver: 'console', fromAddress: 'a@b.c', fromName: 'FAYQ', appPublicUrl: 'https://fayqedu.com' },
      },
      clock: () => nowMs,
    };

    // 1. logout
    await logout(ctx, { refreshSecret: undefined, accessSessionId: 'sess-logout' });
    // 2. logoutAll
    await logoutAll(ctx, studentId);
    // 3. refresh reuse
    await expect(
      refresh(ctx, { refreshSecret: 'reused-secret', csrfHeader: undefined, csrfCookie: undefined }),
    ).rejects.toMatchObject({ code: 'TOKEN_REUSED' });
    // 4. admin password reset
    await adminResetStudentPassword(
      ctx,
      adminId,
      studentId,
      { adminPassword: 'OldPass123!', reason: 'lost access' },
      '127.0.0.1',
    );
    // 5. email password reset confirm
    await confirmPasswordReset(
      ctx,
      { token: 'raw-token-at-least-16-chars', newPassword: 'NewPassword123!' },
      '127.0.0.1',
    );
    // 6. profile password change
    await updateProfile(ctx, studentId, 'sess-current', {
      currentPassword: 'OldPass123!',
      password: 'BrandNewPassword123!',
    });

    expect(revocations).toContainEqual({ userId: studentId, sessionId: 'sess-logout' });
    expect(revocations).toContainEqual({ userId: studentId, sessionId: 'sess-reused' });
    expect(revocations).toContainEqual({ userId: studentId, sessionId: 'sess-other-1' });
    expect(revocations).toContainEqual({ userId: studentId, sessionId: 'sess-other-2' });
    // Ensure direct helper works cleanly too
    await pushSessionRevoked(studentId, 'sess-direct');
    expect(revocations).toContainEqual({ userId: studentId, sessionId: 'sess-direct' });
  });

  it('DO-03: handleNotificationsWebSocket validates method/upgrade, user state, strips auth headers, and caps WS lifetime', async () => {
    const nowMs = 1_700_000_000_000;
    const csrf = issueCsrfToken();
    const csrfHash = csrfDigest(csrf);
    const { token } = signAccessToken({ sub: 'u-1', role: 'STUDENT', sid: 's-1' }, TOKEN_CFG, nowMs);
    const forwardedRequests: Request[] = [];

    const makeDeps = (userOverrides: Record<string, unknown> = {}) => ({
      prisma: {
        authSession: {
          findUnique: vi.fn(async () => ({
            id: 's-1',
            revokedAt: null,
            absoluteExpiresAt: new Date(nowMs + 30 * 24 * 60 * 60 * 1000),
            csrfHash,
            user: {
              id: 'u-1',
              disabledAt: null,
              mustChangePassword: false,
              ...userOverrides,
            },
          })),
        },
        notificationInboxState: {
          findUnique: vi.fn(async () => ({ revision: 7n })),
        },
      } as unknown as PrismaClient,
      cache: new InMemoryCache(() => nowMs),
      jwtSecret: TOKEN_CFG.secret,
      authIssuer: TOKEN_CFG.issuer,
      authAudience: TOKEN_CFG.audience,
      allowedOrigins: ['https://fayqedu.com'],
      userRealtimeDo: {
        idFromName: (n: string) => n,
        get: () => ({
          fetch: async (input: string | URL | Request) => {
            forwardedRequests.push(input as Request);
            return new Response('upgraded', { status: 200 });
          },
        }),
      },
      clock: () => nowMs,
    });

    const baseHeaders = {
      Origin: 'https://fayqedu.com',
      Upgrade: 'websocket',
      Cookie: `edu_access=${token}; edu_csrf=${csrf}`,
      Authorization: 'Bearer leaked',
      'Sec-WebSocket-Protocol': `fayq.realtime, fayq.csrf.${csrf}`,
    };

    // Non-GET -> 405
    const rMethod = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { method: 'POST', headers: baseHeaders }),
      makeDeps(),
    );
    expect(rMethod.status).toBe(405);

    // Missing Upgrade -> 426
    const rUpgrade = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { headers: { Origin: 'https://fayqedu.com' } }),
      makeDeps(),
    );
    expect(rUpgrade.status).toBe(426);

    // User ID mismatch -> 401
    const rSub = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { headers: baseHeaders }),
      makeDeps({ id: 'u-other' }),
    );
    expect(rSub.status).toBe(401);

    // Disabled user -> 403 ACCOUNT_DISABLED
    const rDisabled = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { headers: baseHeaders }),
      makeDeps({ disabledAt: new Date(nowMs - 1000) }),
    );
    expect(rDisabled.status).toBe(403);
    expect(((await rDisabled.json()) as { error: { code: string } }).error.code).toBe('ACCOUNT_DISABLED');

    // mustChangePassword -> 403 PASSWORD_CHANGE_REQUIRED
    const rForcePwd = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { headers: baseHeaders }),
      makeDeps({ mustChangePassword: true }),
    );
    expect(rForcePwd.status).toBe(403);

    // Legacy ?csrf= query parameter without Sec-WebSocket-Protocol is rejected (RISK-09)
    const { 'Sec-WebSocket-Protocol': _dropProto, ...headersWithoutSubprotocol } = baseHeaders;
    const rQueryCsrf = await handleNotificationsWebSocket(
      new Request(`https://fayqedu.com/api/notifications/ws?csrf=${csrf}`, {
        headers: headersWithoutSubprotocol,
      }),
      makeDeps(),
    );
    expect(rQueryCsrf.status).toBe(403);
    expect(((await rQueryCsrf.json()) as { error: { code: string } }).error.code).toBe('CSRF_INVALID');

    // Valid upgrade strips Cookie/Authorization/Sec-WebSocket-Protocol, forwards X-Ws-Subprotocol, and caps X-Session-Exp-Ms to 6 hours
    const rOk = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', { headers: baseHeaders }),
      makeDeps(),
    );
    expect(rOk.status).toBe(200);
    expect(forwardedRequests).toHaveLength(1);
    const fwd = forwardedRequests[0]!;
    expect(fwd.headers.get('Cookie')).toBeNull();
    expect(fwd.headers.get('Authorization')).toBeNull();
    expect(fwd.headers.get('Sec-WebSocket-Protocol')).toBeNull();
    expect(fwd.headers.get('X-Ws-Subprotocol')).toBe('fayq.realtime');
    expect(fwd.headers.get('X-Session-Id')).toBe('s-1');
    expect(fwd.headers.get('X-Inbox-Revision')).toBe('7');
    expect(Number(fwd.headers.get('X-Session-Exp-Ms'))).toBe(nowMs + 6 * 60 * 60 * 1000);

    // Spoofed X-Ws-Subprotocol from external client is stripped when fayq.realtime was not negotiated
    const rSpoof = await handleNotificationsWebSocket(
      new Request('https://fayqedu.com/api/notifications/ws', {
        headers: {
          ...baseHeaders,
          'Sec-WebSocket-Protocol': `fayq.csrf.${csrf}`,
          'X-Ws-Subprotocol': 'fayq.realtime',
        },
      }),
      makeDeps(),
    );
    expect(rSpoof.status).toBe(200);
    expect(forwardedRequests).toHaveLength(2);
    expect(forwardedRequests[1]!.headers.get('X-Ws-Subprotocol')).toBeNull();
  });

  it('DO-04: createDurableObjectPublisher throws on non-OK response and cancels response body', async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const publish = createDurableObjectPublisher({
      idFromName: (n: string) => n,
      get: () => ({
        fetch: async () =>
          ({
            ok: false,
            status: 503,
            body: { cancel: cancelSpy },
          }) as unknown as Response,
      }),
    });

    await expect(publish('u-1', '9')).rejects.toThrow('DO publish failed with status 503');
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('DO-05..08: UserRealtimeDurableObject handles close/error alarms, invalid upgrades, handshake failures, zombie alarm tags, socket cap, and /publish validation', async () => {
    class FakeWs {
      send = vi.fn();
      close = vi.fn();
    }
    const OrigResponse = globalThis.Response;
    vi.stubGlobal(
      'Response',
      class extends OrigResponse {
        constructor(
          body?: ConstructorParameters<typeof OrigResponse>[0],
          init?: ResponseInit & { webSocket?: unknown },
        ) {
          if (init?.status === 101) {
            super(null, { status: 200, headers: init.headers });
            Object.defineProperty(this, 'status', { value: 101 });
            Object.defineProperty(this, 'webSocket', { value: init.webSocket });
          } else {
            super(body, init);
          }
        }
      },
    );
    vi.stubGlobal('WebSocketPair', class {
      0 = new FakeWs();
      1 = new FakeWs();
    });

    const { ctx, sockets, setAlarm, deleteAlarm } = makeWsCtx();
    const hub = new UserRealtimeDurableObject(ctx, {});

    // DO-06: Reject missing sessionId or expired expMs
    const badSession = await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: { Upgrade: 'websocket', 'X-Session-Id': '', 'X-Session-Exp-Ms': String(Date.now() + 60_000) },
      }),
    );
    expect(badSession.status).toBe(401);

    const expiredUpgrade = await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: { Upgrade: 'websocket', 'X-Session-Id': 's1', 'X-Session-Exp-Ms': String(Date.now() - 100) },
      }),
    );
    expect(expiredUpgrade.status).toBe(401);

    // DO-08: /publish validates revision and revokedSessionId
    const badRev = await hub.fetch(
      new Request('https://realtime.internal/publish', {
        method: 'POST',
        body: JSON.stringify({ revision: 'not-a-number' }),
      }),
    );
    expect(badRev.status).toBe(400);

    const badSid = await hub.fetch(
      new Request('https://realtime.internal/publish', {
        method: 'POST',
        body: JSON.stringify({ revokedSessionId: '' }),
      }),
    );
    expect(badSid.status).toBe(400);

    // DO-05: Accept socket, echo fayq.realtime subprotocol (never fayq.csrf.*), then webSocketClose clears alarm
    const futureExp = Date.now() + 60_000;
    const upRes = await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: {
          Upgrade: 'websocket',
          'X-Session-Id': 's1',
          'X-Session-Exp-Ms': String(futureExp),
          'X-Ws-Subprotocol': 'fayq.realtime',
        },
      }),
    );
    expect((upRes as unknown as { status: number }).status).toBe(101);
    expect(upRes.headers.get('Sec-WebSocket-Protocol')).toBe('fayq.realtime');
    expect(setAlarm).toHaveBeenCalledWith(futureExp);

    // Reject arbitrary non-allowlisted X-Ws-Subprotocol (never echoes fayq.csrf.*)
    const csrfEchoAttempt = await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: {
          Upgrade: 'websocket',
          'X-Session-Id': 's1-b',
          'X-Session-Exp-Ms': String(futureExp),
          'X-Ws-Subprotocol': 'fayq.csrf.secret-token',
        },
      }),
    );
    expect((csrfEchoAttempt as unknown as { status: number }).status).toBe(101);
    expect(csrfEchoAttempt.headers.get('Sec-WebSocket-Protocol')).toBeNull();

    const activeWs = sockets[0]!.ws;
    // Simulate runtime removing closed socket before/during webSocketClose
    sockets.length = 0;
    await hub.webSocketClose(activeWs, 1000, 'bye');
    expect(deleteAlarm).toHaveBeenCalled();

    // DO-05: webSocketError closes socket and deletes alarm when empty
    const errWs = { send: vi.fn(), close: vi.fn() };
    await hub.webSocketError(errWs);
    expect(errWs.close).toHaveBeenCalledWith(1011, 'socket error');
    expect(deleteAlarm).toHaveBeenCalledTimes(2);

    // DO-07: alarm() closes sockets with missing or NaN exp tags
    const zombieNoTag = { send: vi.fn(), close: vi.fn() };
    const zombieNaN = { send: vi.fn(), close: vi.fn() };
    sockets.push({ ws: zombieNoTag, tags: ['s-z1'] });
    sockets.push({ ws: zombieNaN, tags: ['s-z2', 'exp:NaN'] });
    await hub.alarm();
    expect(zombieNoTag.close).toHaveBeenCalledWith(1008, 'token expired');
    expect(zombieNaN.close).toHaveBeenCalledWith(1008, 'token expired');

    // DO-08: Per-user cap evicts oldest socket when >= 10 exist
    sockets.length = 0;
    for (let i = 0; i < 10; i++) {
      sockets.push({
        ws: { send: vi.fn(), close: vi.fn() },
        tags: [`s-${i}`, `exp:${Date.now() + 60_000}`],
      });
    }
    const oldest = sockets[0]!.ws;
    await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: { Upgrade: 'websocket', 'X-Session-Id': 's-11', 'X-Session-Exp-Ms': String(Date.now() + 60_000) },
      }),
    );
    expect(oldest.close).toHaveBeenCalledWith(4000, 'connection limit exceeded');

    // DO-06: server.send throw is caught cleanly and returns 500 without leaving alarm dangling
    vi.stubGlobal('WebSocketPair', class {
      0 = { send: vi.fn(), close: vi.fn() };
      1 = {
        send: vi.fn(() => {
          throw new Error('broken');
        }),
        close: vi.fn(),
      };
    });
    sockets.length = 0;
    const failedHandshake = await hub.fetch(
      new Request('https://realtime.internal/ws', {
        headers: { Upgrade: 'websocket', 'X-Session-Id': 's-fail', 'X-Session-Exp-Ms': String(Date.now() + 60_000) },
      }),
    );
    expect(failedHandshake.status).toBe(500);
  });

  it('DO-09 & DO-10 & DO-13: MutexDurableObject persists rate limits across eviction, guards NaN, deletes lock on release, cleans up via alarm, and rolls back on storage errors', async () => {
    const fake = makeFakeStorage();
    const do1 = new MutexDurableObject({ storage: fake.storage }, {});

    // DO-09: Rate limit persisted across simulated eviction
    const rl1 = await do1.fetch(
      new Request('https://mutex.internal/ratelimit', {
        method: 'POST',
        body: JSON.stringify({ windowSec: 60, max: 2 }),
      }),
    );
    expect(((await rl1.json()) as { allowed: boolean }).allowed).toBe(true);
    expect(fake.data.has('rl')).toBe(true);

    // Fresh DO instance reads persisted rl counter
    const do2 = new MutexDurableObject({ storage: fake.storage }, {});
    const rl2 = await do2.fetch(
      new Request('https://mutex.internal/ratelimit', {
        method: 'POST',
        body: JSON.stringify({ windowSec: 60, max: 2 }),
      }),
    );
    expect(((await rl2.json()) as { allowed: boolean }).allowed).toBe(true);

    const rl3 = await do2.fetch(
      new Request('https://mutex.internal/ratelimit', {
        method: 'POST',
        body: JSON.stringify({ windowSec: 60, max: 2 }),
      }),
    );
    expect(((await rl3.json()) as { allowed: boolean }).allowed).toBe(false);

    // DO-09 & DO-13: NaN inputs never corrupt lock or rate limit
    const rlNaN = await do2.fetch(
      new Request('https://mutex.internal/ratelimit', {
        method: 'POST',
        body: JSON.stringify({ windowSec: 'NaN', max: 'NaN' }),
      }),
    );
    expect(rlNaN.status).toBe(200);

    const acqNaN = await do2.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        body: JSON.stringify({ ttlMs: 'not-a-number' }),
      }),
    );
    expect(acqNaN.status).toBe(200);
    const { token } = (await acqNaN.json()) as { token: string };
    expect(fake.data.has('lock')).toBe(true);
    expect(fake.getAlarm()).not.toBeNull();

    // Contended acquire returns 423 with retryAfterMs
    const contended = await do2.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        body: JSON.stringify({ ttlMs: 5000 }),
      }),
    );
    expect(contended.status).toBe(423);
    const contendedBody = (await contended.json()) as { locked: boolean; retryAfterMs: number };
    expect(contendedBody.locked).toBe(true);
    expect(contendedBody.retryAfterMs).toBeGreaterThan(0);

    // DO-10: Release deletes 'lock' from storage; alarm remains scheduled for active 'rl' window
    const rel = await do2.fetch(
      new Request('https://mutex.internal/release', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    );
    expect(rel.status).toBe(200);
    expect(fake.data.has('lock')).toBe(false);
    expect(fake.getAlarm()).not.toBeNull();

    // DO-10: alarm() deletes expired lock and expired rl and clears alarm
    fake.data.set('lock', { holderToken: 'crashed-holder', leaseExpiresAt: Date.now() - 1000 });
    fake.data.set('rl', { count: 5, resetAt: Date.now() - 1000 });
    const do3 = new MutexDurableObject({ storage: fake.storage }, {});
    await do3.alarm();
    expect(fake.data.has('lock')).toBe(false);
    expect(fake.data.has('rl')).toBe(false);
    expect(fake.getAlarm()).toBeNull();

    // DO-13: Storage put failure rolls back in-memory holderToken
    const failingStorage = {
      get: vi.fn(async () => undefined),
      put: vi.fn<() => Promise<void>>(async () => {
        throw new Error('D1/DO storage write failed');
      }),
    };
    const doFail = new MutexDurableObject({ storage: failingStorage }, {});
    await expect(
      doFail.fetch(new Request('https://mutex.internal/acquire', { method: 'POST', body: '{}' })),
    ).rejects.toThrow('D1/DO storage write failed');

    failingStorage.put.mockResolvedValueOnce(undefined);
    const recovered = await doFail.fetch(
      new Request('https://mutex.internal/acquire', { method: 'POST', body: '{}' }),
    );
    expect(recovered.status).toBe(200);
  });

  it('DO-11: withLocks renews lease for long work, aborts AbortSignal after grace retry on lease loss, and skips timer on short TTL', async () => {
    vi.useFakeTimers();
    let renewAttempts = 0;
    const cancelSpy = vi.fn(async () => undefined);
    const provider = new DurableObjectLockProvider({
      idFromName: (n: string) => n,
      get: () => ({
        fetch: vi.fn(async (input: string | URL | Request) => {
          const url = String(input);
          if (url.endsWith('/acquire')) {
            return new Response(JSON.stringify({ token: 'tok-1' }), { status: 200 });
          }
          if (url.endsWith('/renew')) {
            renewAttempts += 1;
            // Succeed once, then fail both initial & grace retry
            if (renewAttempts === 1) {
              return new Response(JSON.stringify({ renewed: true }), { status: 200 });
            }
            return { ok: false, status: 409, body: { cancel: cancelSpy } } as unknown as Response;
          }
          return { ok: true, status: 200, body: { cancel: cancelSpy } } as unknown as Response;
        }),
      }),
    });

    let capturedSignal!: AbortSignal;
    let resolveWork!: () => void;
    const workPromise = provider.withLocks(
      ['course:1'],
      (signal) => {
        capturedSignal = signal;
        return new Promise<string>((resolve) => {
          resolveWork = () => resolve('done');
        });
      },
      4000,
    );

    // Advance 2000ms -> 1st renew succeeds
    await vi.advanceTimersByTimeAsync(2000);
    expect(renewAttempts).toBe(1);
    expect(capturedSignal.aborted).toBe(false);

    // Advance 2000ms -> 2nd renew fails + 250ms grace retry fails -> signal aborts
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(250);
    expect(renewAttempts).toBe(3);
    expect(capturedSignal.aborted).toBe(true);
    expect(capturedSignal.reason).toBeInstanceOf(ApiError);

    resolveWork();
    expect(await workPromise).toBe('done');
    expect(cancelSpy).toHaveBeenCalled();

    // Short TTL (< 2000ms) skips renewal timer cleanly
    renewAttempts = 0;
    const quick = await provider.withLocks(['course:2'], async (sig) => {
      await vi.advanceTimersByTimeAsync(1500);
      return sig.aborted;
    }, 1000);
    expect(quick).toBe(false);
    expect(renewAttempts).toBe(0);
  });

  it('DO-12 & DO-17 & DO-18: acquire caps attempts and cancels non-OK bodies; checkRateLimit fails closed on exception', async () => {
    vi.useFakeTimers();
    const cancelSpy = vi.fn(async () => undefined);
    let acquireCount = 0;
    const contendedProvider = new DurableObjectLockProvider({
      idFromName: (n: string) => n,
      get: () => ({
        fetch: vi.fn(async () => {
          acquireCount += 1;
          return new Response(JSON.stringify({ locked: true, retryAfterMs: 50 }), { status: 423 });
        }),
      }),
    });

    const acqPromise = contendedProvider.acquire('hot:key', 10_000).catch((e) => e);
    await vi.advanceTimersByTimeAsync(20_000);
    const acqErr = await acqPromise;
    expect(acqErr).toBeInstanceOf(ApiError);
    expect((acqErr as ApiError).code).toBe('LOCK_UNAVAILABLE');
    expect(acquireCount).toBeLessThanOrEqual(25);

    // Non-423 error cancels response body
    const errProvider = new DurableObjectLockProvider({
      idFromName: (n: string) => n,
      get: () => ({
        fetch: vi.fn(async () => ({
          ok: false,
          status: 500,
          body: { cancel: cancelSpy },
        }) as unknown as Response),
      }),
    });
    await expect(errProvider.acquire('k', 5000)).rejects.toThrow();
    expect(await errProvider.renew('k', 't', 5000)).toBe(false);
    await errProvider.release('k', 't');
    expect(cancelSpy).toHaveBeenCalledTimes(3);

    // DO-18: checkRateLimit fails closed when DO throws
    const throwingProvider = new DurableObjectLockProvider({
      idFromName: (n: string) => n,
      get: () => ({
        fetch: vi.fn(async () => {
          throw new Error('DO unreachable');
        }),
      }),
    });
    const decision = await throwingProvider.checkRateLimit('login-id', '1.2.3.4', { windowSec: 900, max: 15 });
    expect(decision).toEqual({ allowed: false, retryAfterSec: 1 });
  });

  it('DO-14: runNotificationDeliveryPass skips disabled phases via flags', async () => {
    const findFirst = vi.fn(async () => null);
    const queryRaw = vi.fn(async () => []);
    const subFindMany = vi.fn(async () => []);
    const prisma = {
      notificationEvent: { findFirst },
      $queryRaw: queryRaw,
      subscription: { findMany: subFindMany },
      $transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(prisma)),
    } as unknown as PrismaClient;

    await runNotificationDeliveryPass(prisma, vi.fn(async () => undefined), Date.now, {
      hasEvent: false,
      hasSignal: true,
      hasExpiredSub: false,
    });

    expect(findFirst).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(subFindMany).not.toHaveBeenCalled();
  });
});
