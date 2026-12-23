import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { PlatformCache } from '../../src/infra/cache.js';
import type { IdentityContext } from '../../src/modules/identity/service.js';
import { createAdminRouter, sanitizeAdminReturnHash } from '../../src/modules/identity/routes.js';

function createTestApp() {
  const ctx: IdentityContext = {
    prisma: {} as PrismaClient,
    redis: {} as PlatformCache,
    auth: {
      secret: 'test-secret-that-is-long-enough-32',
      issuer: 'edu-platform-test',
      audience: 'edu-platform-test-web',
      allowedOrigins: ['http://localhost:8080'],
      cookieSecure: false,
      argon2: { memoryKb: 8192, timeCost: 2, parallelism: 1 },
    },
  };
  const app = express();
  app.use('/admin', createAdminRouter(ctx));
  return app;
}

describe('sanitizeAdminReturnHash', () => {
  it('accepts valid admin hash and slash paths', () => {
    expect(sanitizeAdminReturnHash('#/admin')).toBe('#/admin');
    expect(sanitizeAdminReturnHash('#/admin/summary')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('#/admin/courses/abc-123')).toBe('#/admin/courses/abc-123');
    expect(sanitizeAdminReturnHash('/admin/packages')).toBe('#/admin/packages');
    expect(sanitizeAdminReturnHash('  #/admin/users  ')).toBe('#/admin/users');
  });

  it('rejects open redirects, traversal, query strings, non-admin routes, and overlong strings', () => {
    expect(sanitizeAdminReturnHash('https://evil.com')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('//evil.com')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('#/admin/../login')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('#/dashboard')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('#/admin/summary?x=1')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash('javascript:alert(1)')).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash(`#/admin/${'a'.repeat(160)}`)).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash(undefined)).toBe('#/admin/summary');
    expect(sanitizeAdminReturnHash(['#/admin/users'])).toBe('#/admin/summary');
  });
});

describe('GET /admin/access-entry', () => {
  it('redirects to default Arabic admin summary with no-store and noindex headers', async () => {
    const res = await request(createTestApp()).get('/admin/access-entry');
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('/ar#/admin/summary');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-robots-tag']).toBe('noindex');
  });

  it('redirects to validated English admin route when lang=en and returnTo is allowlisted', async () => {
    const res = await request(createTestApp()).get(
      '/admin/access-entry?lang=en&returnTo=%23%2Fadmin%2Fpackages',
    );
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('/en#/admin/packages');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-robots-tag']).toBe('noindex');
  });

  it('falls back to #/admin/summary on malicious returnTo values', async () => {
    const res = await request(createTestApp()).get(
      '/admin/access-entry?lang=en&returnTo=https%3A%2F%2Fevil.com',
    );
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('/en#/admin/summary');
  });
});
