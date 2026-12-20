import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purchaseCourse } from '../../src/modules/wallet/purchase/service.js';
import { purchasePackage } from '../../src/modules/wallet/purchase/packages.js';
import { compensateEntry, postEntry, reconciledBalance } from '../../src/modules/wallet/ledger.js';
import { materializeNotificationsBatch } from '../../src/modules/notifications/store.js';
import { cleanupNotifications } from '../../src/modules/notifications/delivery.js';
import { assertLessonUnlocked, lessonLocks } from '../../src/modules/assessments/progression.js';
import { InMemoryCache } from '../../src/infra/cache.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { anonymizeStudent } from '../../src/modules/identity/profile.js';
import type { IdentityContext } from '../../src/modules/identity/service.js';

function splitSqlStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.split(/\r?\n/).every((line) => line.trim() === '' || line.trim().startsWith('--')));
}

describe('D1 Hardening End-to-End SQLite Integration (migrations 0001..0009)', () => {
  const dbPath = join(tmpdir(), `fayq-d1-hardening-${randomUUID()}.sqlite`);
  const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const migrationsDir = resolve(process.cwd(), 'migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await prisma.$executeRawUnsafe(stmt);
      }
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      rmSync(`${dbPath}${suffix}`, { force: true });
    }
  });

  it('D1-23 & D1-05 & D1-01: seeds NotificationRollout, normalizes space timestamps, and aggregates ISO reviewedAt', async () => {
    const rollout = await prisma.notificationRollout.findUnique({ where: { id: 1 } });
    expect(rollout).not.toBeNull();

    const user = await prisma.user.create({
      data: {
        email: `d1-analytics-${randomUUID()}@test.local`,
        phone: `+2010${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Analytics Student',
        passwordHash: 'hash',
        role: 'STUDENT',
      },
    });
    // Simulate ISO-8601 text reviewedAt as written by @prisma/adapter-d1
    const reqId = randomUUID();
    await prisma.rechargeRequest.create({
      data: {
        id: reqId,
        studentId: user.id,
        channel: 'INSTAPAY',
        amountPiastres: 25000,
        transferDate: new Date('2026-12-10T00:00:00.000Z'),
        senderName: 'Analytics Student',
        senderPhone: '+201000000001',
        referenceNorm: 'REF-1',
        status: 'APPROVED',
        idempotencyKey: 'idem-1',
        proofFilename: 'receipt.jpg',
        proofMime: 'image/jpeg',
        proofSize: 1234,
        proofHash: 'hash-1',
      },
    });
    await prisma.$executeRawUnsafe(
      `UPDATE "RechargeRequest" SET "reviewedAt" = '2026-12-10T10:00:00.000+00:00' WHERE "id" = '${reqId}'`,
    );
    const rows = await prisma.$queryRawUnsafe<Array<{ month: string; total: number | bigint }>>(
      `SELECT CASE
         WHEN typeof("reviewedAt") = 'text' THEN substr("reviewedAt", 1, 7)
         ELSE strftime('%Y-%m', "reviewedAt" / 1000, 'unixepoch')
       END AS month,
       SUM("amountPiastres") AS total
       FROM "RechargeRequest" WHERE "status" = 'APPROVED' GROUP BY month`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.month).toBe('2026-12');
    expect(Number(rows[0]!.total)).toBe(25000);
  });

  it('D1-07 & D1-09: purchaseCourse repairs missing Subscription on replay and compensateEntry keeps ledger == balance', async () => {
    const student = await prisma.user.create({
      data: {
        email: `d1-buy-${randomUUID()}@test.local`,
        phone: `+2011${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Buyer',
        passwordHash: 'hash',
        role: 'STUDENT',
      },
    });
    const wallet = await prisma.wallet.create({ data: { userId: student.id, balancePiastres: 100000 } });
    await prisma.walletLedgerEntry.create({
      data: { walletId: wallet.id, amountPiastres: 100000, entryType: 'CREDIT_RECHARGE', refType: 'SEED', refId: student.id },
    });
    const course = await prisma.course.create({
      data: {
        slug: `course-${randomUUID()}`,
        titleAr: 'دورة',
        titleEn: 'Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        status: 'PUBLISHED',
      },
    });
    const plan = await prisma.subscriptionPlan.create({
      data: {
        courseId: course.id,
        currentPricePiastres: 40000,
        durationDays: 30,
        accessMode: 'DURATION',
      },
    });

    // Simulate a crash after Purchase was created but before Subscription was created.
    const idem = `idem-repair-${randomUUID()}`;
    const partialPurchase = await prisma.purchase.create({
      data: {
        studentId: student.id,
        planId: plan.id,
        courseId: course.id,
        pricePiastres: 40000,
        durationDays: 30,
        accessMode: 'DURATION',
        idempotencyKey: idem,
      },
    });
    const repaired = await purchaseCourse(prisma, student.id, { planId: plan.id, idempotencyKey: idem });
    expect(repaired.id).toBe(partialPurchase.id);
    expect(repaired.subscription.id).toBeTruthy();

    // Verify compensateEntry restores balance and keeps reconciledBalance exact.
    const refId = `comp-${randomUUID()}`;
    await postEntry(prisma, wallet.id, -15000, 'DEBIT_PURCHASE', 'PURCHASE', refId);
    await compensateEntry(prisma, wallet.id, -15000, 'PURCHASE', refId);
    const freshWallet = await prisma.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
    expect(freshWallet.balancePiastres).toBe(100000);
    expect(await reconciledBalance(prisma, wallet.id)).toBe(100000);
  });

  it('D1-08: purchasePackage repairs partial nested create (missing items & subscriptions) on idempotent replay', async () => {
    const student = await prisma.user.create({
      data: {
        email: `d1-pkg-${randomUUID()}@test.local`,
        phone: `+2012${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Package Buyer',
        passwordHash: 'hash',
        role: 'STUDENT',
      },
    });
    const subject = await prisma.subject.create({
      data: { slug: `d1-sub-${randomUUID()}`, nameAr: 'فيزياء', nameEn: 'Physics', active: true },
    });
    const teacher = await prisma.teacher.create({
      data: { slug: `d1-tch-${randomUUID()}`, nameAr: 'أحمد', nameEn: 'Ahmed', active: true },
    });
    const courses = await Promise.all(
      [1, 2, 3].map((n) =>
        prisma.course.create({
          data: {
            slug: `pkg-course-${n}-${randomUUID()}`,
            titleAr: `دورة ${n}`,
            titleEn: `Course ${n}`,
            descriptionAr: 'وصف',
            descriptionEn: 'Desc',
            status: 'PUBLISHED',
            publishedAt: new Date(),
            courseKind: 'MONTHLY_EXPLANATION',
            grade: 'FIRST_SECONDARY',
            subjectId: subject.id,
            teacherId: teacher.id,
            academicYear: '2026/2027',
            term: 1,
            teachingMonth: `2026-${String(9 + n).padStart(2, '0')}`,
          },
        }),
      ),
    );
    await prisma.wallet.create({ data: { userId: student.id, balancePiastres: 100000 } });
    const endsAt = new Date(Date.now() + 60 * 86_400_000);
    const pkg = await prisma.coursePackage.create({
      data: {
        titleAr: 'باقة',
        titleEn: 'Bundle',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        grade: 'FIRST_SECONDARY',
        subjectId: subject.id,
        teacherId: teacher.id,
        academicYear: '2026/2027',
        term: 1,
        pricePiastres: 50000,
        endsAt,
        status: 'PUBLISHED',
        version: 1,
        members: {
          create: courses.map((c, idx) => ({
            courseId: c.id,
            position: idx + 1,
            teachingMonth: c.teachingMonth!,
            bindingMode: 'AUTO',
            boundAt: new Date(),
          })),
        },
      },
    });
    // Simulate a partial crash where PackagePurchase has completedAt = null, only 1 of 3 items, and 1 of 3 subscriptions.
    const key = `pkg-idem-${randomUUID()}`;
    const partial = await prisma.packagePurchase.create({
      data: {
        studentId: student.id,
        packageId: pkg.id,
        version: 1,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: 50000,
        endsAt,
        idempotencyKey: key,
        completedAt: null,
        items: {
          create: [
            {
              courseId: courses[0]!.id,
              titleAr: courses[0]!.titleAr,
              titleEn: courses[0]!.titleEn,
              position: 1,
              grade: 'FIRST_SECONDARY',
              subjectId: subject.id,
              teacherId: teacher.id,
              academicYear: '2026/2027',
              term: 1,
              teachingMonth: courses[0]!.teachingMonth!,
            },
          ],
        },
        subscriptions: {
          create: [{ studentId: student.id, courseId: courses[0]!.id, startsAt: new Date(), expiresAt: endsAt }],
        },
      },
    });

    const healed = await purchasePackage(prisma, student.id, {
      packageId: pkg.id,
      expectedVersion: 1,
      idempotencyKey: key,
    });
    expect(healed.id).toBe(partial.id);
    expect(healed.completedAt).not.toBeNull();
    expect(healed.items).toHaveLength(3);
    expect(healed.subscriptions).toHaveLength(3);
  });

  it('D1-02 & D1-10 & D1-14: batch-materializes and cleans up 120 notifications without hitting D1 100-param limit', async () => {
    const users = await Promise.all(
      Array.from({ length: 120 }, (_, i) =>
        prisma.user.create({
          data: {
            email: `fanout-${i}-${randomUUID()}@test.local`,
            phone: `+2015${String(10000000 + i * 7 + Math.floor(Math.random() * 5)).slice(0, 8)}`,
            displayName: `User ${i}`,
            passwordHash: 'hash',
            role: 'STUDENT',
          },
        }),
      ),
    );
    const now = new Date();
    const event = await prisma.notificationEvent.create({
      data: {
        eventKey: `batch-test-${randomUUID()}`,
        type: 'ADMIN_ANNOUNCEMENT',
        recordedAt: now,
        occurredAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
        nextAttemptAt: now,
        customTitleAr: 'إعلان',
        customTitleEn: 'Notice',
        customBodyAr: 'محتوى',
        customBodyEn: 'Body',
      },
    });
    await prisma.notificationAudience.createMany({
      data: users.map((u) => ({ eventId: event.id, recipientId: u.id })),
    });

    const created = await materializeNotificationsBatch(
      prisma,
      event.id,
      users.map((u) => u.id),
      () => now.getTime(),
    );
    expect(created).toBe(120);

    // Expire all 120 and run cleanupNotifications with limit = 120 (>100 bind params if unchunked).
    const past = new Date(now.getTime() - 1000);
    await prisma.notification.updateMany({ where: { eventId: event.id }, data: { expiresAt: past } });
    const removed = await cleanupNotifications(prisma, () => now.getTime(), 120);
    expect(removed).toBe(120);
  });

  it('D1-28: prefix-scoped assertLessonUnlocked matches lessonLocks across locked, pending-review, and preserved-unlock states', async () => {
    const student = await prisma.user.create({
      data: {
        email: `prog-${randomUUID()}@test.local`,
        phone: `+2016${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Learner',
        passwordHash: 'hash',
        role: 'STUDENT',
      },
    });
    const course = await prisma.course.create({
      data: {
        slug: `prog-course-${randomUUID()}`,
        titleAr: 'برمجة',
        titleEn: 'Programming',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        status: 'PUBLISHED',
      },
    });
    const sec1 = await prisma.courseSection.create({
      data: { courseId: course.id, titleAr: 'قسم 1', titleEn: 'S1', position: 1 },
    });
    const sec2 = await prisma.courseSection.create({
      data: { courseId: course.id, titleAr: 'قسم 2', titleEn: 'S2', position: 2 },
    });
    const l1 = await prisma.lesson.create({
      data: { sectionId: sec1.id, titleAr: 'درس 1', titleEn: 'L1', position: 1 },
    });
    const l2 = await prisma.lesson.create({
      data: { sectionId: sec1.id, titleAr: 'درس 2', titleEn: 'L2', position: 2 },
    });
    const l3 = await prisma.lesson.create({
      data: { sectionId: sec2.id, titleAr: 'درس 3', titleEn: 'L3', position: 1 },
    });
    const content = {
      titleAr: 'واجب',
      titleEn: 'Task',
      questions: [{ id: 'q1', type: 'ESSAY', promptAr: 'اكتب', promptEn: 'Write' }],
    };
    const assessment = await prisma.assessment.create({
      data: {
        lessonId: l1.id,
        kind: 'QUIZ',
        status: 'PUBLISHED',
        required: true,
        version: 1,
        content,
      },
    });
    const ver = await prisma.assessmentVersion.create({
      data: { assessmentId: assessment.id, version: 1, content },
    });

    // 1. Before submit: l1 unlocked, l2 & l3 locked (matches lessonLocks).
    const locksBefore = await lessonLocks(prisma, student.id, course.id);
    expect(locksBefore.get(l1.id)).toEqual([]);
    expect(locksBefore.get(l2.id)).toEqual([assessment.id]);
    expect(locksBefore.get(l3.id)).toEqual([assessment.id]);
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l1.id)).resolves.toBeUndefined();
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l2.id)).rejects.toThrow(/Pass the required assessments/);
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l3.id)).rejects.toThrow(/Pass the required assessments/);

    // 2. PENDING_REVIEW submission provisionally unlocks l2 & l3.
    const sub = await prisma.assessmentSubmission.create({
      data: {
        studentId: student.id,
        assessmentId: assessment.id,
        versionId: ver.id,
        idempotencyKey: `sub-${randomUUID()}`,
        inputHash: 'hash',
        answers: [],
        state: 'PENDING_REVIEW',
      },
    });
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l2.id)).resolves.toBeUndefined();
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l3.id)).resolves.toBeUndefined();

    // 3. Rejection re-locks l2 & l3.
    await prisma.assessmentSubmission.update({ where: { id: sub.id }, data: { state: 'INCORRECT' } });
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l2.id)).rejects.toThrow(/Pass the required assessments/);
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l3.id)).rejects.toThrow(/Pass the required assessments/);

    // 4. PreservedLessonUnlock on l2 waives l1's requirement for both l2 and l3.
    await prisma.preservedLessonUnlock.create({ data: { studentId: student.id, lessonId: l2.id } });
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l2.id)).resolves.toBeUndefined();
    await expect(assertLessonUnlocked(prisma, student.id, course.id, l3.id)).resolves.toBeUndefined();
  });

  it('RISK-05: anonymizeStudent enforces step-up auth, scrubs PII, revokes access, preserves financial ledger, and audits cleanly', async () => {
    const pepper = 'integration-pepper-secret-at-least-32-chars';
    const argon2 = { memoryKb: 1024, timeCost: 1, parallelism: 1, iterations: 1000, pepper };
    const adminPassword = 'AdminStepUpPassword123!';
    const adminHash = await hashPassword(adminPassword, argon2);
    const studentHash = await hashPassword('StudentPassword123!', argon2);

    const admin = await prisma.user.create({
      data: {
        email: `admin-anon-${randomUUID()}@test.local`,
        phone: `+2010${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Admin Operator',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
    });
    const student = await prisma.user.create({
      data: {
        email: `student-anon-${randomUUID()}@test.local`,
        phone: `+2011${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Real Student Name',
        passwordHash: studentHash,
        role: 'STUDENT',
        studentProfile: {
          create: {
            parentPhone: '+201299998888',
            nationalIdCipher: 'encrypted-secret-blob',
            nationalIdFingerprint: `fp-${randomUUID()}`,
            nationalIdLast4: '4567',
            schoolYear: 'SECONDARY_3',
            governorate: 'CAIRO',
            schoolName: 'Al-Orman High School',
          },
        },
      },
    });

    // Active session + refresh token + wallet + ledger + purchase + subscription + playback + proof
    const session = await prisma.authSession.create({
      data: {
        userId: student.id,
        csrfHash: 'csrf-hash',
        absoluteExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await prisma.refreshToken.create({
      data: { sessionId: session.id, tokenHash: `rt-${randomUUID()}` },
    });
    const resetTok = await prisma.passwordResetToken.create({
      data: {
        userId: student.id,
        tokenHash: `prt-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 1_800_000),
        requestedIp: '203.0.113.42',
      },
    });

    const wallet = await prisma.wallet.create({
      data: { userId: student.id, balancePiastres: 60000 },
    });
    await prisma.walletLedgerEntry.create({
      data: {
        walletId: wallet.id,
        amountPiastres: 100000,
        entryType: 'CREDIT_RECHARGE',
        refType: 'RECHARGE',
        refId: `rec-${randomUUID()}`,
      },
    });
    await prisma.walletLedgerEntry.create({
      data: {
        walletId: wallet.id,
        amountPiastres: -40000,
        entryType: 'DEBIT_PURCHASE',
        refType: 'PURCHASE',
        refId: `pur-${randomUUID()}`,
      },
    });

    const course = await prisma.course.create({
      data: {
        slug: `anon-course-${randomUUID()}`,
        titleAr: 'دورة',
        titleEn: 'Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        status: 'PUBLISHED',
      },
    });
    const sec = await prisma.courseSection.create({
      data: { courseId: course.id, titleAr: 'قسم', titleEn: 'Sec', position: 1 },
    });
    const les = await prisma.lesson.create({
      data: { sectionId: sec.id, titleAr: 'درس', titleEn: 'Lesson', position: 1 },
    });
    const plan = await prisma.subscriptionPlan.create({
      data: {
        courseId: course.id,
        currentPricePiastres: 40000,
        durationDays: 30,
        accessMode: 'DURATION',
      },
    });
    const purchase = await prisma.purchase.create({
      data: {
        studentId: student.id,
        planId: plan.id,
        courseId: course.id,
        pricePiastres: 40000,
        durationDays: 30,
        accessMode: 'DURATION',
        idempotencyKey: `anon-pur-${randomUUID()}`,
      },
    });
    const sub = await prisma.subscription.create({
      data: {
        studentId: student.id,
        courseId: course.id,
        purchaseId: purchase.id,
        startsAt: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const playback = await prisma.playbackReference.create({
      data: {
        studentId: student.id,
        lessonId: les.id,
        courseId: course.id,
        externalSessionId: `ext-sess-${randomUUID()}`,
        externalAssetId: `ext-asset-${randomUUID()}`,
        provider: 'NO_DRM',
        status: 'ACTIVE',
        tokenExpiresAt: new Date(Date.now() + 300_000),
        sessionExpiresAt: new Date(Date.now() + 600_000),
      },
    });
    const proofKey = `recharge-proofs/${randomUUID()}`;
    await prisma.materialObject.create({ data: { storageKey: proofKey, state: 'LIVE' } });
    const reqRow = await prisma.rechargeRequest.create({
      data: {
        studentId: student.id,
        amountPiastres: 100000,
        channel: 'INSTAPAY',
        referenceNorm: `REF-ANON-${randomUUID()}`,
        senderName: 'Real Student Name',
        senderPhone: '+201100000001',
        transferDate: new Date(),
        proofFilename: 'proof.jpg',
        proofMime: 'image/jpeg',
        proofSize: 42,
        proofHash: 'abc123',
        status: 'APPROVED',
        idempotencyKey: `anon-rec-${randomUUID()}`,
        proof: {
          create: {
            bytes: Buffer.from('raw-proof-bytes'),
            storageKey: proofKey,
            mime: 'image/jpeg',
            size: 15,
            hash: 'abc123',
          },
        },
      },
    });

    const deletedStorageKeys: string[] = [];
    const ctx: IdentityContext = {
      prisma,
      redis: new InMemoryCache(),
      storage: {
        deleteObject: async (k: string) => {
          deletedStorageKeys.push(k);
        },
      } as unknown as IdentityContext['storage'],
      auth: {
        secret: 'test-secret-that-is-at-least-32-chars-long',
        issuer: 'test',
        audience: 'test',
        allowedOrigins: ['https://fayqedu.com'],
        cookieSecure: true,
        argon2,
      },
    };

    // Wrong admin password rejected with 403 INVALID_ADMIN_PASSWORD
    await expect(
      anonymizeStudent(ctx, admin.id, student.id, {
        adminPassword: 'WrongPassword123!',
        reason: 'Guardian requested deletion',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'INVALID_ADMIN_PASSWORD' });

    // Non-student target (admin) rejected with 403 FORBIDDEN
    await expect(
      anonymizeStudent(ctx, admin.id, admin.id, {
        adminPassword,
        reason: 'Invalid attempt on admin',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Valid anonymization succeeds
    const res = await anonymizeStudent(ctx, admin.id, student.id, {
      adminPassword,
      reason: 'Student data deletion request #42',
    });
    expect(res.studentId).toBe(student.id);
    expect(res.revokedSessions).toBe(1);
    expect(res.revokedSubscriptions).toBe(1);
    expect(res.deletedProofCount).toBe(1);
    expect(deletedStorageKeys).toEqual([proofKey]);

    // Repeat call returns 409 STUDENT_ALREADY_ANONYMIZED
    await expect(
      anonymizeStudent(ctx, admin.id, student.id, {
        adminPassword,
        reason: 'Duplicate request',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'STUDENT_ALREADY_ANONYMIZED' });

    // Verify User + StudentProfile scrubbed
    const scrubbedUser = await prisma.user.findUniqueOrThrow({ where: { id: student.id } });
    expect(scrubbedUser.email).toBe(`deleted-${student.id}@anonymized.invalid`);
    expect(scrubbedUser.phone).toMatch(/^\+20000\d{10}$/);
    expect(scrubbedUser.displayName).toBe('Deleted Student');
    expect(scrubbedUser.disabledAt).not.toBeNull();
    expect(scrubbedUser.disabledReason).toBe('anonymized');
    expect(scrubbedUser.passwordHash).not.toBe(studentHash);

    const scrubbedProfile = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: student.id } });
    expect(scrubbedProfile.parentPhone).toBe('+20000000000');
    expect(scrubbedProfile.nationalIdCipher).toBeNull();
    expect(scrubbedProfile.nationalIdFingerprint).toBeNull();
    expect(scrubbedProfile.nationalIdLast4).toBeNull();
    expect(scrubbedProfile.schoolName).toBeNull();

    // Verify sessions, refresh tokens, subscriptions, and playback revoked/terminated
    const freshSession = await prisma.authSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(freshSession.revokedAt).not.toBeNull();
    const unconsumed = await prisma.refreshToken.count({ where: { sessionId: session.id, consumed: false } });
    expect(unconsumed).toBe(0);
    const freshResetTok = await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: resetTok.id } });
    expect(freshResetTok.usedAt).not.toBeNull();
    expect(freshResetTok.requestedIp).toBeNull();
    const freshSub = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(freshSub.revokedAt).not.toBeNull();
    expect(freshSub.revokedReason).toBe('account_anonymized');
    const freshPlayback = await prisma.playbackReference.findUniqueOrThrow({ where: { id: playback.id } });
    expect(freshPlayback.status).toBe('TERMINATED');

    // Verify RechargeProof cleared & RechargeRequest PII scrubbed while financial ledger/purchases preserved
    const freshProof = await prisma.rechargeProof.findUniqueOrThrow({ where: { requestId: reqRow.id } });
    expect(freshProof.bytes).toBeNull();
    expect(freshProof.storageKey).toBeNull();
    expect(freshProof.cleanedAt).not.toBeNull();
    const freshReq = await prisma.rechargeRequest.findUniqueOrThrow({ where: { id: reqRow.id } });
    expect(freshReq.senderName).toBe('Deleted Student');
    expect(freshReq.senderPhone).toBe('+20000000000');
    expect(freshReq.proofFilename).toBe('redacted');
    expect(await prisma.materialObject.findUnique({ where: { storageKey: proofKey } })).toBeNull();

    expect(await reconciledBalance(prisma, wallet.id)).toBe(60000);
    expect(await prisma.purchase.count({ where: { studentId: student.id } })).toBe(1);

    // Verify AuditEvent recorded with entityType='User' and zero PII
    const auditRow = await prisma.auditEvent.findFirst({
      where: { action: 'STUDENT_ANONYMIZED', entityType: 'User', entityId: student.id },
    });
    expect(auditRow).not.toBeNull();
    expect(auditRow!.actorUserId).toBe(admin.id);
    const serializedAudit = JSON.stringify(auditRow);
    expect(serializedAudit).not.toContain('Real Student Name');
    expect(serializedAudit).not.toContain('Al-Orman');
    expect(serializedAudit).not.toContain('+201299998888');
  });
});
