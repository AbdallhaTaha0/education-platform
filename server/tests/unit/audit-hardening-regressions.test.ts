import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createPublicParentReportRouter, hashParentReportToken } from '../../src/modules/parent-reports/share.js';
import { postgresViewFactsReader } from '../../src/modules/parent-reports/viewFacts.js';
import { confirmPasswordReset, requestPasswordReset } from '../../src/modules/identity/password-recovery.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('Audit hardening regressions', () => {
  it('blocks public parent report links when student account is disabled or anonymized', async () => {
    const rawToken = 'a'.repeat(43);
    const tokenHash = hashParentReportToken(rawToken);
    const prisma = {
      parentReportToken: {
        findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) =>
          where.tokenHash === tokenHash
            ? {
                id: 'tok-1',
                studentId: 'stu-1',
                label: 'Parent link',
                expiresAt: new Date(Date.now() + 86_400_000),
                revokedAt: null,
                student: {
                  displayName: 'Deleted Student',
                  disabledAt: new Date(),
                  studentProfile: { schoolYear: 'FIRST_SECONDARY' },
                },
              }
            : null,
        ),
      },
    } as unknown as PrismaClient;

    const app = express();
    app.set('identity', {
      redis: { checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })) },
    });
    app.use('/api/public', createPublicParentReportRouter(prisma));
    app.use(errorHandler);

    const res = await request(app).get(`/api/public/parent-reports/${rawToken}`);
    expect(res.status).toBe(404);
  });

  it('rejects password reset request and confirmation for disabled accounts', async () => {
    const createToken = vi.fn();
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({
          id: 'stu-disabled',
          email: 'frozen@example.com',
          displayName: 'Frozen Student',
          disabledAt: new Date(),
        })),
      },
      passwordResetToken: {
        create: createToken,
        findUnique: vi.fn(async () => ({
          id: 'prt-1',
          userId: 'stu-disabled',
          usedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          user: {
            id: 'stu-disabled',
            email: 'frozen@example.com',
            displayName: 'Frozen Student',
            disabledAt: new Date(),
          },
        })),
      },
    } as unknown as PrismaClient;
    const redis = {
      checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })),
    };
    const ctx = {
      prisma,
      redis,
      auth: {
        secret: 's'.repeat(32),
        issuer: 'test',
        audience: 'test',
        allowedOrigins: [],
        cookieSecure: false,
        argon2: { memoryCost: 19456, timeCost: 2, parallelism: 1 },
        studentDataKeys: { activeKeyId: 'k1', keys: { k1: Buffer.alloc(32, 1) } },
      },
    } as unknown as Parameters<typeof requestPasswordReset>[0];

    const reqRes = await requestPasswordReset(ctx, { identifier: 'frozen@example.com' }, '127.0.0.1');
    expect(reqRes).toEqual({ ok: true });
    expect(createToken).not.toHaveBeenCalled();

    await expect(
      confirmPasswordReset(
        ctx,
        { token: 'x'.repeat(32), newPassword: 'NewStrongPassword123!' },
        '127.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 400, code: 'RESET_TOKEN_INVALID' });
  });

  it('chunks >80 IDs in viewFacts queries, deduplicates duplicates, and aggregates courseTotals', async () => {
    const queryRaw = vi.fn(async () => []);
    const reader = postgresViewFactsReader({ $queryRaw: queryRaw } as unknown as Parameters<typeof postgresViewFactsReader>[0]);
    const lessonIds = Array.from({ length: 170 }, (_, i) => `lesson-${i}`);

    // Empty arrays short-circuit with zero DB queries
    expect(await reader.courseTotals([], 'course-1')).toEqual(new Map());
    expect(queryRaw).not.toHaveBeenCalled();

    await reader.lessonMediaTotals('stu-1', 'course-1', [...lessonIds, ...lessonIds]);
    expect(queryRaw).toHaveBeenCalledTimes(3); // deduplicated 170 IDs -> ceil(170 / 76) = 3 chunks

    queryRaw.mockClear();
    await reader.sessionsForLessons('stu-1', 'course-1', lessonIds);
    expect(queryRaw).toHaveBeenCalledTimes(3);

    // Verify courseTotals sums views and takes max lastViewedAt across chunks
    const d1 = new Date('2026-12-01T10:00:00.000Z');
    const d2 = new Date('2026-12-05T10:00:00.000Z');
    const aggQuery = vi
      .fn()
      .mockResolvedValueOnce([{ studentId: 's-1', totalViews: 3, lastViewedAt: d1 }])
      .mockResolvedValueOnce([{ studentId: 's-1', totalViews: 4, lastViewedAt: d2 }]);
    const aggReader = postgresViewFactsReader({ $queryRaw: aggQuery } as unknown as Parameters<typeof postgresViewFactsReader>[0]);
    const manyStudents = Array.from({ length: 90 }, (_, i) => `s-${i + 1}`);
    const totals = await aggReader.courseTotals(manyStudents, 'course-1');
    expect(aggQuery).toHaveBeenCalledTimes(2);
    expect(totals.get('s-1')).toEqual({ totalViews: 7, lastViewedAt: d2 });
  });
});
