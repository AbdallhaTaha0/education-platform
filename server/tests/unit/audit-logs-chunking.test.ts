import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { D1_SAFE_MAX_PARAMS } from '../../src/infra/d1-chunk.js';
import { loadAuditActors } from '../../src/modules/platform-ops/routes.js';

describe('loadAuditActors D1 chunking', () => {
  it('chunks 100 distinct actor IDs within D1_SAFE_MAX_PARAMS and merges all actors', async () => {
    const actorIds = Array.from({ length: 100 }, (_, i) => `actor-${String(i + 1).padStart(3, '0')}`);
    const chunkSizes: number[] = [];

    const prisma = {
      user: {
        findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
          const ids = where.id.in;
          chunkSizes.push(ids.length);
          expect(ids.length).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
          return ids.map((id) => ({
            id,
            displayName: `User ${id}`,
            email: `${id}@fayq.example`,
            role: 'ADMIN',
          }));
        }),
      },
    } as unknown as PrismaClient;

    const map = await loadAuditActors(prisma, actorIds);
    expect(chunkSizes.length).toBeGreaterThan(1);
    expect(chunkSizes.every((size) => size <= D1_SAFE_MAX_PARAMS)).toBe(true);
    expect(chunkSizes.reduce((sum, size) => sum + size, 0)).toBe(100);
    expect(map.size).toBe(100);
    expect(map.get('actor-001')?.displayName).toBe('User actor-001');
    expect(map.get('actor-100')?.displayName).toBe('User actor-100');
  });

  it('returns an empty map without querying when actorIds is empty', async () => {
    const findMany = vi.fn();
    const prisma = { user: { findMany } } as unknown as PrismaClient;
    const map = await loadAuditActors(prisma, []);
    expect(map.size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});
