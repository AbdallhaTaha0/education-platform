import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import { hashPassword } from '../../src/modules/identity/password.js';

const ORIGIN = 'http://localhost:8080';

function parseSetCookies(header: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const out: Record<string, string> = {};
  for (const raw of list) {
    const first = raw.split(';')[0] ?? '';
    const idx = first.indexOf('=');
    if (idx > 0) out[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
  }
  return out;
}

function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

describe('Cloudflare D1 coupons integration (admin CRUD, preview, wallet redemption, concurrency)', () => {
  let tmpDir: string;
  let prisma: PrismaClient;
  let cache: InMemoryCache;
  let app: ReturnType<typeof createApp>;

  const adminEmail = 'admin-coupons@fayq.test';
  const student1Email = 'student1-coupons@fayq.test';
  const student2Email = 'student2-coupons@fayq.test';
  const password = 'CouponPassword123!';

  let courseId: string;
  let planId: string;
  let otherCourseId: string;
  let otherPlanId: string;

  async function loginAs(identifier: string, ip: string): Promise<Record<string, string>> {
    const csrfRes = await request(app).get('/auth/csrf').set('X-Forwarded-For', ip);
    expect(csrfRes.status).toBe(200);
    const jar = parseSetCookies(csrfRes.headers['set-cookie']);
    const loginRes = await request(app)
      .post('/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Cookie', cookieHeader(jar))
      .set('x-csrf-token', jar['edu_csrf']!)
      .send({ identifier, password });
    expect(loginRes.status).toBe(200);
    return { ...jar, ...parseSetCookies(loginRes.headers['set-cookie']) };
  }

  beforeAll(async () => {
    setLockProvider(new LocalAsyncMutex());
    tmpDir = mkdtempSync(join(tmpdir(), 'coupon-d1-'));
    const dbPath = join(tmpDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    const serverRoot = resolve(__dirname, '..', '..');
    const prismaCli = resolve(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');
    const migrationsDir = resolve(serverRoot, 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', resolve(migrationsDir, file), '--url', dbUrl],
        { cwd: serverRoot, stdio: 'pipe' },
      );
    }

    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();
    cache = new InMemoryCache();

    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: dbUrl,
      REDIS_URL: 'cloudflare://kv',
      AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
      AUTH_ISSUER: 'edu-test',
      AUTH_AUDIENCE: 'edu-web',
      ALLOWED_ORIGINS: ORIGIN,
      COOKIE_SECURE: 'false',
      ARGON2_MEMORY_KB: '1024',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '1',
    });

    app = createApp({ config, prisma, redisClient: cache });

    const pwHash = await hashPassword(password, config.argon2);
    await prisma.user.createMany({
      data: [
        {
          email: adminEmail,
          phone: '+201090000001',
          displayName: 'Coupon Admin',
          passwordHash: pwHash,
          role: 'ADMIN',
        },
        {
          email: student1Email,
          phone: '+201090000002',
          displayName: 'Student One',
          passwordHash: pwHash,
          role: 'STUDENT',
          legalConsentAt: new Date(),
        },
        {
          email: student2Email,
          phone: '+201090000003',
          displayName: 'Student Two',
          passwordHash: pwHash,
          role: 'STUDENT',
          legalConsentAt: new Date(),
        },
      ],
    });

    const course = await prisma.course.create({
      data: {
        slug: 'd1-coupon-course',
        titleAr: 'دورة الكوبونات',
        titleEn: 'Coupon Course',
        descriptionAr: 'وصف الدورة',
        descriptionEn: 'Course description',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        firstPublicationAt: new Date(),
      },
    });
    courseId = course.id;
    const plan = await prisma.subscriptionPlan.create({
      data: {
        courseId: course.id,
        currentPricePiastres: 20_000,
        durationDays: 30,
        accessMode: 'DURATION',
      },
    });
    planId = plan.id;

    const otherCourse = await prisma.course.create({
      data: {
        slug: 'd1-other-course',
        titleAr: 'دورة أخرى',
        titleEn: 'Other Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        firstPublicationAt: new Date(),
      },
    });
    otherCourseId = otherCourse.id;
    const otherPlan = await prisma.subscriptionPlan.create({
      data: {
        courseId: otherCourse.id,
        currentPricePiastres: 10_000,
        durationDays: 30,
        accessMode: 'DURATION',
      },
    });
    otherPlanId = otherPlan.id;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    cache?.disconnect();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('allows admin to create wallet and course discount coupons and blocks students from admin CRUD', async () => {
    const adminJar = await loginAs(adminEmail, '10.20.1.1');
    const studentJar = await loginAs(student1Email, '10.20.1.2');

    // Non-admin cannot create coupons
    const forbiddenRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(studentJar))
      .set('x-csrf-token', studentJar['edu_csrf']!)
      .send({
        code: 'NOPE10',
        discountType: 'PERCENT',
        discountValue: 10,
      });
    expect(forbiddenRes.status).toBe(403);

    // Create wallet voucher coupon (150 EGP = 15,000 piastres)
    const walletRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'WALLET150',
        discountType: 'WALLET_CREDIT_PIASTRES',
        discountValue: 15_000,
        maxRedemptions: 5,
      });
    expect(walletRes.status).toBe(201);
    expect(walletRes.body.data.code).toBe('WALLET150');
    expect(walletRes.body.data.discountType).toBe('WALLET_CREDIT_PIASTRES');
    expect(walletRes.body.data.discountValue).toBe(15_000);
    expect(walletRes.body.data.courseId).toBeNull();

    // Create course-scoped percentage discount coupon (25% off)
    const discountRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'SAVE25',
        discountType: 'PERCENT',
        discountValue: 25,
        courseId,
        maxRedemptions: 10,
      });
    expect(discountRes.status).toBe(201);
    expect(discountRes.body.data.code).toBe('SAVE25');
    expect(discountRes.body.data.courseId).toBe(courseId);

    // Create expired coupon
    const expiredRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'EXPIRED50',
        discountType: 'PERCENT',
        discountValue: 50,
        expiresAt: '2020-01-01T00:00:00.000Z',
      });
    expect(expiredRes.status).toBe(201);

    // Duplicate code returns 409
    const dupRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'SAVE25',
        discountType: 'PERCENT',
        discountValue: 10,
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('COUPON_CODE_EXISTS');

    // Admin list returns created coupons
    const listRes = await request(app)
      .get('/admin/ops/coupons')
      .set('Cookie', cookieHeader(adminJar));
    expect(listRes.status).toBe(200);
    const codes = (listRes.body.data.coupons as Array<{ code: string }>).map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['WALLET150', 'SAVE25', 'EXPIRED50']));
  });

  it('previews valid course discount coupon and rejects invalid, expired, wrong-course, and wallet-only coupons', async () => {
    const studentJar = await loginAs(student1Email, '10.20.2.1');

    // Valid preview: 25% off 20,000 piastres = 5,000 discount, 15,000 final
    const validRes = await request(app)
      .get(`/coupons/preview?code=save25&planId=${planId}`)
      .set('Cookie', cookieHeader(studentJar));
    expect(validRes.status).toBe(200);
    expect(validRes.body.data).toEqual({
      code: 'SAVE25',
      discountType: 'PERCENT',
      discountValue: 25,
      originalPricePiastres: 20_000,
      discountPiastres: 5_000,
      finalPricePiastres: 15_000,
    });

    // Wrong course rejected
    const wrongCourseRes = await request(app)
      .get(`/coupons/preview?code=SAVE25&planId=${otherPlanId}`)
      .set('Cookie', cookieHeader(studentJar));
    expect(wrongCourseRes.status).toBe(400);
    expect(wrongCourseRes.body.error.code).toBe('COUPON_INVALID');

    // Unknown code rejected
    const invalidRes = await request(app)
      .get(`/coupons/preview?code=DOESNOTEXIST&planId=${planId}`)
      .set('Cookie', cookieHeader(studentJar));
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('COUPON_INVALID');

    // Expired coupon rejected
    const expiredRes = await request(app)
      .get(`/coupons/preview?code=EXPIRED50&planId=${planId}`)
      .set('Cookie', cookieHeader(studentJar));
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe('COUPON_INVALID');

    // Wallet-only voucher rejected on checkout preview
    const walletOnlyRes = await request(app)
      .get(`/coupons/preview?code=WALLET150&planId=${planId}`)
      .set('Cookie', cookieHeader(studentJar));
    expect(walletOnlyRes.status).toBe(400);
    expect(walletOnlyRes.body.error.code).toBe('COUPON_WALLET_ONLY');
  });

  it('redeems a wallet coupon once, reconciles ledger balance, and blocks duplicate redemption', async () => {
    const studentJar = await loginAs(student1Email, '10.20.3.1');

    // Checkout discount coupon cannot be redeemed as wallet voucher
    const wrongTypeRes = await request(app)
      .post('/coupons/redeem-wallet')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(studentJar))
      .set('x-csrf-token', studentJar['edu_csrf']!)
      .send({ code: 'SAVE25' });
    expect(wrongTypeRes.status).toBe(400);
    expect(wrongTypeRes.body.error.code).toBe('COUPON_CHECKOUT_ONLY');

    // First redemption credits 15,000 piastres
    const redeemRes = await request(app)
      .post('/coupons/redeem-wallet')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(studentJar))
      .set('x-csrf-token', studentJar['edu_csrf']!)
      .send({ code: 'wallet150' });
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body.data).toEqual({
      code: 'WALLET150',
      creditedPiastres: 15_000,
      balancePiastres: 15_000,
    });

    // Wallet balance & ledger reconcile
    const reconcileRes = await request(app)
      .get('/wallet/reconcile')
      .set('Cookie', cookieHeader(studentJar));
    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.data).toEqual({
      cached: 15_000,
      ledger: 15_000,
      matches: true,
    });

    // Duplicate redemption by same student is blocked
    const dupRes = await request(app)
      .post('/coupons/redeem-wallet')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(studentJar))
      .set('x-csrf-token', studentJar['edu_csrf']!)
      .send({ code: 'WALLET150' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('COUPON_ALREADY_USED');
  });

  it('enforces maxRedemptions=1 under concurrent wallet voucher redemption', async () => {
    const adminJar = await loginAs(adminEmail, '10.20.4.1');
    const student1Jar = await loginAs(student1Email, '10.20.4.2');
    const student2Jar = await loginAs(student2Email, '10.20.4.3');

    // Create single-use wallet voucher (20,000 piastres)
    const createRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'ONCEWALLET',
        discountType: 'WALLET_CREDIT_PIASTRES',
        discountValue: 20_000,
        maxRedemptions: 1,
      });
    expect(createRes.status).toBe(201);

    // Two students attempt to redeem simultaneously
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/coupons/redeem-wallet')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.20.4.10')
        .set('Cookie', cookieHeader(student1Jar))
        .set('x-csrf-token', student1Jar['edu_csrf']!)
        .send({ code: 'ONCEWALLET' }),
      request(app)
        .post('/coupons/redeem-wallet')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.20.4.11')
        .set('Cookie', cookieHeader(student2Jar))
        .set('x-csrf-token', student2Jar['edu_csrf']!)
        .send({ code: 'ONCEWALLET' }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('COUPON_EXHAUSTED');

    const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: 'ONCEWALLET' } });
    expect(coupon.redeemedCount).toBe(1);
    const redemptionCount = await prisma.couponRedemption.count({
      where: { couponId: coupon.id },
    });
    expect(redemptionCount).toBe(1);
  });

  it('enforces maxRedemptions=1 under concurrent course purchase with a discount coupon', async () => {
    const adminJar = await loginAs(adminEmail, '10.20.5.1');
    const student1Jar = await loginAs(student1Email, '10.20.5.2');
    const student2Jar = await loginAs(student2Email, '10.20.5.3');

    // Fund both students so both can afford the discounted 15,000 piastres course
    const fundVoucherRes = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'FUND200',
        discountType: 'WALLET_CREDIT_PIASTRES',
        discountValue: 20_000,
        maxRedemptions: 5,
      });
    expect(fundVoucherRes.status).toBe(201);

    for (const [idx, jar] of [student1Jar, student2Jar].entries()) {
      const f = await request(app)
        .post('/coupons/redeem-wallet')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', `10.20.5.${10 + idx}`)
        .set('Cookie', cookieHeader(jar))
        .set('x-csrf-token', jar['edu_csrf']!)
        .send({ code: 'FUND200' });
      expect(f.status).toBe(200);
    }

    // Create single-use 5,000 piastre fixed discount coupon
    const createDiscount = await request(app)
      .post('/admin/ops/coupons')
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(adminJar))
      .set('x-csrf-token', adminJar['edu_csrf']!)
      .send({
        code: 'ONCEDISCOUNT',
        discountType: 'FIXED_PIASTRES',
        discountValue: 5_000,
        maxRedemptions: 1,
      });
    expect(createDiscount.status).toBe(201);

    // Concurrent purchases by student1 (course1) and student2 (course1) using the same single-use coupon
    const [p1, p2] = await Promise.all([
      request(app)
        .post('/wallet/purchases')
        .set('Origin', ORIGIN)
        .set('Cookie', cookieHeader(student1Jar))
        .set('x-csrf-token', student1Jar['edu_csrf']!)
        .send({
          planId,
          idempotencyKey: `idem-${randomUUID()}`,
          couponCode: 'ONCEDISCOUNT',
        }),
      request(app)
        .post('/wallet/purchases')
        .set('Origin', ORIGIN)
        .set('Cookie', cookieHeader(student2Jar))
        .set('x-csrf-token', student2Jar['edu_csrf']!)
        .send({
          planId,
          idempotencyKey: `idem-${randomUUID()}`,
          couponCode: 'ONCEDISCOUNT',
        }),
    ]);

    const statuses = [p1.status, p2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = p1.status === 201 ? p1 : p2;
    const loser = p1.status === 409 ? p1 : p2;
    expect(winner.body.data.pricePiastres).toBe(15_000);
    expect(loser.body.error.code).toBe('COUPON_EXHAUSTED');

    const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: 'ONCEDISCOUNT' } });
    expect(coupon.redeemedCount).toBe(1);
    const redemptionCount = await prisma.couponRedemption.count({
      where: { couponId: coupon.id },
    });
    expect(redemptionCount).toBe(1);
    expect(otherCourseId).toBeTruthy();
  });
});
