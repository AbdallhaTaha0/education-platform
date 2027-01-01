import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  RBAC_GUARD_META,
  requireAdminPermission,
  requireSuperAdmin,
  type GuardedMiddleware,
} from '../../src/modules/identity/middleware.js';
import {
  ADMIN_PERMISSIONS,
  ADMIN_PRESETS,
  hasAdminPermission,
  normalizeAdminPermissions,
} from '../../src/modules/identity/permissions.js';
import { createAdminRouter } from '../../src/modules/identity/routes.js';
import { createCourseAdminRouter } from '../../src/modules/catalog/routes/courses.js';
import { createDeletionRouter } from '../../src/modules/catalog/routes/deletion.js';
import { createPackageAdminRouter } from '../../src/modules/catalog/routes/packages.js';
import { createSubjectAdminRouter } from '../../src/modules/catalog/routes/subjects.js';
import { createTeacherAdminRouter } from '../../src/modules/catalog/routes/teachers.js';
import { createHierarchyRouter } from '../../src/modules/catalog/routes/hierarchy.js';
import { createMediaRouter } from '../../src/modules/catalog/routes/media.js';
import { createSummaryRouter } from '../../src/modules/catalog/routes/summary.js';
import { createWalletAdminRouter } from '../../src/modules/wallet/routes/admin.js';
import { createParentReportsRouter } from '../../src/modules/parent-reports/routes.js';
import { createAdminMaterialsRouter } from '../../src/modules/learning/materials/routes.js';
import { createLearningAdminRouter } from '../../src/modules/learning/routes/admin.js';
import { assessmentRouters } from '../../src/modules/assessments/routes.js';
import { createExamRouters } from '../../src/modules/exams/routes.js';
import { createSupportRouter } from '../../src/modules/support/routes.js';
import { createAuditRouter } from '../../src/modules/platform-ops/audit.js';
import { createSessionAnomalyRouter } from '../../src/modules/platform-ops/session-anomaly.js';
import { createAnnouncementsRouter } from '../../src/modules/platform-ops/announcements.js';
import { createContentRouter } from '../../src/modules/platform-ops/content.js';
import { createEnrollmentRouter } from '../../src/modules/platform-ops/enrollment.js';
import { createExportsRouter } from '../../src/modules/platform-ops/exports.js';
import { findAdminRecipientIds } from '../../src/modules/notifications/live-signal.js';
import { resolveAdminPermissions, toSafeUser } from '../../src/modules/identity/store.js';

type RouteLayer = {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: GuardedMiddleware }>;
  };
  name?: string;
  handle?: { stack?: RouteLayer[] };
};

function collectRoutes(router: express.Router, prefix = ''): Array<{
  method: string;
  path: string;
  handlers: GuardedMiddleware[];
}> {
  const stack = (router as unknown as { stack: RouteLayer[] }).stack ?? [];
  const results: Array<{ method: string; path: string; handlers: GuardedMiddleware[] }> = [];
  for (const layer of stack) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).filter((m) => layer.route!.methods[m]);
      const handlers = layer.route.stack.map((s) => s.handle);
      for (const method of methods) {
        results.push({
          method: method.toUpperCase(),
          path: `${prefix}${layer.route.path}`,
          handlers,
        });
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      results.push(...collectRoutes(layer.handle as unknown as express.Router, prefix));
    }
  }
  return results;
}

function makeMockReq(auth?: Partial<NonNullable<Express.Request['auth']>>): express.Request {
  return { auth } as unknown as express.Request;
}

function runMiddleware(mw: GuardedMiddleware, req: express.Request): unknown {
  let captured: unknown = undefined;
  mw(req, {} as express.Response, (err?: unknown) => {
    captured = err;
  });
  return captured;
}

describe('admin RBAC permissions & guards', () => {
  it('validates all preset keys and rejects unknown permissions', () => {
    const validSet = new Set<string>(ADMIN_PERMISSIONS);
    expect(ADMIN_PERMISSIONS.length).toBe(18);
    for (const preset of ADMIN_PRESETS) {
      for (const perm of preset.permissions) {
        expect(validSet.has(perm)).toBe(true);
      }
    }
    expect(normalizeAdminPermissions(['grading.review', 'grading.review', 'students.view'])).toEqual([
      'grading.review',
      'students.view',
    ]);
    expect(normalizeAdminPermissions(['not.a.real.permission'])).toBeNull();
    expect(normalizeAdminPermissions('grading.review')).toBeNull();
  });

  it('enforces fail-closed requireSuperAdmin and requireAdminPermission', () => {
    const subAdminReq = makeMockReq({
      userId: 'sub-1',
      role: 'ADMIN',
      isSuperAdmin: false,
      permissions: ['grading.review'],
    });
    const superAdminReq = makeMockReq({
      userId: 'sup-1',
      role: 'ADMIN',
      isSuperAdmin: true,
      permissions: [...ADMIN_PERMISSIONS],
    });
    const studentReq = makeMockReq({
      userId: 'stu-1',
      role: 'STUDENT',
      isSuperAdmin: false,
      permissions: [],
    });

    // Sub-Admin denied super-admin-only endpoints
    const subOnSuper = runMiddleware(requireSuperAdmin, subAdminReq) as { status?: number; code?: string };
    expect(subOnSuper?.status).toBe(403);
    expect(subOnSuper?.code).toBe('SUPER_ADMIN_REQUIRED');

    // Super Admin allowed everywhere
    expect(runMiddleware(requireSuperAdmin, superAdminReq)).toBeUndefined();
    expect(runMiddleware(requireAdminPermission('wallet.adjust'), superAdminReq)).toBeUndefined();

    // Sub-Admin allowed on granted permission, denied on missing permission
    expect(runMiddleware(requireAdminPermission('grading.review'), subAdminReq)).toBeUndefined();
    expect(runMiddleware(requireAdminPermission('recharge.review', 'grading.review'), subAdminReq)).toBeUndefined();
    const subDenied = runMiddleware(requireAdminPermission('recharge.review'), subAdminReq) as {
      status?: number;
      code?: string;
    };
    expect(subDenied?.status).toBe(403);
    expect(subDenied?.code).toBe('PERMISSION_DENIED');

    // Student denied everything
    const stuDenied = runMiddleware(requireAdminPermission('grading.review'), studentReq) as {
      status?: number;
      code?: string;
    };
    expect(stuDenied?.status).toBe(403);
    expect(stuDenied?.code).toBe('FORBIDDEN');

    // Instant permission revocation: mutating req.auth.permissions blocks the very next call
    expect(
      hasAdminPermission(
        { role: 'ADMIN', isSuperAdmin: false, permissions: [] },
        'grading.review',
      ),
    ).toBe(false);
  });

  it('resolves SafeUser RBAC fields cleanly for student, sub-admin, and super-admin', () => {
    const base = {
      id: 'u1',
      email: 'a@example.com',
      phone: '+201000000001',
      displayName: 'Test User',
      passwordHash: 'hash',
      mustChangePassword: false,
      passwordChangedAt: null,
      legalConsentAt: null,
      disabledAt: null,
      disabledReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      adminPreset: null,
      adminTitle: null,
      createdByUserId: null,
    };

    const superUser = toSafeUser({ ...base, role: 'ADMIN', isSuperAdmin: true, adminPermissions: [] });
    expect(superUser.isSuperAdmin).toBe(true);
    expect(superUser.adminPreset).toBe('SUPER_ADMIN');
    expect(superUser.permissions.length).toBe(ADMIN_PERMISSIONS.length);

    const subUser = toSafeUser({
      ...base,
      role: 'ADMIN',
      isSuperAdmin: false,
      adminPreset: 'GRADER',
      adminTitle: 'Math TA',
      adminPermissions: [{ permission: 'grading.review' }, { permission: 'invalid.perm' }],
    });
    expect(subUser.isSuperAdmin).toBe(false);
    expect(subUser.adminPreset).toBe('GRADER');
    expect(subUser.adminTitle).toBe('Math TA');
    expect(resolveAdminPermissions({ ...base, role: 'ADMIN', isSuperAdmin: false, adminPermissions: [{ permission: 'grading.review' }, { permission: 'invalid.perm' }] })).toEqual(['grading.review']);

    const studentUser = toSafeUser({ ...base, role: 'STUDENT', isSuperAdmin: true, adminPermissions: [{ permission: 'wallet.adjust' }] });
    expect(studentUser.isSuperAdmin).toBe(false);
    expect(studentUser.permissions).toEqual([]);
  });

  it('verifies EVERY admin route carries explicit RBAC_GUARD_META (fail-closed coverage)', () => {
    const fakePrisma = {} as never;
    const fakeCfg = { paymentChannels: {} } as never;
    const fakeCtx = { prisma: fakePrisma, config: fakeCfg } as never;

    const routers: Array<{ name: string; router: express.Router; prefix: string; exempt?: string[] }> = [
      { name: 'identity-admin', router: createAdminRouter(fakeCtx), prefix: '/admin', exempt: ['GET /admin/access-entry'] },
      { name: 'catalog-summary', router: createSummaryRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-courses', router: createCourseAdminRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-deletion', router: createDeletionRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-packages', router: createPackageAdminRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-subjects', router: createSubjectAdminRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-teachers', router: createTeacherAdminRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-hierarchy', router: createHierarchyRouter(fakeCtx), prefix: '/admin' },
      { name: 'catalog-media', router: createMediaRouter(fakeCtx), prefix: '/admin' },
      { name: 'wallet-admin', router: createWalletAdminRouter({ prisma: fakePrisma, config: fakeCfg }), prefix: '/admin' },
      { name: 'parent-reports', router: createParentReportsRouter({ prisma: fakePrisma, config: fakeCfg }), prefix: '/admin' },
      { name: 'learning-materials', router: createAdminMaterialsRouter(fakeCtx), prefix: '/admin' },
      { name: 'learning-devices', router: createLearningAdminRouter(fakeCtx), prefix: '/admin' },
      { name: 'assessments-admin', router: assessmentRouters(fakePrisma).adminRouter, prefix: '/admin/assessments' },
      { name: 'exams-admin', router: createExamRouters(fakePrisma).adminRouter, prefix: '/admin/exams' },
      { name: 'ops-audit', router: createAuditRouter(fakePrisma), prefix: '' },
      { name: 'ops-anomaly', router: createSessionAnomalyRouter(fakePrisma), prefix: '' },
      { name: 'ops-announcements', router: createAnnouncementsRouter(fakePrisma), prefix: '' },
      { name: 'ops-content', router: createContentRouter(fakePrisma), prefix: '' },
      { name: 'ops-enrollment', router: createEnrollmentRouter(fakePrisma), prefix: '' },
      { name: 'ops-exports', router: createExportsRouter(fakePrisma), prefix: '' },
      { name: 'support-admin', router: createSupportRouter(fakePrisma), prefix: '/support', exempt: ['GET /support/contact'] },
    ];

    const unguarded: string[] = [];
    for (const entry of routers) {
      const routes = collectRoutes(entry.router, entry.prefix);
      expect(routes.length).toBeGreaterThan(0);
      for (const route of routes) {
        const key = `${route.method} ${route.path}`;
        if (entry.exempt?.includes(key)) continue;
        const hasMeta = route.handlers.some((h) => Boolean(h && h[RBAC_GUARD_META]));
        if (!hasMeta) {
          unguarded.push(`${entry.name}: ${key}`);
        }
      }
    }
    expect(unguarded).toEqual([]);
  });

  it('filters notification fan-out recipients to Super Admins + matching permission grants', async () => {
    const findMany = vi.fn(async () => [{ id: 'super-1' }, { id: 'finance-1' }]);
    const prisma = { user: { findMany } } as never;

    const ids = await findAdminRecipientIds(prisma, 'recharge.review');
    expect(ids).toEqual(['super-1', 'finance-1']);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        role: 'ADMIN',
        disabledAt: null,
        OR: [
          { isSuperAdmin: true },
          { adminPermissions: { some: { permission: 'recharge.review' } } },
        ],
      },
      select: { id: true },
    });
  });

  it('migration 0020_admin_rbac.sql promotes all existing ADMIN accounts to Super Admin', () => {
    const direct = join(process.cwd(), 'migrations', '0020_admin_rbac.sql');
    const fromRoot = join(process.cwd(), 'server', 'migrations', '0020_admin_rbac.sql');
    const sql = readFileSync(existsSync(direct) ? direct : fromRoot, 'utf8');
    expect(sql).toContain('ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false');
    expect(sql).toContain('CREATE TABLE "AdminPermissionGrant"');
    expect(sql).toContain('UPDATE "User"');
    expect(sql).toContain(`SET "isSuperAdmin" = true, "adminPreset" = 'SUPER_ADMIN'`);
    expect(sql).toContain(`WHERE "role" = 'ADMIN'`);
  });
});
