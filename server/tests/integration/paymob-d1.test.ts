import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getPaymobPaymentStatus,
  handlePaymobWebhook,
  startPaymobCheckout,
} from '../../src/modules/payments/service.js';
import { computePaymobTransactionHmac } from '../../src/modules/payments/hmac.js';
import type { PaymobConfig } from '../../src/modules/payments/config.js';

function splitSqlStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        !s.split(/\r?\n/).every((line) => line.trim() === '' || line.trim().startsWith('--')),
    );
}

async function applySqlFile(prisma: PrismaClient, filePath: string): Promise<void> {
  const sql = readFileSync(filePath, 'utf8');
  for (const stmt of splitSqlStatements(sql)) {
    await prisma.$executeRawUnsafe(stmt);
  }
}

describe('Paymob Unified Checkout & HMAC Webhook (D1 SQLite)', () => {
  const dbPath = join(tmpdir(), `fayq-paymob-${randomUUID()}.sqlite`);
  const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  const migrationsDir = resolve(process.cwd(), 'migrations');
  let prisma: PrismaClient;

  const cfg: PaymobConfig = {
    enabled: true,
    secretKey: 'egy_sk_test_dummy',
    publicKey: 'egy_pk_test_dummy',
    hmacSecret: 'test-hmac-secret-d1-integration',
    integrationIds: [4812345, 4812346],
    apiBase: 'https://accept.paymob.com',
    appPublicUrl: 'https://fayqedu.com',
  };

  let studentId: string;
  let otherStudentId: string;
  let subjectId: string;
  let teacherId: string;
  let courseId: string;
  let planId: string;
  let packageId: string;

  const mockFetch = async () =>
    new Response(
      JSON.stringify({ id: 'pi_test_123', client_secret: 'egy_csk_test_secret_abc' }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    );

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await applySqlFile(prisma, join(migrationsDir, file));
    }

    const nowIso = new Date().toISOString();
    const termEndIso = new Date(Date.now() + 90 * 86_400_000).toISOString();
    studentId = randomUUID();
    otherStudentId = randomUUID();
    subjectId = randomUUID();
    teacherId = randomUUID();
    courseId = randomUUID();
    planId = randomUUID();
    packageId = randomUUID();

    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${studentId}','stu@fayq.local','+201000000101','Ali Hassan','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${otherStudentId}','other@fayq.local','+201000000102','Sara Omar','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Subject" ("id","slug","nameAr","nameEn","position","active","createdAt","updatedAt") VALUES ('${subjectId}','programming','البرمجة','Programming',1,1,'${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Teacher" ("id","slug","nameAr","nameEn","position","active","createdAt","updatedAt") VALUES ('${teacherId}','fayq-team','فريق FAYQ','FAYQ Team',1,1,'${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Course" ("id","slug","titleAr","titleEn","descriptionAr","descriptionEn","status","subjectId","teacherId","grade","academicYear","term","courseKind","teachingMonth","publishedAt","createdAt","updatedAt") VALUES ('${courseId}','chapter-5','الفصل 5','Chapter 5','وصف','Description','PUBLISHED','${subjectId}','${teacherId}','SECOND_SECONDARY','2026/2027',2,'MONTHLY_EXPLANATION','2026-12','${nowIso}','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "SubscriptionPlan" ("id","courseId","currentPricePiastres","accessMode","accessEndsAt","createdAt","updatedAt") VALUES ('${planId}','${courseId}',20000,'TERM_END','${termEndIso}','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "CoursePackage" ("id","titleAr","titleEn","descriptionAr","descriptionEn","grade","subjectId","teacherId","academicYear","term","mixedScope","status","pricePiastres","endsAt","version","createdAt","updatedAt") VALUES ('${packageId}','باقة الترم الثاني','Term 2 Package','وصف الباقة','Package desc','SECOND_SECONDARY','${subjectId}','${teacherId}','2026/2027',2,0,'PUBLISHED',45000,'${termEndIso}',1,'${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackageMember" ("packageId","position","teachingMonth","courseId","bindingMode","scopeException","boundAt") VALUES ('${packageId}',1,'2026-12','${courseId}','AUTO',0,'${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackageMember" ("packageId","position","teachingMonth","courseId","bindingMode","scopeException") VALUES ('${packageId}',2,'2027-01',NULL,'AUTO',0)`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackageMember" ("packageId","position","teachingMonth","courseId","bindingMode","scopeException") VALUES ('${packageId}',3,'2027-02',NULL,'AUTO',0)`,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
    rmSync(dbPath, { force: true });
  });

  function buildSignedPayload(merchantOrderId: string, amountCents: number, txId: number, success = true) {
    const obj = {
      amount_cents: amountCents,
      created_at: '2026-12-21T16:10:00.000000',
      currency: 'EGP',
      error_occured: false,
      has_parent_transaction: false,
      id: txId,
      integration_id: 4812345,
      is_3d_secure: true,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      order: { id: txId + 100, merchant_order_id: merchantOrderId },
      owner: 999,
      pending: false,
      source_data: { pan: '1234', sub_type: 'Visa', type: 'card' },
      success,
    };
    const hmac = computePaymobTransactionHmac(obj, cfg.hmacSecret);
    return { hmac, body: { type: 'TRANSACTION', obj } };
  }

  it('rejects intention creation when PAYMOB_ENABLED is false', async () => {
    await expect(
      startPaymobCheckout(
        prisma,
        { ...cfg, enabled: false },
        studentId,
        { targetType: 'COURSE_PLAN', targetId: planId },
        mockFetch,
      ),
    ).rejects.toMatchObject({ status: 503, code: 'PAYMOB_NOT_CONFIGURED' });
  });

  it('creates course plan intention, verifies HMAC webhook, fulfills idempotently, and enforces owner-scoped status', async () => {
    const started = await startPaymobCheckout(
      prisma,
      cfg,
      studentId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    expect(started.amountPiastres).toBe(20000);
    expect(started.checkoutUrl).toContain('https://accept.paymob.com/unifiedcheckout/');

    // Owner can see PENDING; other student gets 404
    const pendingStatus = await getPaymobPaymentStatus(prisma, studentId, started.merchantOrderId);
    expect(pendingStatus.status).toBe('PENDING');
    await expect(
      getPaymobPaymentStatus(prisma, otherStudentId, started.merchantOrderId),
    ).rejects.toMatchObject({ status: 404 });

    // Invalid HMAC rejected
    const signed = buildSignedPayload(started.merchantOrderId, 20000, 10001, true);
    await expect(
      handlePaymobWebhook(prisma, cfg, '0'.repeat(128), signed.body),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_PAYMOB_HMAC' });

    // Valid webhook fulfills Purchase + Subscription
    const first = await handlePaymobWebhook(prisma, cfg, signed.hmac, signed.body);
    expect(first).toMatchObject({ ok: true, status: 'PAID' });

    const paidStatus = await getPaymobPaymentStatus(prisma, studentId, started.merchantOrderId);
    expect(paidStatus.status).toBe('PAID');
    expect(paidStatus.purchaseId).toBeTruthy();

    const subs = await prisma.subscription.findMany({ where: { studentId, courseId } });
    expect(subs).toHaveLength(1);

    // Duplicate webhook is idempotent
    const replay = await handlePaymobWebhook(prisma, cfg, signed.hmac, signed.body);
    expect(replay).toMatchObject({ ok: true, idempotent: true, status: 'PAID' });
    expect(await prisma.subscription.count({ where: { studentId, courseId } })).toBe(1);
  });

  it('rejects tampered amount in webhook and does not grant package access', async () => {
    const started = await startPaymobCheckout(
      prisma,
      cfg,
      otherStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    expect(started.amountPiastres).toBe(45000);

    const tampered = buildSignedPayload(started.merchantOrderId, 100, 10002, true);
    await expect(
      handlePaymobWebhook(prisma, cfg, tampered.hmac, tampered.body),
    ).rejects.toMatchObject({ status: 400, code: 'PAYMOB_AMOUNT_MISMATCH' });

    const status = await getPaymobPaymentStatus(prisma, otherStudentId, started.merchantOrderId);
    expect(status.status).toBe('FAILED');
    expect(await prisma.packagePurchase.count({ where: { studentId: otherStudentId } })).toBe(0);
  });

  it('fulfills 450 EGP TERM_END 3-course package with 1 bound course + 2 upcoming slots', async () => {
    const started = await startPaymobCheckout(
      prisma,
      cfg,
      otherStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    expect(started.amountPiastres).toBe(45000);

    const signed = buildSignedPayload(started.merchantOrderId, 45000, 10003, true);
    const res = await handlePaymobWebhook(prisma, cfg, signed.hmac, signed.body);
    expect(res).toMatchObject({ ok: true, status: 'PAID' });

    const pkgPurchase = await prisma.packagePurchase.findFirst({
      where: { studentId: otherStudentId, packageId },
      include: { items: true, subscriptions: true },
    });
    expect(pkgPurchase?.pricePiastres).toBe(45000);
    expect(pkgPurchase?.items).toHaveLength(3);
    expect(pkgPurchase?.subscriptions).toHaveLength(1);
    expect(pkgPurchase?.subscriptions[0]?.courseId).toBe(courseId);
  });
});
