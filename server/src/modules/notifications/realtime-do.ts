import type { PrismaClient } from '@prisma/client';
import type { PlatformCache } from '../../infra/cache.js';
import type { DurableObjectNamespaceLike } from '../../infra/locks-do.js';
import { parseCookies, ACCESS_COOKIE, CSRF_COOKIE } from '../identity/cookies.js';
import { verifySessionCsrf } from '../identity/csrf.js';
import { getActiveSession } from '../identity/store.js';
import { verifyAccessToken, type Clock } from '../identity/tokens.js';
import type { SignalPublisher } from './delivery.js';

interface WebSocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface DurableObjectStateLike {
  acceptWebSocket(ws: WebSocketLike, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocketLike[];
  getTags(ws: WebSocketLike): string[];
  storage: {
    setAlarm(scheduledTime: number | Date): Promise<void>;
    deleteAlarm?(): Promise<void>;
  };
}

const WS_REALTIME_SUBPROTOCOL = 'fayq.realtime';
const WS_CSRF_SUBPROTOCOL_PREFIX = 'fayq.csrf.';

function parseWebSocketSubprotocols(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}
const MAX_SOCKETS_PER_USER = 10;
const MAX_WS_LIFETIME_MS = 6 * 60 * 60 * 1000;

/**
 * Per-user Cloudflare Durable Object using the WebSocket Hibernation API.
 * Replaces socket.io + @socket.io/redis-adapter with zero persistent Node sockets.
 */
export class UserRealtimeDurableObject {
  constructor(
    private readonly ctx: DurableObjectStateLike,
    private readonly _env: unknown,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/publish' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        revision?: unknown;
        revokedSessionId?: unknown;
      };
      if (body.revokedSessionId !== undefined) {
        if (
          typeof body.revokedSessionId !== 'string' ||
          body.revokedSessionId.length === 0 ||
          body.revokedSessionId.length > 128
        ) {
          return new Response(JSON.stringify({ ok: false, error: 'INVALID_SESSION_ID' }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          });
        }
        for (const ws of this.ctx.getWebSockets(body.revokedSessionId)) {
          try {
            ws.send(JSON.stringify({ event: 'notifications:reauthenticate' }));
            ws.close(1008, 'session revoked');
          } catch {
            // Socket already closed.
          }
        }
        await this.scheduleEarliestAlarm();
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      const revision = String(body.revision ?? '0');
      if (!/^\d{1,20}$/.test(revision)) {
        return new Response(JSON.stringify({ ok: false, error: 'INVALID_REVISION' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      const payload = JSON.stringify({
        event: 'notifications:changed',
        data: { schemaVersion: 1, revision },
      });
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(payload);
        } catch {
          // Ignore broken sockets; hibernation runtime cleans them up.
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const sessionId = request.headers.get('X-Session-Id') ?? '';
      const expMs = Number(request.headers.get('X-Session-Exp-Ms') ?? '0');
      const revision = request.headers.get('X-Inbox-Revision') ?? '0';
      const now = Date.now();
      if (
        sessionId.length === 0 ||
        sessionId.length > 128 ||
        !Number.isFinite(expMs) ||
        expMs <= now
      ) {
        return new Response(JSON.stringify({ error: { code: 'SESSION_INVALID' } }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }

      const WebSocketPairCtor = (globalThis as unknown as {
        WebSocketPair?: new () => { 0: WebSocketLike; 1: WebSocketLike };
      }).WebSocketPair;
      if (!WebSocketPairCtor) {
        return new Response('WebSocketPair unavailable', { status: 501 });
      }

      const existing = this.ctx.getWebSockets();
      if (existing.length >= MAX_SOCKETS_PER_USER) {
        const evictCount = existing.length - MAX_SOCKETS_PER_USER + 1;
        for (let i = 0; i < evictCount; i += 1) {
          try {
            existing[i]?.close(4000, 'connection limit exceeded');
          } catch {
            // Already closed.
          }
        }
      }

      const pair = new WebSocketPairCtor();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server, [sessionId, `exp:${expMs}`]);
      try {
        server.send(
          JSON.stringify({
            event: 'notifications:connected',
            data: { schemaVersion: 1, revision },
          }),
        );
      } catch {
        try {
          server.close(1011, 'handshake send failed');
        } catch {
          // Already closed.
        }
        await this.scheduleEarliestAlarm();
        return new Response('WebSocket handshake failed', { status: 500 });
      }
      await this.scheduleEarliestAlarm();
      const wsSubprotocol = request.headers.get('X-Ws-Subprotocol');
      const responseHeaders =
        wsSubprotocol === WS_REALTIME_SUBPROTOCOL
          ? { 'Sec-WebSocket-Protocol': WS_REALTIME_SUBPROTOCOL }
          : undefined;
      return new Response(null, {
        status: 101,
        ...(responseHeaders ? { headers: responseHeaders } : {}),
        webSocket: client,
      } as unknown as ResponseInit);
    }

    return new Response('Not found', { status: 404 });
  }

  /** Client-sent messages are forbidden; close immediately with 1008. */
  async webSocketMessage(ws: WebSocketLike): Promise<void> {
    try {
      ws.close(1008, 'client messages not permitted');
    } catch {
      // Already closed.
    }
    await this.scheduleEarliestAlarm();
  }

  /** Recompute alarm when a hibernated socket closes cleanly or uncleanly. */
  async webSocketClose(ws: WebSocketLike, code?: number, reason?: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
    await this.scheduleEarliestAlarm();
  }

  /** Close and clean up alarm state when a hibernated socket errors. */
  async webSocketError(ws: WebSocketLike): Promise<void> {
    try {
      ws.close(1011, 'socket error');
    } catch {
      // Already closed.
    }
    await this.scheduleEarliestAlarm();
  }

  /** Close expired or malformed sockets and prompt reauthentication. */
  async alarm(): Promise<void> {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const tags = this.ctx.getTags(ws);
      const expTag = tags.find((t) => t.startsWith('exp:'));
      const expMs = expTag ? Number(expTag.slice(4)) : Number.NaN;
      if (!Number.isFinite(expMs) || expMs <= now) {
        try {
          ws.send(JSON.stringify({ event: 'notifications:reauthenticate' }));
          ws.close(1008, 'token expired');
        } catch {
          // Ignore already closed socket.
        }
      }
    }
    await this.scheduleEarliestAlarm();
  }

  private async scheduleEarliestAlarm(): Promise<void> {
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (const ws of this.ctx.getWebSockets()) {
      const tags = this.ctx.getTags(ws);
      const expTag = tags.find((t) => t.startsWith('exp:'));
      const expMs = expTag ? Number(expTag.slice(4)) : Number.NaN;
      if (Number.isFinite(expMs) && expMs > now && expMs < earliest) {
        earliest = expMs;
      }
    }
    if (Number.isFinite(earliest)) {
      await this.ctx.storage.setAlarm(earliest);
    } else {
      await this.ctx.storage.deleteAlarm?.();
    }
  }
}

export interface WsAuthDeps {
  prisma: PrismaClient;
  cache: PlatformCache;
  jwtSecret: string;
  jwtSecretPrevious?: string;
  authIssuer: string;
  authAudience: string;
  allowedOrigins: string[];
  userRealtimeDo: DurableObjectNamespaceLike;
  clock?: Clock;
}

/**
 * Authenticate GET /api/notifications/ws (CSRF token in Sec-WebSocket-Protocol)
 * before forwarding the WebSocket upgrade to the recipient's UserRealtimeDurableObject.
 */
export async function handleNotificationsWebSocket(
  request: Request,
  deps: WsAuthDeps,
): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED' } }), {
      status: 405,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(JSON.stringify({ error: { code: 'UPGRADE_REQUIRED' } }), {
      status: 426,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        Upgrade: 'websocket',
      },
    });
  }

  const origin = request.headers.get('Origin') ?? '';
  if (!origin || !deps.allowedOrigins.includes(origin)) {
    return new Response(JSON.stringify({ error: { code: 'ORIGIN_FORBIDDEN' } }), {
      status: 403,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const cookies = parseCookies(request.headers.get('Cookie') ?? undefined);
  const accessToken = cookies[ACCESS_COOKIE];
  if (!accessToken) {
    return new Response(JSON.stringify({ error: { code: 'TOKEN_MISSING' } }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const nowMs = deps.clock ? deps.clock() : Date.now();
  let identity;
  try {
    identity = verifyAccessToken(
      accessToken,
      {
        secret: deps.jwtSecret,
        ...(deps.jwtSecretPrevious ? { previousSecret: deps.jwtSecretPrevious } : {}),
        issuer: deps.authIssuer,
        audience: deps.authAudience,
      },
      nowMs,
    );
  } catch {
    return new Response(JSON.stringify({ error: { code: 'TOKEN_INVALID' } }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  if (await deps.cache.hasTombstone(identity.sid)) {
    return new Response(JSON.stringify({ error: { code: 'SESSION_REVOKED' } }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const active = await getActiveSession(deps.prisma, identity.sid, nowMs);
  if (!active.ok) {
    return new Response(JSON.stringify({ error: { code: 'SESSION_REVOKED' } }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
  if (active.user.id !== identity.sub) {
    return new Response(JSON.stringify({ error: { code: 'TOKEN_INVALID' } }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
  if (active.user.disabledAt !== null && active.user.disabledAt !== undefined) {
    return new Response(JSON.stringify({ error: { code: 'ACCOUNT_DISABLED' } }), {
      status: 403,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
  if (active.user.mustChangePassword) {
    return new Response(JSON.stringify({ error: { code: 'PASSWORD_CHANGE_REQUIRED' } }), {
      status: 403,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
  if (active.user.role === 'STUDENT' && active.user.legalConsentAt === null) {
    return new Response(JSON.stringify({ error: { code: 'LEGAL_CONSENT_REQUIRED' } }), {
      status: 403,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const protocols = parseWebSocketSubprotocols(request.headers.get('Sec-WebSocket-Protocol'));
  const csrfSubprotocol = protocols.find((token) => token.startsWith(WS_CSRF_SUBPROTOCOL_PREFIX));
  const csrfToken = csrfSubprotocol
    ? csrfSubprotocol.slice(WS_CSRF_SUBPROTOCOL_PREFIX.length)
    : undefined;
  const csrfCookie = cookies[CSRF_COOKIE];
  try {
    verifySessionCsrf(csrfToken, csrfCookie, active.csrfHash);
  } catch {
    return new Response(JSON.stringify({ error: { code: 'CSRF_INVALID' } }), {
      status: 403,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const inbox = await deps.prisma.notificationInboxState.findUnique({
    where: { userId: identity.sub },
    select: { revision: true },
  });

  const headers = new Headers(request.headers);
  headers.delete('Cookie');
  headers.delete('Authorization');
  headers.delete('Sec-WebSocket-Protocol');
  headers.delete('X-Ws-Subprotocol');
  if (protocols.includes(WS_REALTIME_SUBPROTOCOL)) {
    headers.set('X-Ws-Subprotocol', WS_REALTIME_SUBPROTOCOL);
  }
  const cappedExpMs = Math.min(active.absoluteExpiresAt.getTime(), nowMs + MAX_WS_LIFETIME_MS);
  headers.set('X-Session-Id', identity.sid);
  headers.set('X-Session-Exp-Ms', String(cappedExpMs));
  headers.set('X-Inbox-Revision', inbox ? inbox.revision.toString() : '0');

  const forwardUrl = new URL(request.url);
  forwardUrl.search = '';
  const stub = deps.userRealtimeDo.get(deps.userRealtimeDo.idFromName(identity.sub));
  return stub.fetch(new Request(forwardUrl.toString(), { method: request.method, headers }));
}

export function createDurableObjectPublisher(
  namespace: DurableObjectNamespaceLike,
): SignalPublisher {
  return async (userId: string, revision: string): Promise<void> => {
    const stub = namespace.get(namespace.idFromName(userId));
    const res = await stub.fetch('https://realtime.internal/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision }),
    });
    try {
      if (!res.ok) {
        throw new Error(`DO publish failed with status ${res.status}`);
      }
    } finally {
      await res.body?.cancel().catch(() => undefined);
    }
  };
}
