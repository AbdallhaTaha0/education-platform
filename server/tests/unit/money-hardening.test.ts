import { describe, expect, it, vi } from 'vitest';
import {
  compensateEntry,
  getOrCreateWallet,
  MAX_WALLET_BALANCE_PIASTRES,
  postEntry,
} from '../../src/modules/wallet/ledger.js';
import { reconcileOrphanWalletEntries } from '../../src/modules/wallet/cleanup/service.js';
import { reviewRecharge, submitRecharge } from '../../src/modules/wallet/recharge/service.js';
import { purchaseCourse } from '../../src/modules/wallet/purchase/service.js';
import { purchasePackage } from '../../src/modules/wallet/purchase/packages.js';
import { reconcileMaterialObjects } from '../../src/modules/learning/materials/service.js';

describe('MONEY hardening regressions', () => {
  it('MONEY-01 & MONEY-16: postEntry rejects 0/non-integer/INT32 overflow and compensateEntry uses stored entry amount', async () => {
    const deleteFn = vi.fn().mockResolvedValue({});
    const tx = {
      walletLedgerEntry: {
        create: vi.fn().mockResolvedValue({ id: 'le1' }),
        delete: deleteFn,
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ id: 'le1', walletId: 'w1', amountPiastres: -5000 }),
      },
      $executeRaw: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1),
    };

    await expect(
      postEntry(tx as never, 'w1', 0, 'CREDIT_RECHARGE', 'RECHARGE', 'r1'),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    await expect(
      postEntry(tx as never, 'w1', 100.5, 'CREDIT_RECHARGE', 'RECHARGE', 'r1'),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    // Overflow (> 2^31 - 1): SQLite affected=0 -> deletes entry + 409 WALLET_BALANCE_LIMIT
    await expect(
      postEntry(tx as never, 'w1', MAX_WALLET_BALANCE_PIASTRES, 'CREDIT_RECHARGE', 'RECHARGE', 'r1'),
    ).rejects.toMatchObject({ status: 409, code: 'WALLET_BALANCE_LIMIT' });
    expect(deleteFn).toHaveBeenCalledTimes(1);

    // compensateEntry restores using persisted -5000 even if caller passes mismatched -1000
    const didComp = await compensateEntry(tx as never, 'w1', -1000, 'PURCHASE', 'p1');
    expect(didComp).toBe(true);
    const sqlArg = tx.$executeRaw.mock.calls[1]?.[0] as { values?: unknown[] };
    expect(sqlArg.values).toContain(-5000);
  });

  it('MONEY-14: getOrCreateWallet recovers from P2002 upsert race', async () => {
    const walletRow = { id: 'w1', userId: 'u1', balancePiastres: 0, updatedAt: new Date() };
    const tx = {
      wallet: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockRejectedValue({ code: 'P2002', message: 'UNIQUE constraint failed' }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(walletRow),
      },
    };
    const res = await getOrCreateWallet(tx as never, 'u1');
    expect(res).toEqual(walletRow);
  });

  it('MONEY-01 janitor: reconcileOrphanWalletEntries skips live purchases via NOT EXISTS and compensates >1h orphan debit', async () => {
    const queryRaw = vi.fn().mockResolvedValue([
      {
        id: 'le-orphan',
        walletId: 'w1',
        amountPiastres: -2500,
        refType: 'PURCHASE',
        refId: 'p-missing',
        userId: 'u1',
      },
    ]);
    const executeRaw = vi.fn().mockResolvedValue(1);
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      $queryRaw: queryRaw,
      walletLedgerEntry: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'le-orphan',
          walletId: 'w1',
          amountPiastres: -2500,
        }),
        deleteMany,
      },
      purchase: { findUnique: vi.fn().mockResolvedValue(null) },
      $executeRaw: executeRaw,
    };

    const summary = await reconcileOrphanWalletEntries(prisma as never, Date.now(), 10);
    expect(summary).toEqual({ examined: 1, compensated: 1 });
    const sqlText = (queryRaw.mock.calls[0]?.[0] as { strings?: string[] })?.strings?.join('') ?? '';
    expect(sqlText).toContain('NOT EXISTS (SELECT 1 FROM "Purchase"');
    expect(sqlText).toContain('NOT EXISTS (SELECT 1 FROM "PackagePurchase"');
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it('MONEY-02: reviewRecharge blocks REJECT when a RECHARGE ledger credit already exists', async () => {
    const reqId = '00000000-0000-4000-8000-000000000010';
    const prisma = {
      rechargeRequest: {
        findUnique: vi.fn().mockResolvedValue({
          id: reqId,
          studentId: 'stu1',
          status: 'PENDING',
          amountPiastres: 5000,
        }),
        updateMany: vi.fn(),
      },
      walletLedgerEntry: {
        findUnique: vi.fn().mockResolvedValue({ id: 'le-existing' }),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };

    await expect(
      reviewRecharge(prisma as never, 'admin1', reqId, {
        decision: 'REJECT',
        reason: 'Invalid receipt',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'RECHARGE_CREDIT_EXISTS' });
    expect(prisma.rechargeRequest.updateMany).not.toHaveBeenCalled();
  });

  it('MONEY-03 & MONEY-05: purchaseCourse blocks deletionRequestedAt !== null and skips refund if purchase survived deleteMany', async () => {
    const planId = '00000000-0000-4000-8000-000000000020';
    const baseTx = {
      subscriptionPlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: planId,
          courseId: 'c1',
          currentPricePiastres: 5000,
          durationDays: 30,
          accessMode: 'DURATION',
          accessEndsAt: null,
          course: {
            id: 'c1',
            slug: 'c1',
            status: 'PUBLISHED',
            deletionRequestedAt: new Date(),
            subjectId: null,
            teacherId: null,
            subject: null,
            teacher: null,
          },
        }),
      },
      purchase: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const prismaDeleting = {
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT' }) },
      packagePurchase: { findUnique: vi.fn().mockResolvedValue(null) },
      purchase: { findUnique: vi.fn().mockResolvedValue(null) },
      subscriptionPlan: { findUnique: vi.fn().mockResolvedValue({ courseId: 'c1' }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(baseTx),
    };
    await expect(
      purchaseCourse(prismaDeleting as never, 'stu1', {
        planId,
        idempotencyKey: 'key-12345678',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    // MONEY-03: if purchase.create succeeded and subscription.create failed, and purchase
    // survived deleteMany, do NOT refund wallet!
    const executeRaw = vi.fn().mockResolvedValue(1);
    const txSurviving = {
      subscriptionPlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: planId,
          courseId: 'c1',
          currentPricePiastres: 5000,
          durationDays: 30,
          accessMode: 'DURATION',
          accessEndsAt: null,
          course: {
            id: 'c1',
            slug: 'c1',
            status: 'PUBLISHED',
            deletionRequestedAt: null,
            subjectId: null,
            teacherId: null,
            subject: null,
            teacher: null,
          },
        }),
      },
      wallet: {
        findUnique: vi.fn().mockResolvedValue({ id: 'w1', balancePiastres: 10000 }),
      },
      packagePurchase: { findUnique: vi.fn().mockResolvedValue(null) },
      subscription: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue(new Error('sub failed')),
      },
      walletLedgerEntry: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'le1' }),
      },
      purchase: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'surviving-purchase' }),
        create: vi.fn().mockResolvedValue({ id: 'surviving-purchase' }),
        deleteMany: vi.fn().mockRejectedValue(new Error('delete failed')),
      },
      $executeRaw: executeRaw,
    };
    const prismaSurviving = {
      packagePurchase: { findUnique: vi.fn().mockResolvedValue(null) },
      purchase: { findUnique: vi.fn().mockResolvedValue(null) },
      subscriptionPlan: { findUnique: vi.fn().mockResolvedValue({ courseId: 'c1' }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(txSurviving),
    };
    await expect(
      purchaseCourse(prismaSurviving as never, 'stu1', {
        planId,
        idempotencyKey: 'key-survive-1234',
      }),
    ).rejects.toThrow('sub failed');
    // Only 1 $executeRaw (the initial debit), NEVER a refund!
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  it('MONEY-15: purchasePackage blocks when student already owns all package courses', async () => {
    const pkgId = '00000000-0000-4000-8000-000000000030';
    const makeCourse = (id: string, teachingMonth: string) => ({
      id,
      slug: id,
      status: 'PUBLISHED',
      historical: false,
      revisionOwnerId: null,
      archivedAt: null,
      deletionRequestedAt: null,
      courseKind: 'MONTHLY_EXPLANATION',
      grade: 'FIRST_SECONDARY',
      academicYear: '2026/2027',
      term: 1,
      teachingMonth,
      titleAr: id,
      titleEn: id,
      subjectId: 's1',
      teacherId: 't1',
      subject: { active: true, nameAr: 's', nameEn: 's' },
      teacher: { active: true, nameAr: 't', nameEn: 't' },
    });
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT', disabledAt: null }) },
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: pkgId,
          status: 'PUBLISHED',
          version: 1,
          pricePiastres: 10000,
          endsAt: new Date(Date.now() + 86_400_000),
          titleAr: 'P',
          titleEn: 'P',
          grade: 'FIRST_SECONDARY',
          subjectId: 's1',
          teacherId: 't1',
          academicYear: '2026/2027',
          term: 1,
          mixedScope: false,
          subject: { id: 's1', slug: 's1', nameAr: 's', nameEn: 's', active: true },
          teacher: { id: 't1', slug: 't1', nameAr: 't', nameEn: 't', bioAr: null, bioEn: null, active: true },
          members: [
            { position: 1, teachingMonth: '2026-10', courseId: 'c1', scopeException: false, course: makeCourse('c1', '2026-10') },
            { position: 2, teachingMonth: '2026-11', courseId: 'c2', scopeException: false, course: makeCourse('c2', '2026-11') },
            { position: 3, teachingMonth: '2026-12', courseId: 'c3', scopeException: false, course: makeCourse('c3', '2026-12') },
          ],
        }),
      },
      wallet: {
        findUnique: vi.fn().mockResolvedValue({ id: 'w1', balancePiastres: 50000 }),
      },
      packagePurchase: { findUnique: vi.fn().mockResolvedValue(null) },
      packagePurchaseItem: { findMany: vi.fn().mockResolvedValue([]) },
      purchase: { findUnique: vi.fn().mockResolvedValue(null) },
      subscription: {
        findMany: vi.fn().mockResolvedValue([{ courseId: 'c1' }, { courseId: 'c2' }, { courseId: 'c3' }]),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };

    await expect(
      purchasePackage(prisma as never, 'stu1', {
        packageId: pkgId,
        expectedVersion: 1,
        idempotencyKey: 'pkg-key-123456',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'ALREADY_SUBSCRIBED' });
  });

  it('MONEY-09 & MONEY-14: reconcileMaterialObjects preserves PENDING RechargeProof and submitRecharge rejects non-string reference', async () => {
    const deleteObject = vi.fn();
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const count = await reconcileMaterialObjects({
      prisma: {
        materialObject: {
          findMany: vi.fn().mockResolvedValue([{ storageKey: 'recharge-proofs/r1', state: 'PENDING' }]),
          updateMany,
        },
        rechargeProof: {
          findFirst: vi.fn().mockResolvedValue({ requestId: 'r1' }),
        },
      } as never,
      storage: { deleteObject } as never,
      now: () => Date.now(),
    });
    expect(count).toBe(0);
    expect(deleteObject).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ state: 'COMMITTED' }) }),
    );

    const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64');
    await expect(
      submitRecharge(
        {} as never,
        [{ channel: 'INSTAPAY', accountLabel: 'fayq', instructionsAr: 'a', instructionsEn: 'b' }],
        'stu1',
        {
          amountPiastres: 5000,
          channel: 'INSTAPAY',
          senderName: 'Ali',
          senderPhone: '01000000001',
          transferDate: '2026-10-01',
          idempotencyKey: 'ref-test-123456',
          proofFilename: 'proof.png',
          proofMime: 'image/png',
          proofBase64: pngB64,
          reference: 12345 as unknown as string,
        },
      ),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });
});
