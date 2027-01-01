import express, { type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { PrismaClient, User } from '@prisma/client';
import type { PlatformCache as Redis } from '../../src/infra/cache.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalogPublicRouter } from '../../src/modules/catalog/routes/public.js';
import {
  buildGoogleAuthStart,
  completeGoogleCallback,
  GOOGLE_STATE_COOKIE,
  GOOGLE_VERIFIED_COOKIE,
  readGoogleStateIntent,
  readGoogleStateMeta,
  sanitizeGoogleNext,
} from '../../src/modules/identity/google-oauth.js';
import { createAuthRouter } from '../../src/modules/identity/routes.js';
import { loginWithGoogle, type IdentityContext } from '../../src/modules/identity/service.js';
import { ApiError } from '../../src/modules/identity/errors.js';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from '../../src/modules/identity/cookies.js';
import type { CatalogRouteContext } from '../../src/modules/catalog/types.js';

const oauth = { clientId: 'test-google-client-id', clientSecret: 'test-google-secret' };
const tokenCfg = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-platform-test',
  audience: 'edu-platform-test-web',
};
const cookieFlags = { secure: true };

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'student@gmail.com',
    phone: '01012345678',
    displayName: 'Student One',
    passwordHash: 'argon2id-hash',
    mustChangePassword: false,
    passwordChangedAt: null,
    legalConsentAt: new Date('2026-01-01T00:00:00.000Z'),
    disabledAt: null,
    disabledReason: null,
    role: 'STUDENT',
    isSuperAdmin: false,
    adminPreset: null,
    adminTitle: null,
    createdByUserId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeFakeRedis(): Redis {
  return {
    status: 'ready',
    connect: vi.fn(async () => undefined),
    get: vi.fn(async () => null),
    set: vi.fn(async () => 'OK'),
    del: vi.fn(async () => 1),
    checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })),
    hasTombstone: vi.fn(async () => false),
    setTombstone: vi.fn(async () => undefined),
  } as unknown as Redis;
}

function makeIdentityCtx(prisma: PrismaClient, redis: Redis = makeFakeRedis()): IdentityContext {
  return {
    prisma,
    redis,
    auth: {
      ...tokenCfg,
      googleOAuth: oauth,
      allowedOrigins: ['https://fayq.example'],
      cookieSecure: true,
      argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
    },
    clock: () => Date.parse('2026-06-01T12:00:00.000Z'),
  };
}

function makeAuthPrisma(user: User | null) {
  const tx = {
    user: {
      findUnique: vi.fn(async () => (user ? { passwordHash: user.passwordHash } : null)),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: unknown }) => data),
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    refreshToken: {
      create: vi.fn(async ({ data }: { data: unknown }) => data),
    },
  };
  return {
    prisma: {
      user: {
        findUnique: vi.fn(async () => user),
        create: vi.fn(async () => {
          throw new Error('user.create must never be called during Google login');
        }),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient,
    tx,
  };
}

function createTestApp(identity: IdentityContext, catalog?: CatalogRouteContext) {
  const app = express();
  app.set('identity', identity);
  app.use('/api/auth', createAuthRouter(identity));
  if (catalog) {
    app.use('/api/catalog', createCatalogPublicRouter(catalog));
  }
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } });
  });
  return app;
}

function collectCookieStrings(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function hasCookieWithValue(cookies: string[], name: string): boolean {
  return cookies.some((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`) && !c.includes('Max-Age=0'));
}

function mockGoogleFetch(email: string, emailVerified = true) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: 'google-access-token' }), { status: 200 }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ email, email_verified: emailVerified }), { status: 200 }),
    );
}

describe('WP-P2-2: Public course outline (OD-1 = A)', () => {
  it('returns the exact sanitized outline DTO with zero private/media/assessment fields', async () => {
    const findUnique = vi.fn(async () => ({
      status: 'PUBLISHED',
      historical: false,
      deletionRequestedAt: null,
      sections: [
        {
          id: 'sec-1',
          titleAr: 'الوحدة الأولى',
          titleEn: 'Section One',
          lessons: [
            {
              id: 'les-1',
              titleAr: 'الدرس الأول',
              titleEn: 'Lesson One',
              isFreePreview: true,
              media: { durationSeconds: 540 },
              assessments: [{ id: 'a-1' }, { id: 'a-2' }],
            },
            {
              id: 'les-2',
              titleAr: 'الدرس الثاني',
              titleEn: 'Lesson Two',
              isFreePreview: false,
              media: null,
              assessments: [],
            },
          ],
        },
      ],
    }));

    const catalog = { prisma: { course: { findUnique } } } as unknown as CatalogRouteContext;
    const identity = makeIdentityCtx({} as PrismaClient);
    const app = createTestApp(identity, catalog);

    const res = await request(app).get('/api/catalog/courses/  Intro-Python  /outline');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        sections: [
          {
            id: 'sec-1',
            titleAr: 'الوحدة الأولى',
            titleEn: 'Section One',
            lessons: [
              {
                id: 'les-1',
                titleAr: 'الدرس الأول',
                titleEn: 'Lesson One',
                durationSeconds: 540,
                isFreePreview: true,
                quizCount: 2,
              },
              {
                id: 'les-2',
                titleAr: 'الدرس الثاني',
                titleEn: 'Lesson Two',
                durationSeconds: null,
                isFreePreview: false,
                quizCount: 0,
              },
            ],
          },
        ],
      },
    });

    // Strict key assertions: no media, assetId, storageKey, URL, resources, or assessment content.
    const serialized = JSON.stringify(res.body);
    for (const forbidden of [
      'assetId',
      'externalAssetId',
      'storageKey',
      'signedUrl',
      'streamUrl',
      'resources',
      'questions',
      'content',
      'media',
      'assessments',
      'deletionRequestedAt',
      'historical',
    ]) {
      expect(serialized).not.toContain(`"${forbidden}"`);
    }

    const queryArg = (findUnique.mock.calls as unknown as Array<Array<{ where: { slug: string }; select: { sections: { select: { lessons: { select: Record<string, unknown> } } } } }>>)[0]![0]!;
    expect(queryArg.where.slug).toBe('intro-python');
    const lessonSelect = queryArg.select.sections.select.lessons.select;
    // Nested media/assessments are loaded via D1-safe chunkForIn queries (avoiding D1 100-param crash on >98 lessons).
    expect(lessonSelect['media']).toBeUndefined();
    expect(lessonSelect['assessments']).toBeUndefined();
    expect(lessonSelect['resources']).toBeUndefined();
  });

  it.each([
    ['missing', null],
    ['DRAFT', { status: 'DRAFT', historical: false, deletionRequestedAt: null, sections: [] }],
    ['ARCHIVED', { status: 'ARCHIVED', historical: false, deletionRequestedAt: null, sections: [] }],
    ['historical', { status: 'PUBLISHED', historical: true, deletionRequestedAt: null, sections: [] }],
    [
      'deletionRequestedAt',
      { status: 'PUBLISHED', historical: false, deletionRequestedAt: new Date(), sections: [] },
    ],
  ])('returns 404 NOT_FOUND for %s course', async (_label, courseRow) => {
    const findUnique = vi.fn(async () => courseRow);
    const catalog = { prisma: { course: { findUnique } } } as unknown as CatalogRouteContext;
    const identity = makeIdentityCtx({} as PrismaClient);
    const app = createTestApp(identity, catalog);

    const res = await request(app).get('/api/catalog/courses/hidden-course/outline');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('WP-P2-2: Google OAuth login intent (OD-8 = A)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('embeds intent in signed state, defaults legacy state to register, and rejects tampered intent', async () => {
    const loginStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const loginStateCookie = loginStart.cookie.split(';')[0]!;
    expect(readGoogleStateIntent(tokenCfg, loginStateCookie)).toBe('login');

    const loginState = new URL(loginStart.redirectUrl).searchParams.get('state')!;
    const fetchLogin = mockGoogleFetch('Student@Gmail.com', true);
    const loginDone = await completeGoogleCallback(
      oauth,
      tokenCfg,
      cookieFlags,
      { code: 'c1', state: loginState },
      loginStateCookie,
      fetchLogin as unknown as typeof fetch,
    );
    expect(loginDone.intent).toBe('login');
    expect(loginDone.email).toBe('student@gmail.com');

    // Legacy state cookie without intent claim defaults to register.
    const legacyJwt = jwt.sign(
      {
        purpose: 'google-oauth-state',
        state: 'legacy-state-value',
        redirectUri: 'https://fayq.example/api/auth/google/callback',
        codeVerifier: 'a'.repeat(43),
      },
      tokenCfg.secret,
      { algorithm: 'HS256', expiresIn: 600, issuer: tokenCfg.issuer, audience: tokenCfg.audience },
    );
    const fetchLegacy = mockGoogleFetch('legacy@gmail.com', true);
    const legacyDone = await completeGoogleCallback(
      oauth,
      tokenCfg,
      cookieFlags,
      { code: 'c2', state: 'legacy-state-value' },
      `${GOOGLE_STATE_COOKIE}=${encodeURIComponent(legacyJwt)}`,
      fetchLegacy as unknown as typeof fetch,
    );
    expect(legacyDone.intent).toBe('register');

    // Tampered unknown intent is rejected.
    const tamperedJwt = jwt.sign(
      {
        purpose: 'google-oauth-state',
        state: 'tampered-state',
        redirectUri: 'https://fayq.example/api/auth/google/callback',
        codeVerifier: 'b'.repeat(43),
        intent: 'admin',
      },
      tokenCfg.secret,
      { algorithm: 'HS256', expiresIn: 600, issuer: tokenCfg.issuer, audience: tokenCfg.audience },
    );
    await expect(
      completeGoogleCallback(
        oauth,
        tokenCfg,
        cookieFlags,
        { code: 'c3', state: 'tampered-state' },
        `${GOOGLE_STATE_COOKIE}=${encodeURIComponent(tamperedJwt)}`,
      ),
    ).rejects.toMatchObject({ status: 400, code: 'GOOGLE_AUTH_EXPIRED' });
  });

  it('loginWithGoogle handles valid, mustChangePassword, frozen, and unknown accounts without auto-creating', async () => {
    const valid = makeUser();
    const { prisma: validPrisma, tx: validTx } = makeAuthPrisma(valid);
    const validRes = await loginWithGoogle(makeIdentityCtx(validPrisma), 'STUDENT@GMAIL.COM');
    expect(validRes).not.toBeNull();
    expect(validRes!.mustChangePassword).toBe(false);
    expect(validRes!.user.id).toBe('user-1');
    expect(hasCookieWithValue(validRes!.cookies, ACCESS_COOKIE)).toBe(true);
    expect(hasCookieWithValue(validRes!.cookies, REFRESH_COOKIE)).toBe(true);
    expect(hasCookieWithValue(validRes!.cookies, CSRF_COOKIE)).toBe(true);
    expect(validTx.authSession.create).toHaveBeenCalledTimes(1);

    const forced = makeUser({ id: 'user-2', mustChangePassword: true });
    const { prisma: forcedPrisma } = makeAuthPrisma(forced);
    const forcedRes = await loginWithGoogle(makeIdentityCtx(forcedPrisma), forced.email);
    expect(forcedRes!.mustChangePassword).toBe(true);
    expect(forcedRes!.user.mustChangePassword).toBe(true);

    const frozen = makeUser({ id: 'user-3', disabledAt: new Date('2026-05-01T00:00:00.000Z') });
    const { prisma: frozenPrisma, tx: frozenTx } = makeAuthPrisma(frozen);
    await expect(loginWithGoogle(makeIdentityCtx(frozenPrisma), frozen.email)).rejects.toMatchObject({
      status: 403,
      code: 'ACCOUNT_DISABLED',
    });
    expect(frozenTx.authSession.create).not.toHaveBeenCalled();

    const adminUser = makeUser({ id: 'admin-direct', role: 'ADMIN', email: 'admin-direct@gmail.com' });
    const { prisma: adminDirectPrisma, tx: adminDirectTx } = makeAuthPrisma(adminUser);
    await expect(loginWithGoogle(makeIdentityCtx(adminDirectPrisma), adminUser.email)).rejects.toMatchObject({
      status: 403,
      code: 'ADMIN_GOOGLE_LOGIN_DISABLED',
    });
    expect(adminDirectTx.authSession.create).not.toHaveBeenCalled();

    const { prisma: missingPrisma } = makeAuthPrisma(null);
    const missingRes = await loginWithGoogle(makeIdentityCtx(missingPrisma), 'new@gmail.com');
    expect(missingRes).toBeNull();
    expect(missingPrisma.user.create).not.toHaveBeenCalled();
  });

  it('routes /google/start allow-list and /google/callback login intent accurately', async () => {
    const startPrisma = makeAuthPrisma(null).prisma;
    const startApp = createTestApp(makeIdentityCtx(startPrisma));

    const startLogin = await request(startApp)
      .get('/api/auth/google/start?intent=login')
      .set('Host', 'fayq.example')
      .set('X-Forwarded-Proto', 'https');
    expect(startLogin.status).toBe(302);
    const startLoginCookie = collectCookieStrings(startLogin.headers['set-cookie'])[0]!.split(';')[0]!;
    expect(readGoogleStateIntent(tokenCfg, startLoginCookie)).toBe('login');

    const startBogus = await request(startApp)
      .get('/api/auth/google/start?intent=superuser')
      .set('Host', 'fayq.example')
      .set('X-Forwarded-Proto', 'https');
    expect(startBogus.status).toBe(302);
    const startBogusCookie = collectCookieStrings(startBogus.headers['set-cookie'])[0]!.split(';')[0]!;
    expect(readGoogleStateIntent(tokenCfg, startBogusCookie)).toBe('register');

    // Valid student login via callback -> sets session cookies, redirects to /#/account
    const student = makeUser();
    const { prisma: studentPrisma } = makeAuthPrisma(student);
    const studentApp = createTestApp(makeIdentityCtx(studentPrisma));
    const sStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const sState = new URL(sStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch(student.email, true);
    const sCb = await request(studentApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(sState)}`)
      .set('Cookie', sStart.cookie.split(';')[0]!);
    expect(sCb.status).toBe(302);
    expect(sCb.headers['location']).toBe('/#/account');
    const sCookies = collectCookieStrings(sCb.headers['set-cookie']);
    expect(hasCookieWithValue(sCookies, ACCESS_COOKIE)).toBe(true);
    expect(hasCookieWithValue(sCookies, REFRESH_COOKIE)).toBe(true);
    expect(hasCookieWithValue(sCookies, CSRF_COOKIE)).toBe(true);
    expect(hasCookieWithValue(sCookies, GOOGLE_VERIFIED_COOKIE)).toBe(false);

    // Admin Google login is blocked (RISK-02) -> 302 /#/login?google=disabled with ZERO session cookies
    const admin = makeUser({ id: 'admin-1', role: 'ADMIN', email: 'admin@gmail.com' });
    const { prisma: adminPrisma, tx: adminTx } = makeAuthPrisma(admin);
    const adminApp = createTestApp(makeIdentityCtx(adminPrisma));
    const aStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const aState = new URL(aStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch(admin.email, true);
    const aCb = await request(adminApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(aState)}`)
      .set('Cookie', aStart.cookie.split(';')[0]!);
    expect(aCb.status).toBe(302);
    expect(aCb.headers['location']).toBe('/#/login?google=disabled');
    const aCookies = collectCookieStrings(aCb.headers['set-cookie']);
    expect(hasCookieWithValue(aCookies, ACCESS_COOKIE)).toBe(false);
    expect(hasCookieWithValue(aCookies, REFRESH_COOKIE)).toBe(false);
    expect(hasCookieWithValue(aCookies, CSRF_COOKIE)).toBe(false);
    expect(hasCookieWithValue(aCookies, GOOGLE_VERIFIED_COOKIE)).toBe(false);
    expect(adminTx.authSession.create).not.toHaveBeenCalled();

    // mustChangePassword login -> establishes session, redirects to /#/account
    const forced = makeUser({ id: 'forced-1', mustChangePassword: true, email: 'forced@gmail.com' });
    const { prisma: forcedPrisma } = makeAuthPrisma(forced);
    const forcedApp = createTestApp(makeIdentityCtx(forcedPrisma));
    const fStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const fState = new URL(fStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch(forced.email, true);
    const fCb = await request(forcedApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(fState)}`)
      .set('Cookie', fStart.cookie.split(';')[0]!);
    expect(fCb.status).toBe(302);
    expect(fCb.headers['location']).toBe('/#/account');
    expect(hasCookieWithValue(collectCookieStrings(fCb.headers['set-cookie']), ACCESS_COOKIE)).toBe(true);

    // Frozen user login -> 302 /#/login?google=account_disabled with ZERO session cookies
    const frozen = makeUser({ id: 'frozen-1', disabledAt: new Date('2026-05-01T00:00:00.000Z') });
    const { prisma: frozenPrisma } = makeAuthPrisma(frozen);
    const frozenApp = createTestApp(makeIdentityCtx(frozenPrisma));
    const dStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const dState = new URL(dStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch(frozen.email, true);
    const dCb = await request(frozenApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(dState)}`)
      .set('Cookie', dStart.cookie.split(';')[0]!);
    expect(dCb.status).toBe(302);
    expect(dCb.headers['location']).toBe('/#/login?google=account_disabled');
    const dCookies = collectCookieStrings(dCb.headers['set-cookie']);
    expect(hasCookieWithValue(dCookies, ACCESS_COOKIE)).toBe(false);
    expect(hasCookieWithValue(dCookies, REFRESH_COOKIE)).toBe(false);
    expect(hasCookieWithValue(dCookies, CSRF_COOKIE)).toBe(false);
    expect(hasCookieWithValue(dCookies, GOOGLE_VERIFIED_COOKIE)).toBe(false);

    // Unknown user login -> 302 /#/register?google=verified, keeps verified cookie, never auto-creates
    const { prisma: unknownPrisma } = makeAuthPrisma(null);
    const unknownApp = createTestApp(makeIdentityCtx(unknownPrisma));
    const uStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const uState = new URL(uStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch('newuser@gmail.com', true);
    const uCb = await request(unknownApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(uState)}`)
      .set('Cookie', uStart.cookie.split(';')[0]!);
    expect(uCb.status).toBe(302);
    expect(uCb.headers['location']).toBe('/#/register?google=verified');
    const uCookies = collectCookieStrings(uCb.headers['set-cookie']);
    expect(hasCookieWithValue(uCookies, GOOGLE_VERIFIED_COOKIE)).toBe(true);
    expect(hasCookieWithValue(uCookies, ACCESS_COOKIE)).toBe(false);
    expect(hasCookieWithValue(uCookies, REFRESH_COOKIE)).toBe(false);
    expect(unknownPrisma.user.create).not.toHaveBeenCalled();

    // Unverified email on login intent -> 302 /#/login?google=error with ZERO session cookies
    const eStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'login');
    const eState = new URL(eStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch('unverified@gmail.com', false);
    const eCb = await request(unknownApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(eState)}`)
      .set('Cookie', eStart.cookie.split(';')[0]!);
    expect(eCb.status).toBe(302);
    expect(eCb.headers['location']).toBe('/#/login?google=error');
    const eCookies = collectCookieStrings(eCb.headers['set-cookie']);
    expect(hasCookieWithValue(eCookies, ACCESS_COOKIE)).toBe(false);
    expect(hasCookieWithValue(eCookies, REFRESH_COOKIE)).toBe(false);

    // Register intent with already-registered email -> 302 /#/register?google=exists, clears verified cookie, zero session cookies
    const { prisma: regExistingPrisma } = makeAuthPrisma(student);
    const regExistingApp = createTestApp(makeIdentityCtx(regExistingPrisma));
    const reStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'register');
    const reState = new URL(reStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch(student.email, true);
    const reCb = await request(regExistingApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(reState)}`)
      .set('Cookie', reStart.cookie.split(';')[0]!);
    expect(reCb.status).toBe(302);
    expect(reCb.headers['location']).toBe('/#/register?google=exists');
    const reCookies = collectCookieStrings(reCb.headers['set-cookie']);
    expect(hasCookieWithValue(reCookies, GOOGLE_VERIFIED_COOKIE)).toBe(false);
    expect(hasCookieWithValue(reCookies, ACCESS_COOKIE)).toBe(false);
    expect(hasCookieWithValue(reCookies, REFRESH_COOKIE)).toBe(false);
    expect(hasCookieWithValue(reCookies, CSRF_COOKIE)).toBe(false);
    expect(regExistingPrisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: student.email },
      select: { id: true },
    });

    // Register intent with new email -> 302 /#/register?google=verified, keeps verified cookie, zero session cookies
    const { prisma: regNewPrisma } = makeAuthPrisma(null);
    const regNewApp = createTestApp(makeIdentityCtx(regNewPrisma));
    const rnStart = buildGoogleAuthStart(oauth, tokenCfg, cookieFlags, 'https://fayq.example', 'register');
    const rnState = new URL(rnStart.redirectUrl).searchParams.get('state')!;
    mockGoogleFetch('fresh@gmail.com', true);
    const rnCb = await request(regNewApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(rnState)}`)
      .set('Cookie', rnStart.cookie.split(';')[0]!);
    expect(rnCb.status).toBe(302);
    expect(rnCb.headers['location']).toBe('/#/register?google=verified');
    const rnCookies = collectCookieStrings(rnCb.headers['set-cookie']);
    expect(hasCookieWithValue(rnCookies, GOOGLE_VERIFIED_COOKIE)).toBe(true);
    expect(hasCookieWithValue(rnCookies, ACCESS_COOKIE)).toBe(false);
  });

  it('preserves safe next target across Google login and register callbacks and strips unsafe targets', async () => {
    expect(sanitizeGoogleNext('#/package/abc')).toBe('#/package/abc');
    expect(sanitizeGoogleNext('#/wallet/')).toBe('#/wallet');
    expect(sanitizeGoogleNext('#/Wallet//')).toBe('#/wallet');
    expect(sanitizeGoogleNext('#//wallet//recharge//')).toBe('#/wallet/recharge');
    expect(sanitizeGoogleNext('#/learn/Python-101/?lesson=l1')).toBe('#/learn/Python-101?lesson=l1');
    expect(sanitizeGoogleNext('//evil.com')).toBeNull();
    expect(sanitizeGoogleNext('#/admin/summary')).toBeNull();
    expect(sanitizeGoogleNext('#/dashboard\nLocation: evil')).toBeNull();
    expect(sanitizeGoogleNext(`#/package/${'a'.repeat(260)}`)).toBeNull();
    expect(sanitizeGoogleNext(123)).toBeNull();

    const student = makeUser();
    const { prisma: studentPrisma } = makeAuthPrisma(student);
    const studentApp = createTestApp(makeIdentityCtx(studentPrisma));

    // Safe next preserved on login start -> callback success
    const startValid = await request(studentApp)
      .get(`/api/auth/google/start?intent=login&next=${encodeURIComponent('#/package/abc')}`)
      .set('Host', 'fayq.example')
      .set('X-Forwarded-Proto', 'https');
    expect(startValid.status).toBe(302);
    const validCookie = collectCookieStrings(startValid.headers['set-cookie'])[0]!.split(';')[0]!;
    expect(readGoogleStateMeta(tokenCfg, validCookie)).toEqual({
      intent: 'login',
      next: '#/package/abc',
    });
    const validState = new URL(startValid.headers['location']!).searchParams.get('state')!;
    mockGoogleFetch(student.email, true);
    const loginCb = await request(studentApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(validState)}`)
      .set('Cookie', validCookie);
    expect(loginCb.status).toBe(302);
    expect(loginCb.headers['location']).toBe('/#/package/abc');

    // Safe next preserved on register existing-user callback
    const regExistingStart = await request(studentApp)
      .get(`/api/auth/google/start?intent=register&next=${encodeURIComponent('#/package/abc')}`)
      .set('Host', 'fayq.example')
      .set('X-Forwarded-Proto', 'https');
    const regExistingCookie = collectCookieStrings(regExistingStart.headers['set-cookie'])[0]!.split(';')[0]!;
    const regExistingState = new URL(regExistingStart.headers['location']!).searchParams.get('state')!;
    mockGoogleFetch(student.email, true);
    const regExistingCb = await request(studentApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(regExistingState)}`)
      .set('Cookie', regExistingCookie);
    expect(regExistingCb.status).toBe(302);
    expect(regExistingCb.headers['location']).toBe(
      `/#/register?google=exists&next=${encodeURIComponent('#/package/abc')}`,
    );

    // Safe next preserved on register new-user callback
    const { prisma: newPrisma } = makeAuthPrisma(null);
    const newApp = createTestApp(makeIdentityCtx(newPrisma));
    const regNewStart = await request(newApp)
      .get(`/api/auth/google/start?intent=register&next=${encodeURIComponent('#/package/abc')}`)
      .set('Host', 'fayq.example')
      .set('X-Forwarded-Proto', 'https');
    const regNewCookie = collectCookieStrings(regNewStart.headers['set-cookie'])[0]!.split(';')[0]!;
    const regNewState = new URL(regNewStart.headers['location']!).searchParams.get('state')!;
    mockGoogleFetch('brandnew@gmail.com', true);
    const regNewCb = await request(newApp)
      .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(regNewState)}`)
      .set('Cookie', regNewCookie);
    expect(regNewCb.status).toBe(302);
    expect(regNewCb.headers['location']).toBe(
      `/#/register?google=verified&next=${encodeURIComponent('#/package/abc')}`,
    );

    // Unsafe next targets stripped to default /#/account
    for (const unsafeNext of ['//evil.com', '#/admin/summary']) {
      const startUnsafe = await request(studentApp)
        .get(`/api/auth/google/start?intent=login&next=${encodeURIComponent(unsafeNext)}`)
        .set('Host', 'fayq.example')
        .set('X-Forwarded-Proto', 'https');
      const unsafeCookie = collectCookieStrings(startUnsafe.headers['set-cookie'])[0]!.split(';')[0]!;
      expect(readGoogleStateMeta(tokenCfg, unsafeCookie)).toEqual({
        intent: 'login',
        next: null,
      });
      const unsafeState = new URL(startUnsafe.headers['location']!).searchParams.get('state')!;
      mockGoogleFetch(student.email, true);
      const unsafeCb = await request(studentApp)
        .get(`/api/auth/google/callback?code=ok&state=${encodeURIComponent(unsafeState)}`)
        .set('Cookie', unsafeCookie);
      expect(unsafeCb.status).toBe(302);
      expect(unsafeCb.headers['location']).toBe('/#/account');
    }
  });
});
