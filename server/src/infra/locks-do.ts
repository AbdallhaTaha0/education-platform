/**
 * Distributed entity mutex & fixed-window rate limiter for Cloudflare Workers
 * (MutexDurableObject) with an in-process LocalAsyncMutex fallback for unit
 * and D1 integration tests.
 *
 * When multiple lock keys are requested, keys are always deduplicated and
 * acquired in sorted lexicographical order so deadlocks cannot occur.
 */

import { randomUUID } from 'node:crypto';
import { ApiError } from '../modules/identity/errors.js';

export interface RateLimitSpec {
  windowSec: number;
  max: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
}

export interface LockProvider {
  acquire(key: string, ttlMs?: number): Promise<string>;
  renew?(key: string, token: string, ttlMs?: number): Promise<boolean>;
  release(key: string, token: string): Promise<void>;
  withLocks<T>(
    keys: readonly string[],
    fn: (signal: AbortSignal) => Promise<T>,
    ttlMs?: number,
  ): Promise<T>;
  checkRateLimit?(scope: string, ip: string, limit: RateLimitSpec): Promise<RateLimitDecision>;
}

const DEFAULT_LOCK_TTL_MS = 30_000;
const MAX_LOCK_WAIT_MS = 15_000;
const MAX_ACQUIRE_ATTEMPTS = 25;

async function drainResponse(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => undefined);
}

function parseLockTtlMs(raw: unknown): number {
  const num = raw === undefined ? DEFAULT_LOCK_TTL_MS : Number(raw);
  const finite = Number.isFinite(num) ? num : DEFAULT_LOCK_TTL_MS;
  return Math.min(Math.max(finite, 1000), 60_000);
}

interface LocalEntry {
  token: string;
  expiresAt: number;
  waiters: Array<() => void>;
}

/** In-process async mutex implementing LockProvider for local/test runs. */
export class LocalAsyncMutex implements LockProvider {
  private readonly locks = new Map<string, LocalEntry>();
  private readonly counters = new Map<string, { count: number; resetAt: number }>();
  private seq = 0;

  async acquire(key: string, ttlMs = DEFAULT_LOCK_TTL_MS): Promise<string> {
    const token = `local-${++this.seq}-${Date.now()}`;
    while (true) {
      const now = Date.now();
      const existing = this.locks.get(key);
      if (!existing || existing.expiresAt <= now) {
        this.locks.set(key, { token, expiresAt: now + ttlMs, waiters: [] });
        return token;
      }
      const waitMs = Math.max(1, existing.expiresAt - now);
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, waitMs);
        timer.unref?.();
        existing.waiters.push(finish);
      });
    }
  }

  async renew(key: string, token: string, ttlMs = DEFAULT_LOCK_TTL_MS): Promise<boolean> {
    const now = Date.now();
    const existing = this.locks.get(key);
    if (!existing || existing.token !== token || existing.expiresAt <= now) return false;
    existing.expiresAt = now + ttlMs;
    return true;
  }

  async release(key: string, token: string): Promise<void> {
    const existing = this.locks.get(key);
    if (!existing || existing.token !== token) return;
    this.locks.delete(key);
    for (const wake of existing.waiters) {
      wake();
    }
  }

  async withLocks<T>(
    keys: readonly string[],
    fn: (signal: AbortSignal) => Promise<T>,
    ttlMs = DEFAULT_LOCK_TTL_MS,
  ): Promise<T> {
    const sorted = [...new Set(keys.filter(Boolean))].sort();
    const held: Array<{ key: string; token: string }> = [];
    const controller = new AbortController();
    let disposed = false;
    let renewTimer: ReturnType<typeof setInterval> | undefined;
    try {
      for (const key of sorted) {
        const token = await this.acquire(key, ttlMs);
        held.push({ key, token });
      }
      if (ttlMs >= 2000 && held.length > 0) {
        const intervalMs = Math.max(1000, Math.floor(ttlMs / 2));
        let renewing = false;
        renewTimer = setInterval(() => {
          if (disposed || renewing || controller.signal.aborted) return;
          renewing = true;
          void (async () => {
            try {
              const results = await Promise.all(
                held.map((item) => this.renew(item.key, item.token, ttlMs)),
              );
              if (disposed || controller.signal.aborted) return;
              if (results.some((ok) => !ok)) {
                await new Promise((r) => setTimeout(r, 250));
                if (disposed || controller.signal.aborted) return;
                const retryResults = await Promise.all(
                  held.map((item) => this.renew(item.key, item.token, ttlMs)),
                );
                if (!disposed && !controller.signal.aborted && retryResults.some((ok) => !ok)) {
                  controller.abort(new ApiError(503, 'LOCK_LOST', 'Distributed lock lease was lost.'));
                  if (renewTimer) clearInterval(renewTimer);
                }
              }
            } finally {
              renewing = false;
            }
          })();
        }, intervalMs);
        renewTimer.unref?.();
      }
      return await fn(controller.signal);
    } finally {
      disposed = true;
      if (renewTimer) clearInterval(renewTimer);
      for (let i = held.length - 1; i >= 0; i -= 1) {
        const item = held[i]!;
        await this.release(item.key, item.token);
      }
    }
  }

  async checkRateLimit(
    scope: string,
    ip: string,
    limit: RateLimitSpec,
  ): Promise<RateLimitDecision> {
    const key = `rl:${scope}:${ip}`;
    const now = Date.now();
    const windowMs = limit.windowSec * 1000;
    const current = this.counters.get(key);
    if (!current || current.resetAt <= now) {
      this.counters.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    current.count += 1;
    if (current.count > limit.max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }
}

/** Minimal Durable Object namespace interface (avoids hard runtime import of cloudflare:workers). */
export interface DurableObjectStubLike {
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

/** LockProvider backed by Cloudflare MutexDurableObject instances (fails closed on DO errors). */
export class DurableObjectLockProvider implements LockProvider {
  constructor(private readonly namespace: DurableObjectNamespaceLike) {}

  private stub(name: string): DurableObjectStubLike {
    return this.namespace.get(this.namespace.idFromName(name));
  }

  async acquire(key: string, ttlMs = DEFAULT_LOCK_TTL_MS): Promise<string> {
    try {
      const effectiveTtl = parseLockTtlMs(ttlMs);
      const maxWaitMs = Math.min(effectiveTtl, MAX_LOCK_WAIT_MS);
      const deadline = Date.now() + maxWaitMs;
      let attempt = 0;
      while (true) {
        const res = await this.stub(key).fetch('https://mutex.internal/acquire', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ttlMs: effectiveTtl }),
        });
        if (res.ok) {
          const body = (await res.json()) as { token: string };
          return body.token;
        }
        if (res.status !== 423) {
          await drainResponse(res);
          throw new ApiError(
            503,
            'LOCK_UNAVAILABLE',
            'Distributed lock service is temporarily unavailable.',
          );
        }
        const body = (await res.json().catch(() => ({}))) as { retryAfterMs?: unknown };
        if (attempt + 1 >= MAX_ACQUIRE_ATTEMPTS || Date.now() >= deadline) {
          throw new ApiError(
            503,
            'LOCK_UNAVAILABLE',
            'Distributed lock service is temporarily unavailable.',
          );
        }
        // Bounded jittered backoff prevents Worker subrequest exhaustion and thundering herds.
        const expDelay = Math.min(20 * 2 ** Math.min(attempt, 6), 1_000);
        const hint =
          typeof body.retryAfterMs === 'number' && Number.isFinite(body.retryAfterMs) && body.retryAfterMs > 0
            ? Math.min(body.retryAfterMs, 1_000)
            : 0;
        const baseDelay = Math.min(Math.max(expDelay, hint), 1_000);
        const jitter = Math.floor(baseDelay * (0.75 + Math.random() * 0.5));
        attempt += 1;
        await new Promise((r) => setTimeout(r, Math.min(jitter, Math.max(1, deadline - Date.now()))));
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        503,
        'LOCK_UNAVAILABLE',
        'Distributed lock service is temporarily unavailable.',
      );
    }
  }

  async renew(key: string, token: string, ttlMs = DEFAULT_LOCK_TTL_MS): Promise<boolean> {
    try {
      const res = await this.stub(key).fetch('https://mutex.internal/renew', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, ttlMs }),
      });
      if (!res.ok) {
        await drainResponse(res);
        return false;
      }
      const body = (await res.json()) as { renewed?: boolean };
      return Boolean(body.renewed);
    } catch {
      return false;
    }
  }

  async release(key: string, token: string): Promise<void> {
    try {
      const res = await this.stub(key).fetch('https://mutex.internal/release', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      await drainResponse(res);
    } catch {
      // Best-effort release: lease expires automatically on TTL.
    }
  }

  async withLocks<T>(
    keys: readonly string[],
    fn: (signal: AbortSignal) => Promise<T>,
    ttlMs = DEFAULT_LOCK_TTL_MS,
  ): Promise<T> {
    const sorted = [...new Set(keys.filter(Boolean))].sort();
    const held: Array<{ key: string; token: string }> = [];
    const effectiveTtl = parseLockTtlMs(ttlMs);
    const controller = new AbortController();
    let disposed = false;
    let renewTimer: ReturnType<typeof setInterval> | undefined;
    try {
      for (const key of sorted) {
        const startedAt = Date.now();
        const token = await this.acquire(key, effectiveTtl);
        held.push({ key, token });
        // Renew earlier locks if waiting on a contended later key consumed >1/3 of TTL.
        if (held.length > 1 && Date.now() - startedAt > effectiveTtl / 3) {
          const results = await Promise.all(
            held.slice(0, -1).map((item) => this.renew(item.key, item.token, effectiveTtl)),
          );
          if (results.some((ok) => !ok)) {
            throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Distributed lock lease expired during acquisition.');
          }
        }
      }
      if (effectiveTtl >= 2000 && held.length > 0) {
        const intervalMs = Math.max(1000, Math.floor(effectiveTtl / 2));
        let renewing = false;
        renewTimer = setInterval(() => {
          if (disposed || renewing || controller.signal.aborted) return;
          renewing = true;
          void (async () => {
            try {
              const results = await Promise.all(
                held.map((item) => this.renew(item.key, item.token, effectiveTtl)),
              );
              if (disposed || controller.signal.aborted) return;
              if (results.some((ok) => !ok)) {
                // One grace retry before aborting on transient renew failure.
                await new Promise((r) => setTimeout(r, 250));
                if (disposed || controller.signal.aborted) return;
                const retryResults = await Promise.all(
                  held.map((item) => this.renew(item.key, item.token, effectiveTtl)),
                );
                if (!disposed && !controller.signal.aborted && retryResults.some((ok) => !ok)) {
                  controller.abort(new ApiError(503, 'LOCK_LOST', 'Distributed lock lease was lost.'));
                  if (renewTimer) clearInterval(renewTimer);
                }
              }
            } finally {
              renewing = false;
            }
          })();
        }, intervalMs);
        renewTimer.unref?.();
      }
      return await fn(controller.signal);
    } finally {
      disposed = true;
      if (renewTimer) clearInterval(renewTimer);
      for (let i = held.length - 1; i >= 0; i -= 1) {
        const item = held[i]!;
        await this.release(item.key, item.token).catch(() => undefined);
      }
    }
  }

  async checkRateLimit(
    scope: string,
    ip: string,
    limit: RateLimitSpec,
  ): Promise<RateLimitDecision> {
    try {
      const res = await this.stub(`rl:${scope}:${ip}`).fetch('https://mutex.internal/ratelimit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(limit),
      });
      if (!res.ok) {
        await drainResponse(res);
        return { allowed: false, retryAfterSec: 1 };
      }
      return (await res.json()) as RateLimitDecision;
    } catch {
      return { allowed: false, retryAfterSec: 1 };
    }
  }
}

interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete?(key: string): Promise<boolean | void>;
  setAlarm?(scheduledTime: number | Date): Promise<void>;
  deleteAlarm?(): Promise<void>;
}

interface DurableObjectStateLike {
  storage?: DurableObjectStorageLike;
}

/**
 * Cloudflare Durable Object class providing single-threaded entity locks
 * (30s lease TTL, persisted in DO storage) and persistent fixed-window rate limiting.
 */
export class MutexDurableObject {
  private holderToken: string | null = null;
  private leaseExpiresAt = 0;
  private loadPromise: Promise<void> | null = null;
  private rlCount = 0;
  private rlResetAt = 0;
  private rlLoadPromise: Promise<void> | null = null;

  constructor(private readonly _state: unknown, private readonly _env: unknown) {}

  private get storage(): DurableObjectStorageLike | undefined {
    return (this._state as DurableObjectStateLike | undefined)?.storage;
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        const stored = await this.storage?.get<{ holderToken: string | null; leaseExpiresAt: number }>('lock');
        if (stored) {
          this.holderToken = stored.holderToken ?? null;
          this.leaseExpiresAt = Number(stored.leaseExpiresAt ?? 0);
        }
      })().catch((err) => {
        this.loadPromise = null;
        throw err;
      });
    }
    return this.loadPromise;
  }

  private ensureRlLoaded(): Promise<void> {
    if (!this.rlLoadPromise) {
      this.rlLoadPromise = (async () => {
        const stored = await this.storage?.get<{ count: number; resetAt: number }>('rl');
        if (stored) {
          const count = Number(stored.count ?? 0);
          const resetAt = Number(stored.resetAt ?? 0);
          this.rlCount = Number.isFinite(count) ? count : 0;
          this.rlResetAt = Number.isFinite(resetAt) ? resetAt : 0;
        }
      })().catch((err) => {
        this.rlLoadPromise = null;
        throw err;
      });
    }
    return this.rlLoadPromise;
  }

  private async persistLock(): Promise<void> {
    await this.storage?.put('lock', {
      holderToken: this.holderToken,
      leaseExpiresAt: this.leaseExpiresAt,
    });
  }

  private async persistRateLimit(): Promise<void> {
    await this.storage?.put('rl', {
      count: this.rlCount,
      resetAt: this.rlResetAt,
    });
  }

  private async scheduleNextAlarm(): Promise<void> {
    const now = Date.now();
    const candidates: number[] = [];
    if (this.holderToken !== null && this.leaseExpiresAt > now) {
      candidates.push(this.leaseExpiresAt);
    }
    if (this.rlResetAt > now) {
      candidates.push(this.rlResetAt);
    }
    if (candidates.length > 0) {
      await this.storage?.setAlarm?.(Math.min(...candidates));
    } else {
      await this.storage?.deleteAlarm?.();
    }
  }

  async alarm(): Promise<void> {
    await this.ensureLoaded();
    await this.ensureRlLoaded();
    const now = Date.now();
    if (this.holderToken !== null && this.leaseExpiresAt <= now) {
      this.holderToken = null;
      this.leaseExpiresAt = 0;
      await this.storage?.delete?.('lock');
    }
    if (this.rlResetAt > 0 && this.rlResetAt <= now) {
      this.rlCount = 0;
      this.rlResetAt = 0;
      await this.storage?.delete?.('rl');
    }
    await this.scheduleNextAlarm();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/acquire' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { ttlMs?: unknown };
      await this.ensureLoaded();
      const now = Date.now();
      const ttlMs = parseLockTtlMs(body.ttlMs);
      if (this.holderToken !== null && this.leaseExpiresAt > now) {
        return new Response(
          JSON.stringify({ locked: true, retryAfterMs: Math.max(20, this.leaseExpiresAt - now) }),
          {
            status: 423,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      const prevToken = this.holderToken;
      const prevExpiresAt = this.leaseExpiresAt;
      const token = randomUUID();
      this.holderToken = token;
      this.leaseExpiresAt = now + ttlMs;
      try {
        await this.persistLock();
      } catch (err) {
        this.holderToken = prevToken;
        this.leaseExpiresAt = prevExpiresAt;
        throw err;
      }
      await this.scheduleNextAlarm();
      return new Response(JSON.stringify({ token }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/renew' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { token?: unknown; ttlMs?: unknown };
      await this.ensureLoaded();
      const now = Date.now();
      const ttlMs = parseLockTtlMs(body.ttlMs);
      if (this.holderToken !== null && body.token === this.holderToken && this.leaseExpiresAt > now) {
        const prevExpiresAt = this.leaseExpiresAt;
        this.leaseExpiresAt = now + ttlMs;
        try {
          await this.persistLock();
        } catch (err) {
          this.leaseExpiresAt = prevExpiresAt;
          throw err;
        }
        await this.scheduleNextAlarm();
        return new Response(JSON.stringify({ renewed: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ renewed: false }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/release' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { token?: unknown };
      await this.ensureLoaded();
      if (this.holderToken !== null && body.token === this.holderToken) {
        const prevToken = this.holderToken;
        const prevExpiresAt = this.leaseExpiresAt;
        this.holderToken = null;
        this.leaseExpiresAt = 0;
        try {
          if (this.storage?.delete) {
            await this.storage.delete('lock');
          } else {
            await this.persistLock();
          }
        } catch (err) {
          this.holderToken = prevToken;
          this.leaseExpiresAt = prevExpiresAt;
          throw err;
        }
        await this.scheduleNextAlarm();
      }
      return new Response(JSON.stringify({ released: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/ratelimit' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Partial<RateLimitSpec>;
      await this.ensureRlLoaded();
      const now = Date.now();
      const rawWin = body.windowSec === undefined ? 60 : Number(body.windowSec);
      const rawMax = body.max === undefined ? 60 : Number(body.max);
      const windowSec = Math.max(1, Number.isFinite(rawWin) ? rawWin : 60);
      const max = Math.max(1, Number.isFinite(rawMax) ? rawMax : 60);
      if (this.rlResetAt > now && this.rlCount >= max) {
        const retryAfterSec = Math.max(1, Math.ceil((this.rlResetAt - now) / 1000));
        return new Response(JSON.stringify({ allowed: false, retryAfterSec }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const prevCount = this.rlCount;
      const prevResetAt = this.rlResetAt;
      if (this.rlResetAt <= now) {
        this.rlCount = 1;
        this.rlResetAt = now + windowSec * 1000;
      } else {
        this.rlCount += 1;
      }
      try {
        await this.persistRateLimit();
        await this.scheduleNextAlarm();
      } catch (err) {
        this.rlCount = prevCount;
        this.rlResetAt = prevResetAt;
        throw err;
      }
      const allowed = this.rlCount <= max;
      const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((this.rlResetAt - now) / 1000));
      return new Response(JSON.stringify({ allowed, retryAfterSec }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  }
}

let activeLockProvider: LockProvider = new LocalAsyncMutex();

export function getLockProvider(): LockProvider {
  return activeLockProvider;
}

export function setLockProvider(provider: LockProvider): void {
  activeLockProvider = provider;
}

export function withEntityLocks<T>(
  keys: readonly string[],
  fn: (signal: AbortSignal) => Promise<T>,
  ttlMs?: number,
): Promise<T> {
  return activeLockProvider.withLocks(keys, fn, ttlMs);
}
