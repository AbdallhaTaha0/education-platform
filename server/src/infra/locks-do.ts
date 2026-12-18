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
  withLocks<T>(keys: readonly string[], fn: () => Promise<T>, ttlMs?: number): Promise<T>;
  checkRateLimit?(scope: string, ip: string, limit: RateLimitSpec): Promise<RateLimitDecision>;
}

const DEFAULT_LOCK_TTL_MS = 30_000;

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
    fn: () => Promise<T>,
    ttlMs = DEFAULT_LOCK_TTL_MS,
  ): Promise<T> {
    const sorted = [...new Set(keys.filter(Boolean))].sort();
    const held: Array<{ key: string; token: string }> = [];
    try {
      for (const key of sorted) {
        const token = await this.acquire(key, ttlMs);
        held.push({ key, token });
      }
      return await fn();
    } finally {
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

const sharedLocalFallback = new LocalAsyncMutex();

/** LockProvider backed by Cloudflare MutexDurableObject instances (fails closed on DO errors). */
export class DurableObjectLockProvider implements LockProvider {
  constructor(private readonly namespace: DurableObjectNamespaceLike) {}

  private stub(name: string): DurableObjectStubLike {
    return this.namespace.get(this.namespace.idFromName(name));
  }

  async acquire(key: string, ttlMs = DEFAULT_LOCK_TTL_MS): Promise<string> {
    try {
      const deadline = Date.now() + ttlMs;
      let attempt = 0;
      while (true) {
        const res = await this.stub(key).fetch('https://mutex.internal/acquire', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ttlMs }),
        });
        if (res.ok) {
          const body = (await res.json()) as { token: string };
          return body.token;
        }
        if (res.status !== 423 || Date.now() >= deadline) {
          throw new ApiError(
            503,
            'LOCK_UNAVAILABLE',
            'Distributed lock service is temporarily unavailable.',
          );
        }
        // Bounded jittered backoff prevents Worker subrequest exhaustion and thundering herds.
        const baseDelay = Math.min(25 * 2 ** Math.min(attempt, 5), 500);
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
      if (!res.ok) return false;
      const body = (await res.json()) as { renewed?: boolean };
      return Boolean(body.renewed);
    } catch {
      return false;
    }
  }

  async release(key: string, token: string): Promise<void> {
    try {
      await this.stub(key).fetch('https://mutex.internal/release', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
    } catch {
      // Best-effort release: lease expires automatically on TTL.
    }
  }

  async withLocks<T>(
    keys: readonly string[],
    fn: (signal?: AbortSignal) => Promise<T>,
    ttlMs = DEFAULT_LOCK_TTL_MS,
  ): Promise<T> {
    const sorted = [...new Set(keys.filter(Boolean))].sort();
    const held: Array<{ key: string; token: string }> = [];
    const controller = new AbortController();
    let renewTimer: ReturnType<typeof setInterval> | null = null;
    try {
      for (const key of sorted) {
        const startedAt = Date.now();
        const token = await this.acquire(key, ttlMs);
        held.push({ key, token });
        // Renew earlier locks if waiting on a contended later key consumed >1/3 of TTL.
        if (held.length > 1 && Date.now() - startedAt > ttlMs / 3) {
          const results = await Promise.all(
            held.slice(0, -1).map((item) => this.renew(item.key, item.token, ttlMs)),
          );
          if (results.some((ok) => !ok)) {
            throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Distributed lock lease expired during acquisition.');
          }
        }
      }
      if (held.length > 0 && ttlMs >= 2000) {
        const renewIntervalMs = Math.max(1000, Math.floor(ttlMs / 2));
        renewTimer = setInterval(() => {
          void Promise.all(held.map((item) => this.renew(item.key, item.token, ttlMs))).then((results) => {
            if (results.some((ok) => !ok)) {
              controller.abort(new ApiError(503, 'LOCK_UNAVAILABLE', 'Distributed lock lease was lost.'));
              if (renewTimer !== null) {
                clearInterval(renewTimer);
                renewTimer = null;
              }
            }
          });
        }, renewIntervalMs);
        if (typeof (renewTimer as { unref?: () => void }).unref === 'function') {
          (renewTimer as { unref: () => void }).unref();
        }
      }
      return await fn(controller.signal);
    } finally {
      if (renewTimer !== null) clearInterval(renewTimer);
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
        return { allowed: false, retryAfterSec: 1 };
      }
      return (await res.json()) as RateLimitDecision;
    } catch {
      return sharedLocalFallback.checkRateLimit(scope, ip, limit);
    }
  }
}

interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

interface DurableObjectStateLike {
  storage?: DurableObjectStorageLike;
}

/**
 * Cloudflare Durable Object class providing single-threaded entity locks
 * (30s lease TTL, persisted in DO storage) and fixed-window rate limiting.
 */
export class MutexDurableObject {
  private holderToken: string | null = null;
  private leaseExpiresAt = 0;
  private loadPromise: Promise<void> | null = null;
  private rlCount = 0;
  private rlResetAt = 0;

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

  private async persistLock(): Promise<void> {
    await this.storage?.put('lock', {
      holderToken: this.holderToken,
      leaseExpiresAt: this.leaseExpiresAt,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/acquire' && request.method === 'POST') {
      await this.ensureLoaded();
      const body = (await request.json().catch(() => ({}))) as { ttlMs?: number };
      const now = Date.now();
      const ttlMs = Math.min(Math.max(Number(body.ttlMs ?? DEFAULT_LOCK_TTL_MS), 1000), 120_000);
      if (this.holderToken !== null && this.leaseExpiresAt > now) {
        return new Response(JSON.stringify({ locked: true }), {
          status: 423,
          headers: { 'content-type': 'application/json' },
        });
      }
      const token = randomUUID();
      this.holderToken = token;
      this.leaseExpiresAt = now + ttlMs;
      await this.persistLock();
      return new Response(JSON.stringify({ token }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/renew' && request.method === 'POST') {
      await this.ensureLoaded();
      const body = (await request.json().catch(() => ({}))) as { token?: string; ttlMs?: number };
      const now = Date.now();
      const ttlMs = Math.min(Math.max(Number(body.ttlMs ?? DEFAULT_LOCK_TTL_MS), 1000), 120_000);
      if (this.holderToken !== null && body.token === this.holderToken && this.leaseExpiresAt > now) {
        this.leaseExpiresAt = now + ttlMs;
        await this.persistLock();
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
      await this.ensureLoaded();
      const body = (await request.json().catch(() => ({}))) as { token?: string };
      if (this.holderToken !== null && body.token === this.holderToken) {
        this.holderToken = null;
        this.leaseExpiresAt = 0;
        await this.persistLock();
      }
      return new Response(JSON.stringify({ released: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/ratelimit' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Partial<RateLimitSpec>;
      const now = Date.now();
      const windowSec = Math.max(1, Number(body.windowSec ?? 60));
      const max = Math.max(1, Number(body.max ?? 60));
      if (this.rlResetAt <= now) {
        this.rlCount = 1;
        this.rlResetAt = now + windowSec * 1000;
        return new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      this.rlCount += 1;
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
  fn: () => Promise<T>,
  ttlMs?: number,
): Promise<T> {
  return activeLockProvider.withLocks(keys, fn, ttlMs);
}
