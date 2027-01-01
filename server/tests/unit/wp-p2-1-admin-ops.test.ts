import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createPlatformOpsRouter } from '../../src/modules/platform-ops/routes.js';
import { escapeCsvCell } from '../../src/modules/platform-ops/exports.js';
import { createAdminRouter } from '../../src/modules/identity/routes.js';
import {
  listAdmins,
  readStudentWalletAdmin,
  revokeUserSession,
  setAdminAccountStatus,
  studentDirectory,
} from '../../src/modules/identity/profile.js';
import type { IdentityContext } from '../../src/modules/identity/service.js';
import { assessmentRouters } from '../../src/modules/assessments/routes.js';
import { loadDashboard } from '../../src/modules/learning/dashboard/service.js';
import { resolveCourse } from '../../src/modules/learning/access/service.js';
import { listMySubscriptions } from '../../src/modules/wallet/purchase/service.js';
import { reviewRequestPage } from '../../src/modules/wallet/recharge/queries.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN_2_ID = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
const STUDENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COURSE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SUB_ID = '11111111-1111-4111-8111-111111111111';
const PKG_PURCHASE_ID = '22222222-2222-4222-8222-222222222222';
const COUPON_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SESSION_2_ID = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
const AUDIT_1 = '44444444-4444-4444-8444-444444444444';
const AUDIT_2 = '55555555-5555-4555-8555-555555555555';
const SECRET = 's'.repeat(40);
const ORIGIN = 'http://localhost:8080';
const CSRF = issueCsrfToken();
const CSRF_HASH = csrfDigest(CSRF);

const AUTH = {
  secret: SECRET,
  issuer: 'fayq-test',
  audience: 'fayq-test',
  allowedOrigins: [ORIGIN],
  cookieSecure: false,
  argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
};

function makeAdminApp(prisma: PrismaClient, role: 'ADMIN' | 'STUDENT' = 'ADMIN') {
  const app = express();
  app.use(express.json());
  const cache = new InMemoryCache();
  const ctx: IdentityContext = { prisma, redis: cache, auth: AUTH };
  app.set('identity', ctx);
  app.use(createPlatformOpsRouter({ prisma, storage: null }));
  app.use('/admin', createAdminRouter(ctx));
  const assessments = assessmentRouters(prisma, () => Date.now(), null);
  app.use('/admin/assessments', assessments.adminRouter);
  app.use(errorHandler);

  const userId = role === 'ADMIN' ? ADMIN_ID : STUDENT_ID;
  const { token } = signAccessToken({ sub: userId, role, sid: SESSION_ID }, AUTH);
  const headers = {
    origin: ORIGIN,
    'x-csrf-token': CSRF,
    cookie: `edu_access=${token}; edu_csrf=${CSRF}`,
  };
  return { app, headers, ctx };
}

function makeBasePrisma(overrides: Record<string, unknown> = {}) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const base: Record<string, unknown> = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        role: where.id === ADMIN_ID || where.id === ADMIN_2_ID ? 'ADMIN' : 'STUDENT',
        displayName: where.id === ADMIN_ID ? 'Admin One' : 'Student One',
        email: 'user@fayq.example',
        disabledAt: null,
      })),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    authSession: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        userId: ADMIN_ID,
        csrfHash: CSRF_HASH,
        revokedAt: null,
        absoluteExpiresAt: new Date(Date.now() + 86_400_000),
        user: { id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null, mustChangePassword: false },
      })),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 1),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    refreshToken: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    playbackReference: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return { id: 'audit-1', ...data };
      }),
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(base)),
  };
  for (const [key, val] of Object.entries(overrides)) {
    base[key] = val;
  }
  return { prisma: base as unknown as PrismaClient, auditEvents };
}

describe('WP-P2-1: Owner subscription removal rule & OD-12=A', () => {
  it('revokes a package-derived subscription, sets packageDerived: true, terminates NO_DRM playback, and audits', async () => {
    const subRow = {
      id: SUB_ID,
      studentId: STUDENT_ID,
      courseId: COURSE_ID,
      purchaseId: null,
      packagePurchaseId: PKG_PURCHASE_ID,
      startsAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      revokedAt: null as Date | null,
      revokedByUserId: null as string | null,
      revokedReason: null as string | null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const updateSub = vi.fn(async ({ data }: { data: Partial<typeof subRow> }) => Object.assign(subRow, data));
    const terminatePlayback = vi.fn(async () => ({ count: 1 }));
    const { prisma, auditEvents } = makeBasePrisma({
      subscription: {
        findUnique: vi.fn(async () => ({ ...subRow })),
        findFirst: vi.fn(async () => null),
        update: updateSub,
      },
      playbackReference: { updateMany: terminatePlayback },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .post(`/admin/ops/subscriptions/${SUB_ID}/revoke`)
      .set(headers)
      .send({ reason: 'Chargeback refund requested' });

    expect(res.status).toBe(200);
    expect(res.body.data.packageDerived).toBe(true);
    expect(res.body.data.revokedByUserId).toBe(ADMIN_ID);
    expect(res.body.data.revokedReason).toBe('Chargeback refund requested');
    expect(res.body.data.terminatedPlayback).toBe(1);
    expect(updateSub).toHaveBeenCalledTimes(1);
    expect(terminatePlayback).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { studentId: STUDENT_ID, courseId: COURSE_ID, provider: 'NO_DRM', status: 'ACTIVE' },
      }),
    );
    expect(auditEvents[0]).toMatchObject({
      action: 'ADMIN_SUBSCRIPTION_REVOKED',
      entityType: 'Subscription',
      entityId: SUB_ID,
      metadata: expect.objectContaining({ packageDerived: true }),
    });
  });

  it('allows shortening a package-derived subscription with packageDerived: true warning', async () => {
    const subRow = {
      id: SUB_ID,
      studentId: STUDENT_ID,
      courseId: COURSE_ID,
      purchaseId: null,
      packagePurchaseId: PKG_PURCHASE_ID,
      startsAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      revokedAt: null,
      revokedByUserId: null,
      revokedReason: null,
    };
    const { prisma } = makeBasePrisma({
      subscription: {
        findUnique: vi.fn(async () => ({ ...subRow })),
        findFirst: vi.fn(async () => null),
        update: vi.fn(async ({ data }: { data: { expiresAt: Date | null } }) => ({ ...subRow, expiresAt: data.expiresAt })),
      },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .patch(`/admin/ops/subscriptions/${SUB_ID}`)
      .set(headers)
      .send({ expiresAt: '2026-06-01T00:00:00.000Z', reason: 'Shortened by support' });

    expect(res.status).toBe(200);
    expect(res.body.data.packageDerived).toBe(true);
    expect(res.body.data.expiresAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('filters revokedAt: null across dashboard, entitlement, and wallet subscriptions', async () => {
    const dashSubFind = vi.fn(async () => []);
    const dashPrisma = {
      subscription: { findMany: dashSubFind },
      wallet: { findUnique: vi.fn(async () => ({ balancePiastres: 0 })) },
    } as unknown as PrismaClient;
    const dashboard = await loadDashboard(dashPrisma, STUDENT_ID, Date.now());
    expect(dashboard.active).toEqual([]);
    expect(dashboard.expired).toEqual([]);
    expect(dashSubFind).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: STUDENT_ID, revokedAt: null } }),
    );

    const entitlementSubFind = vi.fn(async () => []);
    const entPrisma = {
      course: {
        findUnique: vi.fn(async () => ({
          id: COURSE_ID,
          slug: 'demo-course',
          titleAr: 'كورس',
          titleEn: 'Course',
          descriptionAr: 'وصف',
          descriptionEn: 'Desc',
          status: 'PUBLISHED',
          deletionRequestedAt: null,
        })),
      },
      subscription: { findMany: entitlementSubFind },
    } as unknown as PrismaClient;
    await expect(
      resolveCourse({ prisma: entPrisma, studentId: STUDENT_ID, courseRef: COURSE_ID, nowMs: Date.now() }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_REQUIRED' });
    expect(entitlementSubFind).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: STUDENT_ID, courseId: COURSE_ID, revokedAt: null } }),
    );

    const walletSubFind = vi.fn(async () => []);
    const walletPrisma = { subscription: { findMany: walletSubFind } } as unknown as PrismaClient;
    await listMySubscriptions(walletPrisma, STUDENT_ID);
    expect(walletSubFind).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: STUDENT_ID, revokedAt: null } }),
    );
  });
});

describe('WP-P2-1: Read-only wallet inspection (OD-2=A)', () => {
  it('returns reconciled read-only wallet, ledger entries, and purchases for a student', async () => {
    const now = new Date('2026-05-01T10:00:00Z');
    const { prisma } = makeBasePrisma({
      wallet: { findUnique: vi.fn(async () => ({ id: 'w-1', balancePiastres: 15000, updatedAt: now })) },
      walletLedgerEntry: {
        aggregate: vi.fn(async () => ({ _sum: { amountPiastres: 15000 } })),
        findMany: vi.fn(async () => [
          { id: 'le-1', amountPiastres: 20000, entryType: 'CREDIT_RECHARGE', refType: 'RECHARGE', refId: 'r-1', createdAt: now },
          { id: 'le-2', amountPiastres: -5000, entryType: 'DEBIT_PURCHASE', refType: 'PURCHASE', refId: 'p-1', createdAt: now },
        ]),
      },
      purchase: {
        findMany: vi.fn(async () => [
          { id: 'p-1', courseId: COURSE_ID, planId: 'plan-1', pricePiastres: 5000, accessMode: 'DURATION', durationDays: 30, accessEndsAt: null, createdAt: now },
        ]),
      },
      packagePurchase: { findMany: vi.fn(async () => []) },
    });
    const { ctx } = makeAdminApp(prisma);
    const result = await readStudentWalletAdmin(ctx, STUDENT_ID);
    expect(result.readOnly).toBe(true);
    expect(result.balancePiastres).toBe(15000);
    expect(result.ledgerBalancePiastres).toBe(15000);
    expect(result.matches).toBe(true);
    expect(result.entries).toHaveLength(2);
    expect(result.purchases).toHaveLength(1);
  });
});

describe('WP-P2-1: Admin lifecycle & last-active-admin guard (OD-10=A)', () => {
  it('blocks freezing and self-freezing the last active ADMIN with 409 LAST_SUPER_ADMIN_PROTECTED / CANNOT_MODIFY_SELF', async () => {
    const { prisma } = makeBasePrisma({
      user: {
        findUnique: vi.fn(async () => ({ id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null })),
        count: vi.fn(async () => 1),
      },
    });
    const { ctx } = makeAdminApp(prisma);
    await expect(
      setAdminAccountStatus(ctx, ADMIN_2_ID, ADMIN_ID, { disabled: true, reason: 'Oops' }),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_SUPER_ADMIN_PROTECTED' });
    await expect(
      setAdminAccountStatus(ctx, ADMIN_ID, ADMIN_ID, { disabled: true }),
    ).rejects.toMatchObject({ status: 409, code: 'CANNOT_MODIFY_SELF' });
  });

  it('blocks revoking the last active session of the last active ADMIN with 409 LAST_SUPER_ADMIN_PROTECTED', async () => {
    const { prisma } = makeBasePrisma({
      user: {
        findUnique: vi.fn(async () => ({ id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null })),
        count: vi.fn(async () => 1),
      },
      authSession: {
        findUnique: vi.fn(async () => ({
          id: SESSION_2_ID,
          userId: ADMIN_ID,
          revokedAt: null,
          absoluteExpiresAt: new Date(Date.now() + 3600_000),
        })),
        count: vi.fn(async () => 1),
      },
    });
    const { ctx } = makeAdminApp(prisma);
    await expect(
      revokeUserSession(ctx, ADMIN_2_ID, ADMIN_ID, SESSION_2_ID),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_SUPER_ADMIN_PROTECTED' });
  });

  it('lists admins with active session metadata only (no secrets)', async () => {
    const now = new Date();
    const { prisma } = makeBasePrisma({
      user: {
        findMany: vi.fn(async () => [
          {
            id: ADMIN_ID,
            displayName: 'Root Admin',
            email: 'root@fayq.example',
            phone: '+201000000001',
            role: 'ADMIN',
            isSuperAdmin: true,
            adminPreset: 'SUPER_ADMIN',
            adminTitle: null,
            createdByUserId: null,
            adminPermissions: [],
            createdAt: now,
            disabledAt: null,
            disabledReason: null,
            sessions: [{ id: SESSION_ID, createdAt: now, lastUsedAt: now, absoluteExpiresAt: now }],
          },
        ]),
      },
    });
    const { ctx } = makeAdminApp(prisma);
    const out = await listAdmins(ctx, {});
    expect(out.users).toHaveLength(1);
    expect(out.users[0]!.activeSessions[0]).toHaveProperty('id', SESSION_ID);
    expect(out.users[0]).not.toHaveProperty('passwordHash');
  });
});

describe('WP-P2-1: Phone search & recharge search expansion', () => {
  it('searches studentDirectory by displayName, email, and phone', async () => {
    const findMany = vi.fn(async () => []);
    const { prisma } = makeBasePrisma({ user: { findMany } });
    const { ctx } = makeAdminApp(prisma);
    await studentDirectory(ctx, { q: '01099' });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { displayName: { contains: '01099' } },
            { email: { contains: '01099' } },
            { phone: { contains: '01099' } },
          ],
        }),
        select: expect.objectContaining({ phone: true }),
      }),
    );
  });

  it('searches recharge requests by senderPhone and student displayName/email', async () => {
    const count = vi.fn(async () => 0);
    const findMany = vi.fn(async () => []);
    const prisma = { rechargeRequest: { count, findMany } } as unknown as PrismaClient;
    await reviewRequestPage(prisma, {}, { page: 1, pageSize: 10, search: '0101234' });
    expect(count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: expect.arrayContaining([
          { senderName: { contains: '0101234' } },
          { senderPhone: { contains: '0101234' } },
          { referenceNorm: { contains: '0101234' } },
          { student: { displayName: { contains: '0101234' } } },
          { student: { email: { contains: '0101234' } } },
        ]),
      }),
    });
  });
});

describe('WP-P2-1: Audit G9 unknown-actor fix, cursor pagination & filters', () => {
  it('never defaults unknown actors to ADMIN and returns nextCursor', async () => {
    const t1 = new Date('2026-05-02T10:00:00Z');
    const t2 = new Date('2026-05-01T10:00:00Z');
    const findMany = vi.fn(async () => [
      { id: AUDIT_1, actorUserId: 'deleted-user-1234', action: 'FOO', entityType: 'Course', entityId: COURSE_ID, metadata: null, createdAt: t1 },
      ...Array.from({ length: 10 }, (_, i) => ({
        id: i === 8 ? AUDIT_2 : `66666666-6666-4666-8666-66666666660${i}`,
        actorUserId: 'system',
        action: 'BAR',
        entityType: 'System',
        entityId: '1',
        metadata: null,
        createdAt: t2,
      })),
    ]);
    const { prisma } = makeBasePrisma({
      auditEvent: {
        findMany,
        findUnique: vi.fn(async () => null),
      },
      user: {
        findUnique: vi.fn(async () => ({ id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null })),
        findMany: vi.fn(async () => []),
      },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .get('/admin/ops/audit-logs?limit=10&entityType=Course&from=2026-05-01&to=2026-05-03')
      .set(headers);

    expect(res.status).toBe(200);
    expect(res.body.data.events).toHaveLength(10);
    expect(res.body.data.events[0].actor.role).toBe('UNKNOWN');
    expect(res.body.data.events[1].actor.role).toBe('SYSTEM');
    expect(res.body.data.nextCursor).toBe(AUDIT_2);
  });
});

describe('WP-P2-1: Coupons edit, delete 409-with-redemptions, and pending reviews pagination', () => {
  it('returns 409 COUPON_HAS_REDEMPTIONS when deleting a redeemed coupon', async () => {
    const { prisma } = makeBasePrisma({
      coupon: {
        findUnique: vi.fn(async () => ({ id: COUPON_ID, code: 'USED20', redeemedCount: 2 })),
        delete: vi.fn(),
      },
      couponRedemption: {
        count: vi.fn(async () => 2),
      },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .delete(`/admin/ops/coupons/${COUPON_ID}`)
      .set(headers);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COUPON_HAS_REDEMPTIONS');
  });

  it('paginates pending-reviews with courseId filter via parseListPage', async () => {
    const count = vi.fn(async () => 25);
    const findMany = vi.fn(async () => []);
    const { prisma } = makeBasePrisma({
      assessmentSubmission: { count, findMany },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .get(`/admin/assessments/pending-reviews?page=2&pageSize=10&courseId=${COURSE_ID}`)
      .set(headers);

    expect(res.status).toBe(200);
    expect(res.body.data.pagination).toEqual({ page: 2, pageSize: 10, total: 25 });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10,
        take: 10,
        where: expect.objectContaining({
          state: 'PENDING_REVIEW',
          assessment: { lesson: { section: { courseId: COURSE_ID } } },
        }),
      }),
    );
  });
});

describe('WP-P2-1: Analytics date range & CSV exports formula-injection escaping', () => {
  it('returns analytics with from/to range, student counts, completion/pass rates, and revokedAt: null filter', async () => {
    const groupBy = vi.fn(async () => []);
    const { prisma } = makeBasePrisma({
      $queryRaw: vi.fn(async () => []),
      subscription: { groupBy },
      rechargeRequest: { count: vi.fn(async () => 0) },
      user: {
        findUnique: vi.fn(async () => ({ id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null })),
        count: vi.fn(async ({ where }: { where?: { createdAt?: unknown } }) => (where?.createdAt ? 4 : 20)),
      },
      lessonProgress: {
        count: vi.fn(async (args?: { where?: { completedAt?: unknown } }) => (args?.where?.completedAt ? 3 : 10)),
      },
      assessmentSubmission: {
        count: vi.fn(async (args?: { where?: { state?: string } }) => (args?.where?.state === 'CORRECT' ? 8 : 2)),
      },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .get('/admin/ops/analytics?from=2026-01-01&to=2026-03-31')
      .set(headers);

    expect(res.status).toBe(200);
    expect(res.body.data.range).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(res.body.data.totalStudents).toBe(20);
    expect(res.body.data.newStudentsInRange).toBe(4);
    expect(res.body.data.lessonCompletionRate).toBe(30);
    expect(res.body.data.assessmentPassRate).toBe(80);
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ revokedAt: null }),
      }),
    );
  });

  it('escapes spreadsheet formula-injection payloads in CSV cells', () => {
    expect(escapeCsvCell('=cmd|\' /C calc\'!A0')).toBe('"\'=cmd|\' /C calc\'!A0"');
    expect(escapeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(escapeCsvCell('-2+3')).toBe('"\'-2+3"');
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');
    expect(escapeCsvCell('\t=1')).toBe('"\'\t=1"');
    expect(escapeCsvCell('\r=1')).toBe('"\'\r=1"');
    expect(escapeCsvCell('Hello "World"')).toBe('"Hello ""World"""');
  });

  it('serves students CSV export with UTF-8 BOM, no-store, and escaped formula cell', async () => {
    const now = new Date('2026-05-01T00:00:00Z');
    const { prisma } = makeBasePrisma({
      user: {
        findUnique: vi.fn(async () => ({ id: ADMIN_ID, role: 'ADMIN', isSuperAdmin: true, disabledAt: null })),
        findMany: vi.fn(async () => [
          {
            id: STUDENT_ID,
            displayName: '=cmd|\' /C calc\'!A0',
            email: 'student@fayq.example',
            phone: '+201001234567',
            disabledAt: null,
            disabledReason: null,
            createdAt: now,
          },
        ]),
      },
    });
    const { app, headers } = makeAdminApp(prisma);

    const res = await request(app)
      .get('/admin/ops/exports/students')
      .set(headers);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain('"\'=cmd|\' /C calc\'!A0"');
    expect(res.text).not.toContain('passwordHash');
  });
});
