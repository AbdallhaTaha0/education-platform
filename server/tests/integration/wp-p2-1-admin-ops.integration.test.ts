import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { loadConfig, type ServerConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import { hashPassword } from '../../src/modules/identity/password.js';

const ORIGIN = 'http://localhost:8080';

function parseSetCookies(header: string | string[] | undefined): Record<string, string> {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const out: Record<string, string> = {};
  for (const item of list) {
    const pair = item.split(';')[0] ?? '';
    const idx = pair.indexOf('=');
    if (idx > 0) {
      out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return out;
}

describe('WP-P2-1 Admin Ops Integration (SQLite/D1)', () => {
  let tempDir: string;
  let dbPath: string;
  let prisma: PrismaClient;
  let cache: InMemoryCache;
  let config: ServerConfig;
  let app: ReturnType<typeof createApp>;

  let adminId: string;
  let studentId: string;
  let student2Id: string;
  let adminAuth: { cookieHeader: string; csrf: string; user: { id: string } };
  let studentAuth: { cookieHeader: string; csrf: string; user: { id: string } };
  let pkgCourseId: string;
  let pkgSubId: string;
  let directCourseId: string;
  let directLesson1Id: string;
  let directLesson2Id: string;
  let emptyCourseId: string;

  async function loginAs(identifier: string, password: string) {
    const csrfRes = await request(app).get('/auth/csrf').set('Origin', ORIGIN);
    const csrfCookie = parseSetCookies(csrfRes.headers['set-cookie'])['edu_csrf']!;
    const loginRes = await request(app)
      .post('/auth/login')
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', csrfCookie)
      .set('Cookie', `edu_csrf=${encodeURIComponent(csrfCookie)}`)
      .send({ identifier, password });
    expect(loginRes.status).toBe(200);
    const cookies = parseSetCookies(loginRes.headers['set-cookie']);
    const cookieHeader = Object.entries(cookies)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('; ');
    return {
      cookies,
      cookieHeader,
      csrf: cookies['edu_csrf']!,
      user: loginRes.body.data.user as { id: string },
    };
  }

  beforeAll(async () => {
    setLockProvider(new LocalAsyncMutex());
    tempDir = mkdtempSync(join(tmpdir(), 'fayq-wp-p2-1-test-'));
    dbPath = join(tempDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    process.env['DATABASE_URL'] = dbUrl;

    const migrationsDir = resolve(process.cwd(), 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(migrationFiles).toContain('0011_subscription_revocation.sql');
    const prismaCli = resolve(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    for (const file of migrationFiles) {
      const migrationSql = resolve(migrationsDir, file);
      expect(readFileSync(migrationSql, 'utf8').length).toBeGreaterThan(0);
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', migrationSql, '--url', dbUrl],
        { cwd: process.cwd(), stdio: 'pipe' },
      );
    }

    config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: dbUrl,
      REDIS_URL: 'cloudflare://kv',
      AUTH_JWT_SECRET: 'test-secret-at-least-thirty-two-characters-long',
      AUTH_ISSUER: 'fayq-test',
      AUTH_AUDIENCE: 'fayq-test',
      ALLOWED_ORIGINS: ORIGIN,
      COOKIE_SECURE: 'false',
      ARGON2_MEMORY_KB: '1024',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '1',
      PAYMENT_CHANNELS: JSON.stringify([
        {
          channel: 'INSTAPAY',
          accountLabel: 'fayq@instapay',
          instructionsAr: 'تحويل إنستاباي',
          instructionsEn: 'InstaPay transfer',
        },
      ]),
    });

    cache = new InMemoryCache();
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();
    app = createApp({ config, redisClient: cache, prisma });

    // Seed single active ADMIN, primary student, and formula-injection student
    const adminHash = await hashPassword('AdminPass123!', config.argon2);
    const studentHash = await hashPassword('StudentPass123!', config.argon2);
    const admin = await prisma.user.create({
      data: {
        email: 'sole-admin@fayq.test',
        phone: '+201000000101',
        displayName: 'Sole Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
        legalConsentAt: new Date(),
      },
    });
    adminId = admin.id;

    const student = await prisma.user.create({
      data: {
        email: 'student@fayq.test',
        phone: '+201000000102',
        displayName: 'Test Student',
        passwordHash: studentHash,
        role: 'STUDENT',
        legalConsentAt: new Date(),
        wallet: { create: { balancePiastres: 15000 } },
      },
      include: { wallet: true },
    });
    studentId = student.id;

    const student2 = await prisma.user.create({
      data: {
        email: 'formula@fayq.test',
        phone: '+201000000103',
        displayName: '=CMD|\' /C calc\'!A0',
        passwordHash: studentHash,
        role: 'STUDENT',
        legalConsentAt: new Date(),
        wallet: { create: { balancePiastres: 0 } },
      },
    });
    student2Id = student2.id;

    // Seed wallet ledger entries matching balance (25000 - 10000 = 15000)
    await prisma.walletLedgerEntry.createMany({
      data: [
        {
          walletId: student.wallet!.id,
          amountPiastres: 25000,
          entryType: 'CREDIT_RECHARGE',
          refType: 'RECHARGE',
          refId: randomUUID(),
        },
        {
          walletId: student.wallet!.id,
          amountPiastres: -10000,
          entryType: 'DEBIT_PURCHASE',
          refType: 'PURCHASE',
          refId: randomUUID(),
        },
      ],
    });

    // Seed 3 published courses:
    // 1) pkgCourse (for package-derived subscription revocation)
    // 2) directCourse with 2 lessons (for completion rate)
    // 3) emptyCourse with 0 lessons (safe division / not falsely completed)
    const now = new Date();
    const pkgCourse = await prisma.course.create({
      data: {
        slug: 'pkg-course',
        titleAr: 'كورس باقة',
        titleEn: 'Package Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Description',
        status: 'PUBLISHED',
        publishedAt: now,
        plans: {
          create: { currentPricePiastres: 10000, durationDays: 30, accessMode: 'DURATION' },
        },
      },
      include: { plans: true },
    });
    pkgCourseId = pkgCourse.id;

    const directCourse = await prisma.course.create({
      data: {
        slug: 'direct-course',
        titleAr: 'كورس مباشر',
        titleEn: 'Direct Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Description',
        status: 'PUBLISHED',
        publishedAt: now,
        plans: {
          create: { currentPricePiastres: 10000, durationDays: 30, accessMode: 'DURATION' },
        },
        sections: {
          create: {
            titleAr: 'القسم الأول',
            titleEn: 'Section 1',
            position: 1,
            lessons: {
              create: [
                { titleAr: 'درس 1', titleEn: 'Lesson 1', position: 1 },
                { titleAr: 'درس 2', titleEn: 'Lesson 2', position: 2 },
              ],
            },
          },
        },
      },
      include: { plans: true, sections: { include: { lessons: true } } },
    });
    directCourseId = directCourse.id;
    const sortedLessons = [...directCourse.sections[0]!.lessons].sort((a, b) => a.position - b.position);
    directLesson1Id = sortedLessons[0]!.id;
    directLesson2Id = sortedLessons[1]!.id;

    const emptyCourse = await prisma.course.create({
      data: {
        slug: 'empty-course',
        titleAr: 'كورس فارغ',
        titleEn: 'Empty Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Description',
        status: 'PUBLISHED',
        publishedAt: now,
      },
    });
    emptyCourseId = emptyCourse.id;

    // Seed a purchase on directCourse
    const directPurchase = await prisma.purchase.create({
      data: {
        studentId,
        planId: directCourse.plans[0]!.id,
        courseId: directCourseId,
        pricePiastres: 10000,
        durationDays: 30,
        accessMode: 'DURATION',
        idempotencyKey: randomUUID(),
      },
    });

    // Seed a package purchase + package-derived subscription on pkgCourse
    const pkg = await prisma.coursePackage.create({
      data: {
        titleAr: 'باقة تجريبية',
        titleEn: 'Test Package',
        descriptionAr: 'وصف',
        descriptionEn: 'Description',
        pricePiastres: 10000,
        endsAt: new Date(Date.now() + 90 * 86_400_000),
        status: 'PUBLISHED',
      },
    });
    const pkgPurchase = await prisma.packagePurchase.create({
      data: {
        studentId,
        packageId: pkg.id,
        version: pkg.version,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: 10000,
        endsAt: pkg.endsAt,
        idempotencyKey: randomUUID(),
      },
    });

    const pkgSub = await prisma.subscription.create({
      data: {
        studentId,
        courseId: pkgCourseId,
        packagePurchaseId: pkgPurchase.id,
        startsAt: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 60 * 86_400_000),
      },
    });
    pkgSubId = pkgSub.id;

    // Seed active subscriptions for completion analytics:
    // - student completed both lessons in directCourse (1 completed)
    // - student2 enrolled in directCourse with 0 lessons completed (incomplete)
    // - student2 enrolled in emptyCourse with 0 lessons total (incomplete, no div-by-zero)
    await prisma.subscription.createMany({
      data: [
        {
          studentId,
          courseId: directCourseId,
          purchaseId: directPurchase.id,
          startsAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 60 * 86_400_000),
        },
        {
          studentId: student2Id,
          courseId: directCourseId,
          startsAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 60 * 86_400_000),
        },
        {
          studentId: student2Id,
          courseId: emptyCourseId,
          startsAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 60 * 86_400_000),
        },
      ],
    });

    await prisma.lessonProgress.createMany({
      data: [
        {
          studentId,
          lessonId: directLesson1Id,
          courseId: directCourseId,
          positionSeconds: 100,
          completedAt: new Date(),
        },
        {
          studentId,
          lessonId: directLesson2Id,
          courseId: directCourseId,
          positionSeconds: 100,
          completedAt: new Date(),
        },
      ],
    });

    adminAuth = await loginAs('sole-admin@fayq.test', 'AdminPass123!');
    studentAuth = await loginAs('student@fayq.test', 'StudentPass123!');
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    cache?.disconnect();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('revokes a package-derived subscription, hides it from student views, keeps admin history with packageDerived, and avoids double-audit on concurrent revokes', async () => {
    // Confirm visible before revocation
    const beforeDash = await request(app).get('/learning/dashboard').set('Cookie', studentAuth.cookieHeader);
    expect(beforeDash.status).toBe(200);
    expect(beforeDash.body.data.active.some((c: { courseId: string }) => c.courseId === pkgCourseId)).toBe(true);

    const beforeSubs = await request(app).get('/wallet/subscriptions').set('Cookie', studentAuth.cookieHeader);
    expect(beforeSubs.status).toBe(200);
    expect(beforeSubs.body.data.subscriptions.some((s: { courseId: string }) => s.courseId === pkgCourseId)).toBe(true);

    // Fire two concurrent revoke requests
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/admin/ops/subscriptions/${pkgSubId}/revoke`)
        .set('Origin', ORIGIN)
        .set('X-CSRF-Token', adminAuth.csrf)
        .set('Cookie', adminAuth.cookieHeader)
        .send({ reason: 'Support revocation' }),
      request(app)
        .post(`/admin/ops/subscriptions/${pkgSubId}/revoke`)
        .set('Origin', ORIGIN)
        .set('X-CSRF-Token', adminAuth.csrf)
        .set('Cookie', adminAuth.cookieHeader)
        .send({ reason: 'Support revocation' }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const alreadyFlags = [r1.body.data.alreadyRevoked, r2.body.data.alreadyRevoked].sort();
    expect(alreadyFlags).toEqual([false, true]);
    expect(r1.body.data.packageDerived).toBe(true);
    expect(r2.body.data.packageDerived).toBe(true);

    // Hidden from student dashboard and wallet subscriptions
    const afterDash = await request(app).get('/learning/dashboard').set('Cookie', studentAuth.cookieHeader);
    expect(afterDash.status).toBe(200);
    expect(afterDash.body.data.active.some((c: { courseId: string }) => c.courseId === pkgCourseId)).toBe(false);
    expect(afterDash.body.data.expired.some((c: { courseId: string }) => c.courseId === pkgCourseId)).toBe(false);

    const afterSubs = await request(app).get('/wallet/subscriptions').set('Cookie', studentAuth.cookieHeader);
    expect(afterSubs.status).toBe(200);
    expect(afterSubs.body.data.subscriptions.some((s: { courseId: string }) => s.courseId === pkgCourseId)).toBe(false);

    // Preserved in admin subscription history with packageDerived flag
    const adminHistory = await request(app)
      .get(`/admin/ops/students/${studentId}/subscriptions`)
      .set('Cookie', adminAuth.cookieHeader);
    expect(adminHistory.status).toBe(200);
    const revokedRow = adminHistory.body.data.subscriptions.find((s: { id: string }) => s.id === pkgSubId);
    expect(revokedRow).toBeDefined();
    expect(revokedRow.state).toBe('REVOKED');
    expect(revokedRow.packageDerived).toBe(true);
    expect(revokedRow.revokedReason).toBe('Support revocation');

    // Only one audit event emitted across the two concurrent revokes
    const revokeAudits = await prisma.auditEvent.count({
      where: { action: 'ADMIN_SUBSCRIPTION_REVOKED', entityId: pkgSubId },
    });
    expect(revokeAudits).toBe(1);

    // Audit log filter by exact entityId returns that exact event
    const auditRes = await request(app)
      .get(`/admin/ops/audit-logs?entityId=${encodeURIComponent(pkgSubId)}`)
      .set('Cookie', adminAuth.cookieHeader);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.events).toHaveLength(1);
    expect(auditRes.body.data.events[0].entityId).toBe(pkgSubId);
    expect(auditRes.body.data.events[0].action).toBe('ADMIN_SUBSCRIPTION_REVOKED');
  });

  it('returns read-only wallet balance, ledger entries, and purchases for admin inspection', async () => {
    const res = await request(app)
      .get(`/admin/students/${studentId}/wallet`)
      .set('Cookie', adminAuth.cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.data.readOnly).toBe(true);
    expect(res.body.data.balancePiastres).toBe(15000);
    expect(res.body.data.ledgerBalancePiastres).toBe(15000);
    expect(res.body.data.matches).toBe(true);
    expect(res.body.data.entries).toHaveLength(2);
    expect(res.body.data.purchases).toHaveLength(1);
    expect(res.body.data.purchases[0].courseId).toBe(directCourseId);
  });

  it('blocks freezing / self-freezing the last active admin with 409 LAST_ADMIN_PROTECTED', async () => {
    const res = await request(app)
      .patch(`/admin/users/${adminId}/status`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('Cookie', adminAuth.cookieHeader)
      .send({ disabled: true, reason: 'Attempt self-freeze' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LAST_ADMIN_PROTECTED');
  });

  it('blocks deleting redeemed coupons (409 COUPON_HAS_REDEMPTIONS) and allows deleting unused coupons (200)', async () => {
    const redeemedRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('Cookie', adminAuth.cookieHeader)
      .send({ code: 'REDEEMED10', discountType: 'WALLET_CREDIT_PIASTRES', discountValue: 500 });
    expect(redeemedRes.status).toBe(201);
    const redeemedCouponId = redeemedRes.body.data.id as string;

    const unusedRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('Cookie', adminAuth.cookieHeader)
      .send({ code: 'UNUSED10', discountType: 'PERCENT', discountValue: 10 });
    expect(unusedRes.status).toBe(201);
    const unusedCouponId = unusedRes.body.data.id as string;

    // Redeem wallet voucher as student
    const redeemCall = await request(app)
      .post('/coupons/redeem-wallet')
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', studentAuth.csrf)
      .set('Cookie', studentAuth.cookieHeader)
      .send({ code: 'REDEEMED10' });
    expect(redeemCall.status).toBe(200);

    const delUsed = await request(app)
      .delete(`/admin/ops/coupons/${redeemedCouponId}`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('Cookie', adminAuth.cookieHeader);
    expect(delUsed.status).toBe(409);
    expect(delUsed.body.error.code).toBe('COUPON_HAS_REDEMPTIONS');

    const delUnused = await request(app)
      .delete(`/admin/ops/coupons/${unusedCouponId}`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('Cookie', adminAuth.cookieHeader);
    expect(delUnused.status).toBe(200);
    expect(delUnused.body.data).toEqual({ id: unusedCouponId, deleted: true });
    expect(await prisma.coupon.findUnique({ where: { id: unusedCouponId } })).toBeNull();
  });

  it('computes course-level completion analytics safely including 0-lesson courses and excluding revoked enrollments', async () => {
    const res = await request(app)
      .get('/admin/ops/analytics')
      .set('Cookie', adminAuth.cookieHeader);
    expect(res.status).toBe(200);
    // Active non-revoked enrollments after pkgSub revocation:
    // 1) student -> directCourse (2/2 lessons completed) => completed
    // 2) student2 -> directCourse (0/2 lessons completed) => incomplete
    // 3) student2 -> emptyCourse (0 lessons total) => incomplete (no div-by-zero)
    expect(res.body.data.totalCourseEnrollments).toBe(3);
    expect(res.body.data.completedCourseEnrollments).toBe(1);
    expect(res.body.data.courseCompletionRate).toBe(33);
  });

  it('exports students CSV with text/csv, Cache-Control: no-store, and formula-injection escaping', async () => {
    const res = await request(app)
      .get('/admin/ops/exports/students')
      .set('Cookie', adminAuth.cookieHeader);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toContain('"\'=CMD|\' /C calc\'!A0"');
    expect(res.text).not.toContain('passwordHash');
  });
});
