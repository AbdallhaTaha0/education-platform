import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import { purchaseComprehensiveExam } from '../../src/modules/exams/purchase.js';

setLockProvider(new LocalAsyncMutex());

const STUDENT_ID = 'student-1';

function makeFakePrisma(opts: { failRedemption?: boolean } = {}) {
  const couponUpdateMany = vi.fn(async () => ({ count: 1 }));
  const prisma = {
    comprehensiveExamEntitlement: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        createdAt: new Date('2026-12-30T10:00:00Z'),
      })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    comprehensiveExam: {
      findUnique: vi.fn(async () => ({
        id: 'exam-1',
        status: 'PUBLISHED',
        pricingMode: 'PAID',
        pricePiastres: 10_000,
        grade: null,
        requireGradeMatch: false,
        accessMode: 'OPEN_FOR_GRADE',
        courseLinks: [] as Array<{ courseId: string }>,
        packageLinks: [] as Array<{ packageId: string }>,
      })),
    },
    user: { findUnique: vi.fn(async () => ({ role: 'STUDENT', disabledAt: null })) },
    studentProfile: { findUnique: vi.fn(async () => null) },
    subscription: { findFirst: vi.fn(async () => null) },
    packagePurchase: { findFirst: vi.fn(async () => null) },
    coupon: {
      findUnique: vi.fn(async () => ({
        id: 'coupon-1',
        code: 'FREE100',
        active: true,
        expiresAt: null,
        discountType: 'PERCENT',
        discountValue: 100,
        courseId: null,
        maxRedemptions: 1,
        redeemedCount: 0,
      })),
      updateMany: couponUpdateMany,
    },
    couponRedemption: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async () => {
        if (opts.failRedemption) throw new Error('unique constraint failed');
        return { id: 'redemption-1' };
      }),
    },
    auditEvent: { create: vi.fn(async () => ({ id: 'audit-1' })) },
  };
  return { prisma: prisma as unknown as PrismaClient, couponUpdateMany };
}

describe('exam purchase coupon CAS + redemption atomicity (QA regressions)', () => {
  it('claims the coupon with a CAS bounded by the real maxRedemptions, not a hard-coded ceiling', async () => {
    const { prisma, couponUpdateMany } = makeFakePrisma();
    await purchaseComprehensiveExam(prisma, STUDENT_ID, 'exam-1', {
      idempotencyKey: 'purchase-key-0001',
      couponCode: 'FREE100',
    });
    expect(couponUpdateMany).toHaveBeenCalledTimes(1);
    const claimWhere = (couponUpdateMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    const serialized = JSON.stringify(claimWhere);
    expect(serialized).not.toContain('1000000');
    expect(serialized).toContain('"lt":1');
  });

  it('rolls back coupon + rejects when couponRedemption.create fails (no silent swallow)', async () => {
    const { prisma, couponUpdateMany } = makeFakePrisma({ failRedemption: true });
    await expect(
      purchaseComprehensiveExam(prisma, STUDENT_ID, 'exam-1', {
        idempotencyKey: 'purchase-key-0002',
        couponCode: 'FREE100',
      }),
    ).rejects.toThrow();
    // claim + compensating decrement
    expect(couponUpdateMany).toHaveBeenCalledTimes(2);
  });
});
