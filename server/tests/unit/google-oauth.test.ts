import type { PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../src/infra/cache.js';
import { describe, expect, it, vi } from 'vitest';
import {
  buildGoogleAuthStart,
  completeGoogleCallback,
  readVerifiedGoogleEmail,
} from '../../src/modules/identity/google-oauth.js';
import { register, type IdentityContext } from '../../src/modules/identity/service.js';

const oauth = { clientId: 'test-google-client-id', clientSecret: 'test-google-secret' };
const tokenCfg = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-platform-test',
  audience: 'edu-platform-test-web',
};
const cookieFlags = { secure: true };

describe('Google OAuth registration verification', () => {
  it('completes OAuth callback and issues a readable HttpOnly verified-email cookie', async () => {
    const start = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example');
    const url = new URL(start.redirectUrl);
    const state = url.searchParams.get('state')!;
    expect(url.searchParams.get('redirect_uri')).toBe('https://fayq.example/api/auth/google/callback');
    expect(start.cookie).toContain('HttpOnly');
    expect(start.cookie).toContain('SameSite=Lax');

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'google-access-token' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ email: 'Student@Gmail.com', email_verified: true }), {
          status: 200,
        }),
      ) as unknown as typeof fetch;

    const cookiePair = start.cookie.split(';')[0]!;
    const done = await completeGoogleCallback(
      oauth,
      tokenCfg,
      cookieFlags,
      { code: 'auth-code-123', state },
      cookiePair,
      mockFetch,
    );
    expect(done.email).toBe('student@gmail.com');
    const verifiedCookiePair = done.cookies[1]!.split(';')[0]!;
    expect(readVerifiedGoogleEmail(tokenCfg, verifiedCookiePair)).toBe('student@gmail.com');
  });

  it('rejects state mismatch and unverified Google emails', async () => {
    const start = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example');
    const cookiePair = start.cookie.split(';')[0]!;

    await expect(
      completeGoogleCallback(oauth, tokenCfg, cookieFlags, { code: 'c', state: 'wrong' }, cookiePair),
    ).rejects.toMatchObject({ status: 400, code: 'GOOGLE_AUTH_INVALID' });

    const state = new URL(start.redirectUrl).searchParams.get('state')!;
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ email: 'a@gmail.com', email_verified: false }), { status: 200 }),
      ) as unknown as typeof fetch;

    await expect(
      completeGoogleCallback(oauth, tokenCfg, cookieFlags, { code: 'c', state }, cookiePair, mockFetch),
    ).rejects.toMatchObject({ status: 400, code: 'GOOGLE_EMAIL_UNVERIFIED' });
  });

  it('enforces verified Google email on register when googleOAuth is configured', async () => {
    const ctx: IdentityContext = {
      prisma: {} as PrismaClient,
      redis: {} as Redis,
      auth: {
        ...tokenCfg,
        googleOAuth: oauth,
        allowedOrigins: ['https://fayq.example'],
        cookieSecure: true,
        argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
      },
    };
    const body = {
      firstName: 'Ahmed',
      lastName: 'Ali',
      email: 'ahmed@gmail.com',
      phone: '01012345678',
      password: 'Password123!',
    };
    await expect(register(ctx, body, 'csrf', null)).rejects.toMatchObject({
      status: 400,
      code: 'GOOGLE_EMAIL_REQUIRED',
    });
    await expect(register(ctx, body, 'csrf', 'other@gmail.com')).rejects.toMatchObject({
      status: 400,
      code: 'GOOGLE_EMAIL_MISMATCH',
    });
  });
});
