import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminRefundPaymobPayment,
  getPaymobPaymentStatus,
  handlePaymobWebhook,
  listAdminPaymobPayments,
  listStudentPaymobPayments,
  startPaymobCheckout,
} from '../../src/modules/payments/service.js';
import { hashPassword } from '../../src/modules/identity/password.js';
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

  it('rejects ALREADY_SUBSCRIBED when all 3 package courses are bound and actively owned', async () => {
    const nowIso = new Date().toISOString();
    const termEndIso = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const c2 = randomUUID();
    const c3 = randomUUID();
    const fullPkgId = randomUUID();
    const buyerId = randomUUID();

    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${buyerId}','fullbuyer@fayq.local','+201000000103','Buyer','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    for (const [id, slug, month] of [
      [c2, 'ch-6', '2027-01'],
      [c3, 'ch-7', '2027-02'],
    ] as const) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "Course" ("id","slug","titleAr","titleEn","descriptionAr","descriptionEn","status","subjectId","teacherId","grade","academicYear","term","courseKind","teachingMonth","publishedAt","createdAt","updatedAt") VALUES ('${id}','${slug}','دورة','Course','وصف','Desc','PUBLISHED','${subjectId}','${teacherId}','SECOND_SECONDARY','2026/2027',2,'MONTHLY_EXPLANATION','${month}','${nowIso}','${nowIso}','${nowIso}')`,
      );
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO "CoursePackage" ("id","titleAr","titleEn","descriptionAr","descriptionEn","grade","subjectId","teacherId","academicYear","term","mixedScope","status","pricePiastres","endsAt","version","createdAt","updatedAt") VALUES ('${fullPkgId}','باقة كاملة','Full Pkg','وصف','Desc','SECOND_SECONDARY','${subjectId}','${teacherId}','2026/2027',2,0,'PUBLISHED',45000,'${termEndIso}',1,'${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackageMember" ("packageId","position","teachingMonth","courseId","bindingMode","scopeException","boundAt") VALUES ('${fullPkgId}',1,'2026-12','${courseId}','AUTO',0,'${nowIso}'),('${fullPkgId}',2,'2027-01','${c2}','AUTO',0,'${nowIso}'),('${fullPkgId}',3,'2027-02','${c3}','AUTO',0,'${nowIso}')`,
    );
    const start = new Date(Date.now() - 60_000);
    const termEnd = new Date(Date.now() + 90 * 86_400_000);
    for (const cid of [courseId, c2, c3]) {
      await prisma.subscription.create({
        data: {
          studentId: buyerId,
          courseId: cid,
          startsAt: start,
          expiresAt: termEnd,
        },
      });
    }

    await expect(
      startPaymobCheckout(prisma, cfg, buyerId, { targetType: 'PACKAGE', targetId: fullPkgId }, mockFetch),
    ).rejects.toMatchObject({ status: 409, code: 'ALREADY_SUBSCRIBED' });
  });

  it('grants referral reward on qualifying Paymob payment (>= 50 EGP)', async () => {
    const nowIso = new Date().toISOString();
    const referrerId = randomUUID();
    const referredId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${referrerId}','ref1@fayq.local','+201000000104','Referrer','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${referredId}','ref2@fayq.local','+201000000105','Referred','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "ReferralReward" ("id","referrerId","referredStudentId","code","referrerRewardPiastres","referredRewardPiastres","status","createdAt") VALUES ('${randomUUID()}','${referrerId}','${referredId}','FAYQ-REF1',0,0,'PENDING','${nowIso}')`,
    );

    const started = await startPaymobCheckout(
      prisma,
      cfg,
      referredId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    const signed = buildSignedPayload(started.merchantOrderId, 20000, 10004, true);
    const res = await handlePaymobWebhook(prisma, cfg, signed.hmac, signed.body);
    expect(res).toMatchObject({ ok: true, status: 'PAID' });

    const referrerWallet = await prisma.wallet.findUnique({ where: { userId: referrerId } });
    const referredWallet = await prisma.wallet.findUnique({ where: { userId: referredId } });
    expect(referrerWallet?.balancePiastres).toBe(2500);
    expect(referredWallet?.balancePiastres).toBe(2500);
  });

  it('HIGH-1: recovers cleanly from a mid-fulfillment crash leaving partial PackagePurchaseItems', async () => {
    const { deterministicPurchaseId } = await import('../../src/modules/wallet/purchase/service.js');
    const crashStudentId = randomUUID();
    const now = new Date();
    const nowIso = now.toISOString();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${crashStudentId}','crash@fayq.local','+201000000106','Crash Test','h','STUDENT','${nowIso}','${nowIso}')`,
    );

    const started = await startPaymobCheckout(
      prisma,
      cfg,
      crashStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    const purchaseId = deterministicPurchaseId(
      'package-purchase',
      crashStudentId,
      `paymob:${started.merchantOrderId}`,
    );

    // Simulate crash after PackagePurchase + only 1 of 3 items inserted (completedAt still null).
    await prisma.packagePurchase.create({
      data: {
        id: purchaseId,
        studentId: crashStudentId,
        packageId,
        version: 1,
        titleAr: 'باقة الترم الثاني',
        titleEn: 'Term 2 Package',
        pricePiastres: 45000,
        endsAt: new Date(Date.now() + 90 * 86_400_000),
        idempotencyKey: `paymob:${started.merchantOrderId}`,
        completedAt: null,
        createdAt: now,
      },
    });
    await prisma.packagePurchaseItem.create({
      data: {
        purchaseId,
        position: 2,
        courseId: null,
        teachingMonth: '2027-01',
      },
    });

    const signed = buildSignedPayload(started.merchantOrderId, 45000, 10005, true);
    const res = await handlePaymobWebhook(prisma, cfg, signed.hmac, signed.body);
    expect(res).toMatchObject({ ok: true, status: 'PAID', purchaseId });

    const recovered = await prisma.packagePurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: { items: true, subscriptions: true },
    });
    expect(recovered.completedAt).not.toBeNull();
    expect(recovered.items).toHaveLength(3);
    expect(recovered.subscriptions).toHaveLength(1);
    expect(recovered.subscriptions[0]?.courseId).toBe(courseId);
  });

  it('T-032: refund/void webhook transitions status, revokes subscription & upcoming presale slots, and deduplicates replay', async () => {
    const nowIso = new Date().toISOString();
    const webhookRefundStudentId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${webhookRefundStudentId}','whrefund@fayq.local','+201000000177','Webhook Refund Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    const started = await startPaymobCheckout(
      prisma,
      cfg,
      webhookRefundStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    const paidPayload = buildSignedPayload(started.merchantOrderId, 45000, 10006, true);
    expect(await handlePaymobWebhook(prisma, cfg, paidPayload.hmac, paidPayload.body)).toMatchObject({
      ok: true,
      status: 'PAID',
    });

    const refundObj = { ...paidPayload.body.obj, is_refunded: true };
    const refundHmac = computePaymobTransactionHmac(refundObj, cfg.hmacSecret);
    const refundRes = await handlePaymobWebhook(prisma, cfg, refundHmac, {
      type: 'TRANSACTION',
      obj: refundObj,
    });
    expect(refundRes).toMatchObject({
      ok: true,
      status: 'REFUNDED',
      postPaidEvent: 'REFUNDED',
      revokedSubscriptionsCount: 1,
      cancelledUpcomingSlotsCount: 2,
    });

    const payment = await prisma.paymobPayment.findUniqueOrThrow({ where: { id: started.paymentId } });
    expect(payment.status).toBe('REFUNDED');
    expect(payment.refundedAmountPiastres).toBe(45000);
    expect(payment.refundedAt).not.toBeNull();

    const activeSubs = await prisma.subscription.count({
      where: { packagePurchaseId: payment.purchaseId!, revokedAt: null },
    });
    expect(activeSubs).toBe(0);

    const skippedItems = await prisma.packagePurchaseItem.count({
      where: { purchaseId: payment.purchaseId!, skipReason: 'REFUNDED' },
    });
    // BUG-1: all 3 items (1 fulfilled + 2 upcoming) are marked REFUNDED so re-purchase is allowed.
    expect(skippedItems).toBe(3);

    const repurchase = await startPaymobCheckout(
      prisma,
      cfg,
      webhookRefundStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    expect(repurchase.amountPiastres).toBe(45000);

    // Replay must return idempotently with zero duplicate AuditEvents (SEC-05).
    const replay = await handlePaymobWebhook(prisma, cfg, refundHmac, {
      type: 'TRANSACTION',
      obj: refundObj,
    });
    expect(replay).toMatchObject({ ok: true, idempotent: true, status: 'REFUNDED' });
    const auditCount = await prisma.auditEvent.count({
      where: { action: 'PAYMOB_PAYMENT_REFUNDED_OR_VOIDED', entityId: started.paymentId },
    });
    expect(auditCount).toBe(1);
  });

  it('BUG-2: ignores failed refund/void webhook without revoking paid access', async () => {
    const nowIso = new Date().toISOString();
    const sId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${sId}','failedrefund@fayq.local','+201000000166','Failed Refund Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    const started = await startPaymobCheckout(
      prisma,
      cfg,
      sId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    const paidPayload = buildSignedPayload(started.merchantOrderId, 20000, 10008, true);
    await handlePaymobWebhook(prisma, cfg, paidPayload.hmac, paidPayload.body);

    const failedRefundObj = { ...paidPayload.body.obj, is_refunded: true, success: false, error_occured: true };
    const failedRefundHmac = computePaymobTransactionHmac(failedRefundObj, cfg.hmacSecret);
    const res = await handlePaymobWebhook(prisma, cfg, failedRefundHmac, {
      type: 'TRANSACTION',
      obj: failedRefundObj,
    });
    expect(res).toMatchObject({
      ok: true,
      ignored: true,
      status: 'PAID',
      reason: 'REFUND_OR_VOID_NOT_SUCCESSFUL',
    });

    const payment = await prisma.paymobPayment.findUniqueOrThrow({ where: { id: started.paymentId } });
    expect(payment.status).toBe('PAID');
    const activeSubs = await prisma.subscription.count({
      where: { studentId: sId, courseId, revokedAt: null },
    });
    expect(activeSubs).toBe(1);
  });

  it('T-032: step-up adminRefundPaymobPayment verifies password, calls Paymob refund API, revokes entitlements, and is idempotent', async () => {
    const nowIso = new Date().toISOString();
    const adminId = randomUUID();
    const refundStudentId = randomUUID();
    const adminHash = await hashPassword('StrongAdmin#2026', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
      pepper: 'pepper-test',
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${adminId}','admin-refund@fayq.local','+201000000199','Admin','${adminHash}','ADMIN','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${refundStudentId}','refbuyer@fayq.local','+201000000188','Refund Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );

    const started = await startPaymobCheckout(
      prisma,
      cfg,
      refundStudentId,
      { targetType: 'PACKAGE', targetId: packageId },
      mockFetch,
    );
    // Not PAID yet -> 409
    await expect(
      adminRefundPaymobPayment(
        prisma,
        cfg,
        {
          paymentId: started.paymentId,
          adminUserId: adminId,
          body: { adminPassword: 'StrongAdmin#2026', reason: 'Too early' },
          passwordPepper: 'pepper-test',
        },
        mockFetch,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'PAYMENT_NOT_REFUNDABLE' });

    const paidPayload = buildSignedPayload(started.merchantOrderId, 45000, 10007, true);
    await handlePaymobWebhook(prisma, cfg, paidPayload.hmac, paidPayload.body);

    // Wrong admin password -> 401
    await expect(
      adminRefundPaymobPayment(
        prisma,
        cfg,
        {
          paymentId: started.paymentId,
          adminUserId: adminId,
          body: { adminPassword: 'WrongPassword!', reason: 'Student request' },
          passwordPepper: 'pepper-test',
        },
        mockFetch,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });

    let capturedUrl = '';
    const refundFetch = async (url: string) => {
      capturedUrl = url;
      return new Response(JSON.stringify({ id: 90007, success: true, is_refunded: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await adminRefundPaymobPayment(
      prisma,
      cfg,
      {
        paymentId: started.paymentId,
        adminUserId: adminId,
        body: { adminPassword: 'StrongAdmin#2026', reason: 'Within 14 days unwatched', mode: 'REFUND' },
        passwordPepper: 'pepper-test',
      },
      refundFetch,
    );
    expect(capturedUrl).toBe('https://accept.paymob.com/api/acceptance/void_refund/refund');
    expect(result).toMatchObject({
      alreadyRefunded: false,
      status: 'REFUNDED',
      refundedAmountPiastres: 45000,
      refundTransactionId: '90007',
      revokedSubscriptionsCount: 1,
      cancelledUpcomingSlotsCount: 2,
    });

    const list = await listAdminPaymobPayments(prisma, { status: 'REFUNDED', page: 1, pageSize: 10 });
    expect(list.payments.some((p) => p.id === started.paymentId)).toBe(true);

    const audit = await prisma.auditEvent.findFirst({
      where: { action: 'ADMIN_PAYMOB_REFUND_ISSUED', entityId: started.paymentId },
    });
    expect(audit).not.toBeNull();

    // Idempotent second call does not invoke Paymob again
    let calledAgain = false;
    const second = await adminRefundPaymobPayment(
      prisma,
      cfg,
      {
        paymentId: started.paymentId,
        adminUserId: adminId,
        body: { adminPassword: 'StrongAdmin#2026', reason: 'Retry' },
        passwordPepper: 'pepper-test',
      },
      async () => {
        calledAgain = true;
        return new Response('{}', { status: 200 });
      },
    );
    expect(calledAgain).toBe(false);
    expect(second).toMatchObject({ alreadyRefunded: true, status: 'REFUNDED' });
  });

  it('SEC-02: rejects unknown body fields on startPaymobCheckout', async () => {
    await expect(
      startPaymobCheckout(
        prisma,
        cfg,
        studentId,
        {
          targetType: 'COURSE_PLAN',
          targetId: planId,
          amountPiastres: 1,
        } as unknown as Parameters<typeof startPaymobCheckout>[3],
        mockFetch,
      ),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_FIELD' });
  });

  it('SEC-02: enforces cross-grade confirmation on both course plans and packages', async () => {
    const nowIso = new Date().toISOString();
    const mismatchStudentId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${mismatchStudentId}','sec1@fayq.local','+201000000107','Grade 1 Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "StudentProfile" ("userId","schoolYear","version","createdAt","updatedAt") VALUES ('${mismatchStudentId}','SECONDARY_1',0,'${nowIso}','${nowIso}')`,
    );

    // Course plan mismatch -> 409 with courseGrade
    await expect(
      startPaymobCheckout(prisma, cfg, mismatchStudentId, { targetType: 'COURSE_PLAN', targetId: planId }, mockFetch),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
      details: { studentGrade: 'FIRST_SECONDARY', courseGrade: 'SECOND_SECONDARY' },
    });

    // Confirmed course plan succeeds
    const confirmedCourse = await startPaymobCheckout(
      prisma,
      cfg,
      mismatchStudentId,
      { targetType: 'COURSE_PLAN', targetId: planId, confirmGradeMismatch: true },
      mockFetch,
    );
    expect(confirmedCourse.amountPiastres).toBe(20000);

    // Package mismatch -> 409 with packageGrade
    await expect(
      startPaymobCheckout(prisma, cfg, mismatchStudentId, { targetType: 'PACKAGE', targetId: packageId }, mockFetch),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GRADE_MISMATCH_CONFIRMATION_REQUIRED',
      details: { studentGrade: 'FIRST_SECONDARY', packageGrade: 'SECOND_SECONDARY' },
    });

    // Confirmed package succeeds
    const confirmedPkg = await startPaymobCheckout(
      prisma,
      cfg,
      mismatchStudentId,
      { targetType: 'PACKAGE', targetId: packageId, confirmGradeMismatch: true },
      mockFetch,
    );
    expect(confirmedPkg.amountPiastres).toBe(45000);
  });

  it('SEC-02: rejects duplicate Paymob purchase for a presale package with upcoming slots', async () => {
    // otherStudentId already purchased `packageId` (1 bound course + 2 upcoming slots) above.
    await expect(
      startPaymobCheckout(prisma, cfg, otherStudentId, { targetType: 'PACKAGE', targetId: packageId }, mockFetch),
    ).rejects.toMatchObject({ status: 409, code: 'ALREADY_SUBSCRIBED' });
  });

  it('CHAOS-1: blocks rapid button-spam / multi-tab duplicate intentions and expires stale abandoned PENDING orders', async () => {
    const nowIso = new Date().toISOString();
    const spamStudentId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${spamStudentId}','spam@fayq.local','+201000000155','Spam Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );

    const first = await startPaymobCheckout(
      prisma,
      cfg,
      spamStudentId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    await expect(
      startPaymobCheckout(
        prisma,
        cfg,
        spamStudentId,
        { targetType: 'COURSE_PLAN', targetId: planId },
        mockFetch,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CHECKOUT_ALREADY_IN_PROGRESS' });

    // Simulate student closing the Paymob tab / going offline for > 20s and trying again.
    const oldTime = new Date(Date.now() - 30_000);
    await prisma.paymobPayment.update({
      where: { id: first.paymentId },
      data: { createdAt: oldTime },
    });
    const second = await startPaymobCheckout(
      prisma,
      cfg,
      spamStudentId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    expect(second.merchantOrderId).not.toBe(first.merchantOrderId);

    const expiredFirst = await prisma.paymobPayment.findUniqueOrThrow({ where: { id: first.paymentId } });
    expect(expiredFirst.status).toBe('EXPIRED');
    expect(expiredFirst.failureReason).toBe('SUPERSEDED_BY_NEW_CHECKOUT');
  });

  it('CHAOS-2: flags second captured cross-order payment for refund without creating duplicate subscriptions', async () => {
    const nowIso = new Date().toISOString();
    const dblStudentId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${dblStudentId}','dbl@fayq.local','+201000000144','Double Pay Student','h','STUDENT','${nowIso}','${nowIso}')`,
    );

    const order1 = await startPaymobCheckout(
      prisma,
      cfg,
      dblStudentId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    // Backdate order1 so student can open a second tab/order (simulating cross-tab checkout race).
    await prisma.paymobPayment.update({
      where: { id: order1.paymentId },
      data: { createdAt: new Date(Date.now() - 30_000) },
    });
    const order2 = await startPaymobCheckout(
      prisma,
      cfg,
      dblStudentId,
      { targetType: 'COURSE_PLAN', targetId: planId },
      mockFetch,
    );
    // Restore order1 to PENDING as if both Paymob tabs were already open before capture.
    await prisma.paymobPayment.update({
      where: { id: order1.paymentId },
      data: { status: 'PENDING', failureReason: null },
    });

    const p1 = buildSignedPayload(order1.merchantOrderId, 20000, 20001, true);
    const p2 = buildSignedPayload(order2.merchantOrderId, 20000, 20002, true);
    const r1 = await handlePaymobWebhook(prisma, cfg, p1.hmac, p1.body);
    expect(r1).toMatchObject({ ok: true, status: 'PAID' });

    const r2 = await handlePaymobWebhook(prisma, cfg, p2.hmac, p2.body);
    expect(r2).toMatchObject({ ok: true, status: 'PAID', duplicatePayment: true });

    expect(await prisma.subscription.count({ where: { studentId: dblStudentId, courseId } })).toBe(1);
    const dupRow = await prisma.paymobPayment.findUniqueOrThrow({ where: { id: order2.paymentId } });
    expect(dupRow.status).toBe('PAID');
    expect(dupRow.purchaseId).toBeNull();
    expect(dupRow.failureReason).toBe('DUPLICATE_PAYMENT_NEEDS_REFUND');

    const audit = await prisma.auditEvent.findFirst({
      where: { action: 'PAYMOB_DUPLICATE_PAYMENT_CAPTURED', entityId: order2.paymentId },
    });
    expect(audit).not.toBeNull();

    // INT-3: refunding the duplicate payment clears failureReason and leaves order1's subscription active.
    const adminForDupId = randomUUID();
    const adminDupHash = await hashPassword('DupAdmin#2026', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
      pepper: 'pepper-dup',
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","createdAt","updatedAt") VALUES ('${adminForDupId}','admin-dup@fayq.local','+201000000133','Dup Admin','${adminDupHash}','ADMIN','${nowIso}','${nowIso}')`,
    );
    const refundDup = await adminRefundPaymobPayment(
      prisma,
      cfg,
      {
        paymentId: order2.paymentId,
        adminUserId: adminForDupId,
        body: { adminPassword: 'DupAdmin#2026', reason: 'Duplicate cross-tab payment refund' },
        passwordPepper: 'pepper-dup',
      },
      async () =>
        new Response(JSON.stringify({ id: 90099, success: true, is_refunded: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    expect(refundDup).toMatchObject({
      alreadyRefunded: false,
      status: 'REFUNDED',
      revokedSubscriptionsCount: 0,
      cancelledUpcomingSlotsCount: 0,
    });
    const clearedDup = await prisma.paymobPayment.findUniqueOrThrow({ where: { id: order2.paymentId } });
    expect(clearedDup.status).toBe('REFUNDED');
    expect(clearedDup.failureReason).toBeNull();
    // Legitimate subscription from order1 remains active.
    expect(
      await prisma.subscription.count({ where: { studentId: dblStudentId, courseId, revokedAt: null } }),
    ).toBe(1);
  });

  it('T-038: isolates student Paymob order history and filters admin list by search term', async () => {
    const mine = await listStudentPaymobPayments(prisma, studentId, 20);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((p) => !('refundedByUserId' in p))).toBe(true);

    const otherMine = await listStudentPaymobPayments(prisma, otherStudentId, 20);
    const otherOrders = new Set(otherMine.map((p) => p.merchantOrderId));
    expect(mine.some((p) => otherOrders.has(p.merchantOrderId))).toBe(false);

    const byEmail = await listAdminPaymobPayments(prisma, { search: 'dbl@fayq.local' });
    expect(byEmail.payments.length).toBeGreaterThanOrEqual(2);
    expect(byEmail.payments.every((p) => p.student.email === 'dbl@fayq.local')).toBe(true);

    const byTx = await listAdminPaymobPayments(prisma, { search: '20002' });
    expect(byTx.payments).toHaveLength(1);
    expect(byTx.payments[0]?.paymobTransactionId).toBe('20002');
  });
});
