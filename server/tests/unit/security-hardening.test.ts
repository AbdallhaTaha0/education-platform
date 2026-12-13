import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { sanitizeForLog } from '../../src/logger.js';
import {
  PBKDF2_PRODUCTION_ITERATIONS,
  PRODUCTION_ARGON2,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '../../src/modules/identity/password.js';
import { HTML_CSP, createSeoRouter } from '../../src/modules/seo/router.js';

describe('security hardening regressions', () => {
  it('enforces 100,000 PBKDF2 iterations in production and detects legacy 10,000-iteration hashes', async () => {
    expect(PBKDF2_PRODUCTION_ITERATIONS).toBe(100_000);
    const hash = await hashPassword('CorrectHorseBattery1!', PRODUCTION_ARGON2);
    expect(hash.startsWith('$pbkdf2-sha256$i=100000$')).toBe(true);
    await expect(verifyPassword(hash, 'CorrectHorseBattery1!')).resolves.toBe(true);
    expect(needsPasswordRehash(hash, PRODUCTION_ARGON2)).toBe(false);
    expect(needsPasswordRehash('$pbkdf2-sha256$i=10000$c2FsdA$aGFzaA', PRODUCTION_ARGON2)).toBe(true);
  });

  it('redacts passwords and reset URLs in sanitized log payloads', () => {
    const sanitized = sanitizeForLog({
      password: 'SecretPassword123!',
      temporaryPassword: 'TempPass999!',
      resetUrl: 'https://fayqedu.com/#/reset-password?token=abc123',
      safeField: 'ok',
    }) as Record<string, unknown>;

    expect(sanitized['password']).toBe('[Redacted]');
    expect(sanitized['temporaryPassword']).toBe('[Redacted]');
    expect(sanitized['resetUrl']).toBe('[Redacted]');
    expect(sanitized['safeField']).toBe('ok');
  });

  it('blocks protocol-relative open redirects and emits hardened CSP headers on SEO routes', async () => {
    const app = express();
    const fakePrisma = {
      course: { findMany: async () => [] },
      coursePackage: { findMany: async () => [] },
    } as never;
    app.use(
      '/seo',
      createSeoRouter(
        fakePrisma,
        { origin: 'https://fayqedu.com', indexing: true },
        async () => '<html><head></head><body>ok</body></html>',
      ),
    );
    const rootApp = express();
    rootApp.use(
      createSeoRouter(
        fakePrisma,
        { origin: 'https://fayqedu.com', indexing: true },
        async () => '<html><head></head><body>ok</body></html>',
      ),
    );

    const openRedirectProbe = await request(rootApp).get('//evil.com/');
    expect(openRedirectProbe.status).toBe(404);
    expect(openRedirectProbe.headers['location']).toBeUndefined();

    const encodedProbe = await request(app).get('/seo//evil.com/');
    expect(encodedProbe.headers['location']).not.toMatch(/^\/\//);

    const robotsRes = await request(app).get('/seo/robots.txt');
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers['content-security-policy']).toBe(HTML_CSP);
    expect(robotsRes.headers['content-security-policy']).toContain("default-src 'self'");
    expect(robotsRes.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(robotsRes.headers['x-content-type-options']).toBe('nosniff');
    expect(robotsRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});
