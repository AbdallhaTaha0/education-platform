/**
 * Logout durability at the service boundary with stubbed persistence:
 * a database revocation failure must propagate (never resolve success),
 * while a credential-less logout performs no database work at all.
 */
import type { PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../src/infra/cache.js';
import { describe, expect, it, vi } from 'vitest';
import { login, logout, type IdentityContext } from '../../src/modules/identity/service.js';
import { hashPassword } from '../../src/modules/identity/password.js';

const auth = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-platform-test',
  audience: 'edu-platform-test-web',
  allowedOrigins: ['http://localhost:8080'],
  cookieSecure: false,
  argon2: { memoryKb: 8192, timeCost: 2, parallelism: 1 },
};

function stubCtx(prisma: unknown): IdentityContext {
  return { prisma: prisma as PrismaClient, redis: {} as Redis, auth };
}

describe('logout durability', () => {
  it('propagates a PostgreSQL revocation failure instead of succeeding', async () => {
    const ctx = stubCtx({
      refreshToken: {
        findUnique: async () => ({ sessionId: 'sess-1' }),
      },
      authSession: {
        updateMany: async () => {
          throw new Error('database unavailable');
        },
      },
    });
    await expect(
      logout(ctx, { refreshSecret: 'presented', accessSessionId: undefined }),
    ).rejects.toThrow('database unavailable');
  });

  it('returns clearing cookies without touching the database when no session is identified', async () => {
    const calls: string[] = [];
    const ctx = stubCtx({
      refreshToken: {
        findUnique: async () => {
          calls.push('findUnique');
          return null;
        },
      },
    });
    const cleared = await logout(ctx, {
      refreshSecret: 'unknown-secret',
      accessSessionId: undefined,
    });
    expect(calls).toEqual(['findUnique']);
    expect(cleared.some((h) => h.startsWith('edu_access=') && h.includes('Max-Age=0'))).toBe(true);
  });

  it('revokes and tombstones prior sessions on a new login (single-session enforcement)', async () => {
    const passwordHash = await hashPassword('CorrectPass123!', auth.argon2);
    const set = vi.fn().mockResolvedValue('OK');
    const authSessionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const refreshTokenUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const authSessionFindMany = vi.fn().mockResolvedValue([{ id: 'old-session-1' }]);
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          email: 'student@example.com',
          phone: '+201001112222',
          displayName: 'Student',
          role: 'STUDENT',
          passwordHash,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        }),
      },
      authSession: {
        create: vi.fn().mockResolvedValue({ id: 'new-session' }),
        findMany: authSessionFindMany,
        updateMany: authSessionUpdateMany,
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({ id: 'rt-new' }),
        updateMany: refreshTokenUpdateMany,
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };
    const ctx: IdentityContext = {
      prisma: prisma as unknown as PrismaClient,
      redis: { set } as unknown as Redis,
      auth,
    };

    const result = await login(ctx, { identifier: 'student@example.com', password: 'CorrectPass123!' }, 'csrf-123');
    expect(result.user.id).toBe('user-1');
    expect(authSessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          revokedAt: null,
          id: expect.objectContaining({ not: expect.any(String) }),
        }),
      }),
    );
    expect(authSessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null, id: { not: expect.any(String) } },
        data: expect.objectContaining({ revokeReason: 'new-login' }),
      }),
    );
    expect(refreshTokenUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sessionId: { in: ['old-session-1'] }, consumed: false },
      }),
    );
    expect(set).toHaveBeenCalledWith('sessrev:old-session-1', '1', 'EX', expect.any(Number));
  });
});
