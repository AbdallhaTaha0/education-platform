import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { CloudflareCache, type KVNamespaceLike, type RateLimiterLike } from '../../src/infra/cache.js';
import { LocalAsyncMutex } from '../../src/infra/locks-do.js';
import { requireAuth, requireSessionCsrf, type GuardDeps } from '../../src/modules/identity/middleware.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';

describe('Cloudflare Option 1 optimizations', () => {
  it('routes rate limits to native Cloudflare binding with 0 LockProvider calls and falls back when unbound', async () => {
    const kv: KVNamespaceLike = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    };
    const lockProvider = new LocalAsyncMutex();
    const lockRlSpy = vi.spyOn(lockProvider, 'checkRateLimit');
    const nativeLogin: RateLimiterLike = {
      limit: vi.fn(async () => ({ success: false })),
    };

    const cache = new CloudflareCache(kv, lockProvider, (scope) =>
      scope === 'login' ? nativeLogin : undefined,
    );

    const denied = await cache.checkRateLimit('login', '1.2.3.4', { windowSec: 60, max: 10 });
    expect(denied).toEqual({ allowed: false, retryAfterSec: 60 });
    expect(nativeLogin.limit).toHaveBeenCalledWith({ key: 'login:1.2.3.4' });
    expect(lockRlSpy).not.toHaveBeenCalled();

    const fallback = await cache.checkRateLimit('register', '1.2.3.4', { windowSec: 300, max: 20 });
    expect(fallback).toEqual({ allowed: true, retryAfterSec: 0 });
    expect(lockRlSpy).toHaveBeenCalledTimes(1);
  });

  it('requireAuth uses hasTombstone (0 KV reads) and passes csrfHash to requireSessionCsrf (0 duplicate D1 reads)', async () => {
    const now = 1_700_000_000_000;
    const authConfig = {
      secret: 'test-secret-key-at-least-32-chars-long',
      issuer: 'test-issuer',
      audience: 'test-audience',
      allowedOrigins: ['https://fayqedu.com'],
    };
    const csrfToken = issueCsrfToken();
    const csrfHash = csrfDigest(csrfToken);
    const { token: accessToken } = signAccessToken(
      { sub: 'user-1', role: 'STUDENT', sid: 'sess-1' },
      authConfig,
      now,
    );

    const kvGet = vi.fn(async () => null);
    const cache = new CloudflareCache(
      { get: kvGet, put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
      new LocalAsyncMutex(),
    );
    const findUnique = vi.fn(async () => ({
      id: 'sess-1',
      revokedAt: null,
      absoluteExpiresAt: new Date(now + 86_400_000),
      csrfHash,
      user: {
        id: 'user-1',
        email: 's@example.com',
        phone: '+201000000000',
        displayName: 'Student',
        role: 'STUDENT',
        createdAt: new Date(now),
      },
    }));

    const deps: GuardDeps = {
      prisma: { authSession: { findUnique } } as unknown as GuardDeps['prisma'],
      redis: cache,
      auth: authConfig,
      clock: () => now,
    };

    const req = {
      headers: { cookie: `edu_access=${accessToken}; edu_csrf=${csrfToken}` },
      get: (name: string) => (name.toLowerCase() === 'x-csrf-token' ? csrfToken : undefined),
      app: { get: () => deps },
    } as unknown as Request;
    const res = {} as Response;

    await new Promise<void>((resolve, reject) => {
      requireAuth(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
    });
    expect(kvGet).not.toHaveBeenCalled();
    expect(findUnique).toHaveBeenCalledTimes(1);

    await new Promise<void>((resolve, reject) => {
      requireSessionCsrf(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
    });
    // Still only 1 authSession query total — requireSessionCsrf reused req.auth.csrfHash.
    expect(findUnique).toHaveBeenCalledTimes(1);
  });
});
