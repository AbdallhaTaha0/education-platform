import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  checkGradeMismatch,
  loadStudentSchoolYear,
  normalizeGrade,
  toStudentSchoolYear,
} from '../../src/modules/wallet/purchase/grade-match.js';
import { purchaseCourse } from '../../src/modules/wallet/purchase/service.js';
import { purchasePackage } from '../../src/modules/wallet/purchase/packages.js';

vi.mock('../../src/infra/locks-do.js', () => ({
  withEntityLocks: async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) =>
    fn(new AbortController().signal),
}));

vi.mock('../../src/modules/catalog/locks.js', () => ({
  lockCourseRowShared: async () => undefined,
}));

vi.mock('../../src/modules/catalog/packages-hooks.js', () => ({
  fulfillItem: async () => undefined,
}));

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';
const PACKAGE_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const WALLET_ID = '55555555-5555-4555-8555-555555555555';
const SUBJECT_ID = '66666666-6666-4666-8666-666666666666';
const TEACHER_ID = '77777777-7777-4777-8777-777777777777';

function createCoursePurchasePrismaMock(opts: {
  studentSchoolYear: string | null;
  courseGrade: string | null;
}) {
  const walletLedgerCreates: unknown[] = [];
  const purchaseCreates: unknown[] = [];
  const subscriptionCreates: unknown[] = [];
  const couponRedemptionCreates: unknown[] = [];
  const rawExecCalls: unknown[] = [];
  const auditEvents: Array<{ action: string; metadata?: Record<string, unknown> }> = [];
  const now = new Date('2026-10-01T10:00:00.000Z');

  const tx = {
    purchase: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        purchaseCreates.push(data);
        return { ...data, createdAt: now };
      }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    packagePurchase: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    subscriptionPlan: {
      findUnique: vi.fn().mockResolvedValue({
        id: PLAN_ID,
        courseId: COURSE_ID,
        currentPricePiastres: 10000,
        durationDays: 30,
        accessMode: 'DURATION',
        accessEndsAt: null,
        course: {
          id: COURSE_ID,
          slug: 'course-test',
          status: 'PUBLISHED',
          deletionRequestedAt: null,
          grade: opts.courseGrade,
          subjectId: SUBJECT_ID,
          teacherId: TEACHER_ID,
          subject: { nameAr: 'رياضيات', nameEn: 'Math' },
          teacher: { nameAr: 'أحمد', nameEn: 'Ahmed' },
        },
      }),
    },
    studentProfile: {
      findUnique: vi.fn().mockResolvedValue(
        opts.studentSchoolYear === null ? null : { schoolYear: opts.studentSchoolYear },
      ),
    },
    coupon: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'coupon-1',
        code: 'SAVE10',
        active: true,
        discountType: 'PERCENT',
        discountValue: 10,
        courseId: null,
        expiresAt: null,
        maxRedemptions: 100,
        redeemedCount: 0,
      }),
    },
    couponRedemption: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: unknown }) => {
        couponRedemptionCreates.push(data);
        return data;
      }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    wallet: {
      findUnique: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 50000,
        updatedAt: now,
      }),
      upsert: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 50000,
        updatedAt: now,
      }),
      update: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 40000,
        updatedAt: now,
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    walletLedgerEntry: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: unknown }) => {
        walletLedgerCreates.push(data);
        return { id: 'ledger-1', ...(data as Record<string, unknown>) };
      }),
    },
    subscription: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        subscriptionCreates.push(data);
        return {
          id: 'sub-1',
          ...data,
          startsAt: now,
          expiresAt: new Date(now.getTime() + 30 * 86_400_000),
        };
      }),
    },
    auditEvent: {
      create: vi.fn().mockImplementation(async ({ data }: { data: { action: string; metadata?: Record<string, unknown> } }) => {
        auditEvents.push(data);
        return data;
      }),
    },
    $executeRaw: vi.fn().mockImplementation(async (...args: unknown[]) => {
      rawExecCalls.push(args);
      return 1;
    }),
  };

  const prisma = {
    ...tx,
    $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaClient;

  return {
    prisma,
    walletLedgerCreates,
    purchaseCreates,
    subscriptionCreates,
    couponRedemptionCreates,
    rawExecCalls,
    auditEvents,
  };
}

function createPackagePurchasePrismaMock(opts: {
  studentSchoolYear: string | null;
  packageGrade: string;
  legacySlotOverride?: { legacyGrade: string };
  existingIncomplete?: boolean;
}) {
  const walletLedgerCreates: unknown[] = [];
  const couponRedemptionCreates: unknown[] = [];
  const rawExecCalls: unknown[] = [];
  const auditEvents: Array<{ action: string; metadata?: Record<string, unknown> }> = [];
  const now = new Date('2026-10-01T10:00:00.000Z');
  const endsAt = new Date('2027-06-30T21:00:00.000Z');

  const pkgRow = {
    id: PACKAGE_ID,
    titleAr: 'باقة ٣ شهور',
    titleEn: '3-month package',
    descriptionAr: 'وصف',
    descriptionEn: 'Desc',
    pricePiastres: 25000,
    endsAt,
    version: 2,
    status: 'PUBLISHED',
    grade: opts.packageGrade,
    subjectId: SUBJECT_ID,
    teacherId: TEACHER_ID,
    academicYear: '2026/2027',
    term: 1,
    subject: { id: SUBJECT_ID, slug: 'math', nameAr: 'رياضيات', nameEn: 'Math' },
    teacher: { id: TEACHER_ID, slug: 't1', nameAr: 'أحمد', nameEn: 'Ahmed' },
    members: [
      {
        position: 1,
        teachingMonth: '2026-10',
        courseId: null,
        scopeException: Boolean(opts.legacySlotOverride),
        legacyGrade: opts.legacySlotOverride?.legacyGrade ?? null,
        legacySubjectId: opts.legacySlotOverride ? SUBJECT_ID : null,
        legacyTeacherId: opts.legacySlotOverride ? TEACHER_ID : null,
        legacyAcademicYear: opts.legacySlotOverride ? '2026/2027' : null,
        legacyTerm: opts.legacySlotOverride ? 1 : null,
        course: null,
      },
      { position: 2, teachingMonth: '2026-11', courseId: null, scopeException: false, course: null },
      { position: 3, teachingMonth: '2026-12', courseId: null, scopeException: false, course: null },
    ],
  };

  let createdPurchase: Record<string, unknown> | null = opts.existingIncomplete
    ? {
        id: 'existing-incomplete-pkg-purchase',
        studentId: STUDENT_ID,
        packageId: PACKAGE_ID,
        version: 2,
        titleAr: 'باقة ٣ شهور',
        titleEn: '3-month package',
        pricePiastres: 25000,
        endsAt,
        createdAt: now,
        completedAt: null,
        idempotencyKey: 'idem-pkg-resume-1',
      }
    : null;
  const createdItems: Array<Record<string, unknown>> = opts.existingIncomplete
    ? [
        { position: 1, courseId: null, teachingMonth: '2026-10', fulfilledAt: null, skipReason: null },
        { position: 2, courseId: null, teachingMonth: '2026-11', fulfilledAt: null, skipReason: null },
        { position: 3, courseId: null, teachingMonth: '2026-12', fulfilledAt: null, skipReason: null },
      ]
    : [];

  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT', disabledAt: null }),
    },
    studentProfile: {
      findUnique: vi.fn().mockResolvedValue(
        opts.studentSchoolYear === null ? null : { schoolYear: opts.studentSchoolYear },
      ),
    },
    coursePackage: {
      findUnique: vi.fn().mockResolvedValue(pkgRow),
    },
    packagePurchase: {
      findUnique: vi.fn().mockImplementation(async () =>
        createdPurchase ? { ...createdPurchase, items: createdItems, subscriptions: [] } : null,
      ),
      findUniqueOrThrow: vi.fn().mockImplementation(async () => ({
        ...createdPurchase!,
        items: createdItems,
        subscriptions: [],
      })),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        createdPurchase = { ...data, createdAt: now };
        return { ...createdPurchase, items: [], subscriptions: [] };
      }),
      updateMany: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        if (createdPurchase) createdPurchase = { ...createdPurchase, ...data };
        return { count: 1 };
      }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    packagePurchaseItem: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        createdItems.push({ ...data, fulfilledAt: null, skipReason: null });
        return data;
      }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    purchase: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    subscription: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    coupon: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'coupon-pkg-1',
        code: 'BUNDLE10',
        active: true,
        discountType: 'PERCENT',
        discountValue: 10,
        courseId: null,
        expiresAt: null,
        maxRedemptions: 100,
        redeemedCount: 0,
      }),
    },
    couponRedemption: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: unknown }) => {
        couponRedemptionCreates.push(data);
        return data;
      }),
    },
    wallet: {
      findUnique: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 50000,
        updatedAt: now,
      }),
      upsert: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 50000,
        updatedAt: now,
      }),
      update: vi.fn().mockResolvedValue({
        id: WALLET_ID,
        studentId: STUDENT_ID,
        balancePiastres: 25000,
        updatedAt: now,
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    walletLedgerEntry: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: unknown }) => {
        walletLedgerCreates.push(data);
        return { id: 'ledger-pkg-1', ...(data as Record<string, unknown>) };
      }),
    },
    course: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    auditEvent: {
      create: vi.fn().mockImplementation(async ({ data }: { data: { action: string; metadata?: Record<string, unknown> } }) => {
        auditEvents.push(data);
        return data;
      }),
    },
    $executeRaw: vi.fn().mockImplementation(async (...args: unknown[]) => {
      rawExecCalls.push(args);
      return 1;
    }),
  } as unknown as PrismaClient;

  return { prisma, walletLedgerCreates, couponRedemptionCreates, rawExecCalls, auditEvents };
}

describe('grade-match helper', () => {
  it('normalizes both student and catalog grade enums', () => {
    expect(normalizeGrade('SECONDARY_1')).toBe('FIRST_SECONDARY');
    expect(normalizeGrade('FIRST_SECONDARY')).toBe('FIRST_SECONDARY');
    expect(normalizeGrade('SECONDARY_2')).toBe('SECOND_SECONDARY');
    expect(normalizeGrade('SECOND_SECONDARY')).toBe('SECOND_SECONDARY');
    expect(normalizeGrade(null)).toBeNull();
    expect(normalizeGrade('UNKNOWN')).toBeNull();
  });

  it('converts catalog grades to StudentProfile.schoolYear format (M5)', () => {
    expect(toStudentSchoolYear('FIRST_SECONDARY')).toBe('SECONDARY_1');
    expect(toStudentSchoolYear('SECONDARY_1')).toBe('SECONDARY_1');
    expect(toStudentSchoolYear('SECOND_SECONDARY')).toBe('SECONDARY_2');
    expect(toStudentSchoolYear('SECONDARY_2')).toBe('SECONDARY_2');
    expect(toStudentSchoolYear(null)).toBeNull();
    expect(toStudentSchoolYear('INVALID')).toBeNull();
  });

  it('detects cross-grade mismatch in both directions', () => {
    expect(checkGradeMismatch('SECONDARY_1', 'SECOND_SECONDARY')).toEqual({
      mismatch: true,
      studentGrade: 'FIRST_SECONDARY',
      targetGrade: 'SECOND_SECONDARY',
    });
    expect(checkGradeMismatch('SECONDARY_2', 'FIRST_SECONDARY')).toEqual({
      mismatch: true,
      studentGrade: 'SECOND_SECONDARY',
      targetGrade: 'FIRST_SECONDARY',
    });
    expect(checkGradeMismatch('SECONDARY_1', 'FIRST_SECONDARY')).toEqual({ mismatch: false });
    expect(checkGradeMismatch('SECONDARY_2', 'SECOND_SECONDARY')).toEqual({ mismatch: false });
    // H2 pinned fail-open behavior
    expect(checkGradeMismatch(null, 'SECOND_SECONDARY')).toEqual({ mismatch: false });
    expect(checkGradeMismatch('SECONDARY_1', null)).toEqual({ mismatch: false });
  });

  it('safely handles minimal Prisma mocks without studentProfile', async () => {
    await expect(loadStudentSchoolYear({}, STUDENT_ID)).resolves.toBeNull();
  });
});

describe('purchaseCourse grade mismatch guard', () => {
  it('rejects cross-grade purchase (with coupon supplied) without confirmation and performs ZERO writes', async () => {
    const mock = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      courseGrade: 'SECOND_SECONDARY',
    });

    await expect(
      purchaseCourse(mock.prisma, STUDENT_ID, {
        planId: PLAN_ID,
        idempotencyKey: 'idem-cross-grade-block-1',
        couponCode: 'SAVE10',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
      details: {
        studentGrade: 'FIRST_SECONDARY',
        courseGrade: 'SECOND_SECONDARY',
      },
    });
    expect(mock.walletLedgerCreates).toHaveLength(0);
    expect(mock.purchaseCreates).toHaveLength(0);
    expect(mock.subscriptionCreates).toHaveLength(0);
    expect(mock.couponRedemptionCreates).toHaveLength(0);
    expect(mock.rawExecCalls).toHaveLength(0);
  });

  it('rejects explicit confirmGradeMismatch: false on cross-grade purchase with 409', async () => {
    const mock = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      courseGrade: 'SECOND_SECONDARY',
    });

    await expect(
      purchaseCourse(mock.prisma, STUDENT_ID, {
        planId: PLAN_ID,
        idempotencyKey: 'idem-cross-grade-false-1',
        confirmGradeMismatch: false,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
    });
    expect(mock.walletLedgerCreates).toHaveLength(0);
  });

  it.each(['yes', null, 1])('rejects non-boolean confirmGradeMismatch (%p) with 400 VALIDATION_ERROR', async (bad) => {
    const mock = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      courseGrade: 'SECOND_SECONDARY',
    });

    await expect(
      purchaseCourse(mock.prisma, STUDENT_ID, {
        planId: PLAN_ID,
        idempotencyKey: `idem-bad-flag-${String(bad)}`,
        confirmGradeMismatch: bad as unknown as boolean,
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('allows cross-grade purchase when confirmGradeMismatch is true and records audit metadata', async () => {
    const mock = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_2',
      courseGrade: 'FIRST_SECONDARY',
    });

    const receipt = await purchaseCourse(mock.prisma, STUDENT_ID, {
      planId: PLAN_ID,
      idempotencyKey: 'idem-cross-grade-confirm-1',
      confirmGradeMismatch: true,
    });

    expect(receipt.courseId).toBe(COURSE_ID);
    expect(mock.walletLedgerCreates).toHaveLength(1);
    expect(mock.auditEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'COURSE_PURCHASED',
          metadata: expect.objectContaining({
            gradeMismatchConfirmed: true,
            studentGrade: 'SECOND_SECONDARY',
            courseGrade: 'FIRST_SECONDARY',
          }),
        }),
      ]),
    );
  });

  it('allows same-grade purchase without confirmGradeMismatch', async () => {
    const mock = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      courseGrade: 'FIRST_SECONDARY',
    });

    await purchaseCourse(mock.prisma, STUDENT_ID, {
      planId: PLAN_ID,
      idempotencyKey: 'idem-same-grade-1',
    });

    expect(mock.walletLedgerCreates).toHaveLength(1);
    const purchaseAudit = mock.auditEvents.find((e) => e.action === 'COURSE_PURCHASED');
    expect(purchaseAudit?.metadata?.gradeMismatchConfirmed).toBeUndefined();
  });

  it('pins H2 fail-open policy when student schoolYear or course grade is null', async () => {
    const noStudentYear = createCoursePurchasePrismaMock({
      studentSchoolYear: null,
      courseGrade: 'SECOND_SECONDARY',
    });
    await purchaseCourse(noStudentYear.prisma, STUDENT_ID, {
      planId: PLAN_ID,
      idempotencyKey: 'idem-h2-null-student-1',
    });
    expect(noStudentYear.walletLedgerCreates).toHaveLength(1);

    const noCourseGrade = createCoursePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      courseGrade: null,
    });
    await purchaseCourse(noCourseGrade.prisma, STUDENT_ID, {
      planId: PLAN_ID,
      idempotencyKey: 'idem-h2-null-course-1',
    });
    expect(noCourseGrade.walletLedgerCreates).toHaveLength(1);
  });
});

describe('purchasePackage grade mismatch guard', () => {
  it('rejects cross-grade package purchase (with coupon) without confirmation and performs ZERO writes', async () => {
    const mock = createPackagePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      packageGrade: 'SECOND_SECONDARY',
    });

    await expect(
      purchasePackage(mock.prisma, STUDENT_ID, {
        packageId: PACKAGE_ID,
        expectedVersion: 2,
        idempotencyKey: 'idem-pkg-cross-block-1',
        couponCode: 'BUNDLE10',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
      details: {
        studentGrade: 'FIRST_SECONDARY',
        packageGrade: 'SECOND_SECONDARY',
      },
    });
    expect(mock.walletLedgerCreates).toHaveLength(0);
    expect(mock.couponRedemptionCreates).toHaveLength(0);
    expect(mock.rawExecCalls).toHaveLength(0);
  });

  it.each(['yes', null, 1])('rejects non-boolean package confirmGradeMismatch (%p) with 400', async (bad) => {
    const mock = createPackagePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      packageGrade: 'SECOND_SECONDARY',
    });

    await expect(
      purchasePackage(mock.prisma, STUDENT_ID, {
        packageId: PACKAGE_ID,
        expectedVersion: 2,
        idempotencyKey: `idem-pkg-bad-${String(bad)}`,
        confirmGradeMismatch: bad,
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('M1: rejects package when a legacy scopeException slot mismatches student grade', async () => {
    const mock = createPackagePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_1',
      packageGrade: 'FIRST_SECONDARY',
      legacySlotOverride: { legacyGrade: 'SECOND_SECONDARY' },
    });

    await expect(
      purchasePackage(mock.prisma, STUDENT_ID, {
        packageId: PACKAGE_ID,
        expectedVersion: 2,
        idempotencyKey: 'idem-pkg-legacy-block-1',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
      details: {
        studentGrade: 'FIRST_SECONDARY',
        packageGrade: 'SECOND_SECONDARY',
      },
    });
    expect(mock.walletLedgerCreates).toHaveLength(0);
  });

  it('M2: preserves cross-grade audit metadata on crash-resume of incomplete package purchase', async () => {
    const mock = createPackagePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_2',
      packageGrade: 'FIRST_SECONDARY',
      existingIncomplete: true,
    });

    const receipt = await purchasePackage(mock.prisma, STUDENT_ID, {
      packageId: PACKAGE_ID,
      expectedVersion: 2,
      idempotencyKey: 'idem-pkg-resume-1',
      confirmGradeMismatch: true,
    });

    expect(receipt.packageId).toBe(PACKAGE_ID);
    expect(mock.auditEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'PACKAGE_PURCHASED',
          metadata: expect.objectContaining({
            gradeMismatchConfirmed: true,
            studentGrade: 'SECOND_SECONDARY',
            packageGrade: 'FIRST_SECONDARY',
          }),
        }),
      ]),
    );
  });

  it('allows cross-grade package purchase when confirmGradeMismatch is true and records audit metadata', async () => {
    const mock = createPackagePurchasePrismaMock({
      studentSchoolYear: 'SECONDARY_2',
      packageGrade: 'FIRST_SECONDARY',
    });

    const receipt = await purchasePackage(mock.prisma, STUDENT_ID, {
      packageId: PACKAGE_ID,
      expectedVersion: 2,
      idempotencyKey: 'idem-pkg-cross-ok-1',
      confirmGradeMismatch: true,
    });

    expect(receipt.packageId).toBe(PACKAGE_ID);
    expect(mock.walletLedgerCreates).toHaveLength(1);
    expect(mock.auditEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'PACKAGE_PURCHASED',
          metadata: expect.objectContaining({
            gradeMismatchConfirmed: true,
            studentGrade: 'SECOND_SECONDARY',
            packageGrade: 'FIRST_SECONDARY',
          }),
        }),
      ]),
    );
  });
});
