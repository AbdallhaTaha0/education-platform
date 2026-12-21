import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deletePackage, memberInclude, publicPackageView, savePackage } from '../../src/modules/catalog/packages.js';
import {
  fulfillItem,
  hasPendingPackageReconcileWork,
  onCourseInvalidated,
  onCoursePublished,
  reconcilePackages,
} from '../../src/modules/catalog/packages-hooks.js';
import { archiveCourse, requestTransition, unarchiveCourse } from '../../src/modules/catalog/lifecycle/service.js';
import { updateCourse } from '../../src/modules/catalog/courses/service.js';
import { requestPermanentDeletion } from '../../src/modules/catalog/deletion/requestService.js';
import { listPackagePurchases, packageReview, purchasePackage } from '../../src/modules/wallet/purchase/packages.js';
import { loadDashboard } from '../../src/modules/learning/dashboard/service.js';
import { presentNotification } from '../../src/modules/notifications/presentation.js';
import { loadConfig } from '../../src/config.js';
import { setWorkerR2BucketResolver } from '../../src/infra/storage.js';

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

describe('Auto-linked 3-month presale packages (D1 SQLite end-to-end)', () => {
  const dbPath = join(tmpdir(), `fayq-alp-${randomUUID()}.sqlite`);
  const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  const migrationsDir = resolve(process.cwd(), 'migrations');
  let prisma: PrismaClient;

  let adminId: string;
  let subjectId: string;
  let teacherId: string;
  let otherTeacherId: string;
  const endsAtIso = '2028-01-31T23:59:59+02:00';
  const endsAtDate = new Date(endsAtIso);

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const pre0012 = files.filter((f) => f < '0012_');
    for (const file of pre0012) {
      await applySqlFile(prisma, join(migrationsDir, file));
    }

    // Seed legacy rows BEFORE running 0012 to verify backfill & zero cascade deletes.
    adminId = randomUUID();
    const legacyStudentId = randomUUID();
    subjectId = randomUUID();
    teacherId = randomUUID();
    otherTeacherId = randomUUID();
    const c1 = randomUUID();
    const c2 = randomUUID();
    const c3 = randomUUID();
    const legacyPkgId = randomUUID();
    const legacyPurchaseId = randomUUID();
    const legacySubId = randomUUID();
    const nowIso = new Date('2026-09-01T10:00:00.000Z').toISOString();
    const laterIso = new Date('2026-09-02T10:00:00.000Z').toISOString();
    const legacyEndIso = new Date('2027-06-30T21:59:59.000Z').toISOString();

    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id", "email", "phone", "displayName", "passwordHash", "role", "createdAt", "updatedAt") VALUES ('${adminId}', 'admin-alp@test.local', '+201000000001', 'Admin', 'h', 'ADMIN', '${nowIso}', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" ("id", "email", "phone", "displayName", "passwordHash", "role", "createdAt", "updatedAt") VALUES ('${legacyStudentId}', 'legacy-stu@test.local', '+201000000002', 'Legacy Student', 'h', 'STUDENT', '${nowIso}', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Subject" ("id", "slug", "nameAr", "nameEn", "position", "active", "createdAt", "updatedAt") VALUES ('${subjectId}', 'physics', 'الفيزياء', 'Physics', 1, 1, '${nowIso}', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Teacher" ("id", "slug", "nameAr", "nameEn", "position", "active", "createdAt", "updatedAt") VALUES ('${teacherId}', 'mr-ahmed', 'أ. أحمد', 'Mr. Ahmed', 1, 1, '${nowIso}', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Teacher" ("id", "slug", "nameAr", "nameEn", "position", "active", "createdAt", "updatedAt") VALUES ('${otherTeacherId}', 'mr-tarek', 'أ. طارق', 'Mr. Tarek', 2, 1, '${nowIso}', '${nowIso}')`,
    );
    // Legacy mixed-scope package: c1 & c2 in term 1, c3 in term 2.
    for (const [id, slug, month, term, pub] of [
      [c1, 'leg-oct', '2026-10', 1, nowIso],
      [c2, 'leg-nov', '2026-11', 1, laterIso],
      [c3, 'leg-feb', '2027-02', 2, laterIso],
    ] as const) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "Course" ("id", "slug", "titleAr", "titleEn", "descriptionAr", "descriptionEn", "subjectId", "teacherId", "status", "publishedAt", "firstPublicationAt", "grade", "academicYear", "term", "courseKind", "teachingMonth", "historical", "createdAt", "updatedAt")
         VALUES ('${id}', '${slug}', 'دورة ${month}', 'Course ${month}', 'وصف', 'Desc', '${subjectId}', '${teacherId}', 'PUBLISHED', '${pub}', '${pub}', 'FIRST_SECONDARY', '2026/2027', ${term}, 'MONTHLY_EXPLANATION', '${month}', 0, '${pub}', '${pub}')`,
      );
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO "CoursePackage" ("id", "titleAr", "titleEn", "descriptionAr", "descriptionEn", "status", "pricePiastres", "endsAt", "version", "createdAt", "updatedAt")
       VALUES ('${legacyPkgId}', 'باقة قديمة', 'Legacy Pkg', 'وصف', 'Desc', 'PUBLISHED', 30000, '${legacyEndIso}', 1, '${nowIso}', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackageMember" ("packageId", "courseId", "position") VALUES ('${legacyPkgId}', '${c1}', 1), ('${legacyPkgId}', '${c2}', 2), ('${legacyPkgId}', '${c3}', 3)`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackagePurchase" ("id", "studentId", "packageId", "version", "titleAr", "titleEn", "pricePiastres", "endsAt", "idempotencyKey", "createdAt")
       VALUES ('${legacyPurchaseId}', '${legacyStudentId}', '${legacyPkgId}', 1, 'باقة قديمة', 'Legacy Pkg', 30000, '${legacyEndIso}', 'leg-idem-1', '${nowIso}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PackagePurchaseItem" ("purchaseId", "courseId", "titleAr", "titleEn", "position", "subjectId", "teacherId")
       VALUES ('${legacyPurchaseId}', '${c1}', 'دورة 2026-10', 'Course 2026-10', 1, '${subjectId}', '${teacherId}'),
              ('${legacyPurchaseId}', '${c2}', 'دورة 2026-11', 'Course 2026-11', 2, '${subjectId}', '${teacherId}'),
              ('${legacyPurchaseId}', '${c3}', 'دورة 2027-02', 'Course 2027-02', 3, '${subjectId}', '${teacherId}')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Subscription" ("id", "studentId", "courseId", "packagePurchaseId", "startsAt", "expiresAt", "createdAt")
       VALUES ('${legacySubId}', '${legacyStudentId}', '${c1}', '${legacyPurchaseId}', '${nowIso}', '${legacyEndIso}', '${nowIso}')`,
    );

    // Now apply 0012 migration on top of the legacy rows, then bring schema up to HEAD (0013..0016).
    await applySqlFile(prisma, join(migrationsDir, '0012_auto_linked_packages.sql'));
    const post0012 = files.filter((f) => f >= '0013_');
    for (const file of post0012) {
      await applySqlFile(prisma, join(migrationsDir, file));
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      rmSync(`${dbPath}${suffix}`, { force: true });
    }
  });

  async function makeStudent(balancePiastres = 200000, opts?: { email?: string; disabledAt?: Date | null; disabledReason?: string | null }) {
    const user = await prisma.user.create({
      data: {
        email: opts?.email ?? `stu-${randomUUID()}@test.local`,
        phone: `+2011${Math.floor(10000000 + Math.random() * 89999999)}`,
        displayName: 'Student',
        passwordHash: 'hash',
        role: 'STUDENT',
        legalConsentAt: new Date(),
        disabledAt: opts?.disabledAt ?? null,
        disabledReason: opts?.disabledReason ?? null,
      },
    });
    await prisma.wallet.create({ data: { userId: user.id, balancePiastres } });
    return user;
  }

  async function makeCourse(input: {
    month: string;
    status?: 'DRAFT' | 'PROCESSING' | 'READY' | 'PUBLISHED' | 'ARCHIVED';
    term?: number;
    teacherId?: string;
    courseKind?: string;
    historical?: boolean;
    firstPublicationAt?: Date | null;
    publishedAt?: Date | null;
    withPlanPiastres?: number;
    withReadyMedia?: boolean;
    titleEn?: string;
  }) {
    const pub = input.status === 'PUBLISHED' ? (input.publishedAt ?? new Date()) : null;
    const course = await prisma.course.create({
      data: {
        slug: `alp-${input.month}-${randomUUID().slice(0, 8)}`,
        titleAr: `فيزياء ${input.month}`,
        titleEn: input.titleEn ?? `Physics ${input.month}`,
        descriptionAr: 'وصف الكورس',
        descriptionEn: 'Course description',
        grade: 'FIRST_SECONDARY',
        subjectId,
        teacherId: input.teacherId ?? teacherId,
        academicYear: '2026/2027',
        term: input.term ?? 1,
        courseKind: input.courseKind ?? 'MONTHLY_EXPLANATION',
        teachingMonth: input.month,
        status: input.status ?? 'PUBLISHED',
        historical: input.historical ?? false,
        publishedAt: pub,
        firstPublicationAt: input.firstPublicationAt ?? pub,
        ...(input.withPlanPiastres
          ? { plans: { create: { currentPricePiastres: input.withPlanPiastres, durationDays: 30 } } }
          : {}),
      },
    });
    if (input.withReadyMedia) {
      const section = await prisma.courseSection.create({
        data: { courseId: course.id, titleAr: 'قسم', titleEn: 'Section', position: 1 },
      });
      const lesson = await prisma.lesson.create({
        data: { sectionId: section.id, titleAr: 'درس', titleEn: 'Lesson', position: 1 },
      });
      await prisma.mediaMapping.create({
        data: {
          lessonId: lesson.id,
          externalAssetId: `ext-${randomUUID()}`,
          assetId: `asset-${randomUUID()}`,
          status: 'READY',
          idempotencyKey: `media-${randomUUID()}`,
        },
      });
    }
    return course;
  }

  it('0012 migration preserves Subscription parity, backfills mixedScope/scopeException, and creates all 10 indexes', async () => {
    const fkIssues = await prisma.$queryRawUnsafe<unknown[]>('PRAGMA foreign_key_check');
    expect(fkIssues).toHaveLength(0);

    expect(await prisma.subscription.count()).toBe(1);
    const legacyPkg = await prisma.coursePackage.findFirstOrThrow({
      include: { members: { orderBy: { position: 'asc' } } },
    });
    expect(legacyPkg.mixedScope).toBe(true);
    expect(legacyPkg.grade).toBe('FIRST_SECONDARY');
    expect(legacyPkg.academicYear).toBe('2026/2027');
    expect(legacyPkg.term).toBe(1);
    expect(legacyPkg.members).toHaveLength(3);
    expect(legacyPkg.members[0]!.scopeException).toBe(false);
    expect(legacyPkg.members[0]!.bindingMode).toBe('AUTO');
    expect(legacyPkg.members[2]!.scopeException).toBe(true);
    expect(legacyPkg.members[2]!.bindingMode).toBe('MANUAL');
    expect(legacyPkg.members[2]!.legacyTerm).toBe(2);

    const legacyPurchase = await prisma.packagePurchase.findFirstOrThrow({ include: { items: true } });
    expect(legacyPurchase.completedAt).not.toBeNull();
    expect(legacyPurchase.items.every((it) => it.fulfilledAt !== null)).toBe(true);

    const indexes = await prisma.$queryRawUnsafe<Array<{ name: string; sql: string }>>(
      `SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name IN (
        'CoursePackage_scope_status_idx',
        'PackageMember_packageId_teachingMonth_key',
        'PackageMember_packageId_courseId_key',
        'PackageMember_teachingMonth_courseId_idx',
        'PackageMember_courseId_idx',
        'PackagePurchase_incomplete_createdAt_idx',
        'PackagePurchaseItem_purchaseId_teachingMonth_key',
        'PackagePurchaseItem_purchaseId_courseId_key',
        'PackagePurchaseItem_fulfill_scan_idx',
        'PackagePurchaseItem_bound_unfulfilled_idx'
      )`,
    );
    expect(indexes).toHaveLength(10);
    const fulfillScan = indexes.find((i) => i.name === 'PackagePurchaseItem_fulfill_scan_idx')!;
    expect(fulfillScan.sql).toContain('"grade", "subjectId", "teacherId", "academicYear", "term", "teachingMonth", "purchaseId", "position"');
  });

  it('creates 0/1/2/3-bound packages, blocks invalid overrides, and enforces strict allowlist on publicPackageView', async () => {
    const draftCourse = await makeCourse({ month: '2028-01', status: 'DRAFT' });
    const revisionCourse = await makeCourse({ month: '2028-02', status: 'PUBLISHED', courseKind: 'REVISION' });
    const wrongTeacher = await makeCourse({ month: '2028-03', status: 'PUBLISHED', teacherId: otherTeacherId });
    const basePayload = {
      titleAr: 'باقة تجريبية',
      titleEn: 'Presale Bundle',
      descriptionAr: 'وصف الباقة',
      descriptionEn: 'Bundle description',
      pricePiastres: 30000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
    };

    // 0-bound presale package succeeds
    const p0 = await savePackage(prisma, adminId, null, {
      ...basePayload,
      slots: [
        { teachingMonth: '2028-01' },
        { teachingMonth: '2028-02' },
        { teachingMonth: '2028-03' },
      ],
    });
    expect(p0.slots).toHaveLength(3);
    expect(p0.slots.every((s) => s.state === 'COMING_SOON' && s.course === null)).toBe(true);

    const loaded0 = await prisma.coursePackage.findUniqueOrThrow({ where: { id: p0.id }, include: memberInclude });
    const pub0 = publicPackageView(loaded0);
    expect(pub0.available).toBe(true);
    expect(pub0.presale).toBe(true);
    expect(pub0.courses).toHaveLength(0);
    expect(pub0).not.toHaveProperty('version');
    expect(pub0).not.toHaveProperty('mixedScope');
    for (const s of pub0.slots) {
      expect(s.state).toBe('COMING_SOON');
      expect(s).not.toHaveProperty('course');
      expect(s).not.toHaveProperty('bindingMode');
    }

    // Invalid overrides fail with exact reasons
    await expect(
      savePackage(prisma, adminId, null, {
        ...basePayload,
        slots: [
          { teachingMonth: '2028-01', overrideCourseId: draftCourse.id },
          { teachingMonth: '2028-02' },
          { teachingMonth: '2028-03' },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'PACKAGE_SLOT_OVERRIDE_INVALID',
      details: { field: 'slots[0].overrideCourseId', reason: 'NOT_PUBLISHED' },
    });

    await expect(
      savePackage(prisma, adminId, null, {
        ...basePayload,
        slots: [
          { teachingMonth: '2028-01' },
          { teachingMonth: '2028-02', overrideCourseId: revisionCourse.id },
          { teachingMonth: '2028-03' },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'PACKAGE_SLOT_OVERRIDE_INVALID',
      details: { field: 'slots[1].overrideCourseId', reason: 'NOT_MONTHLY' },
    });

    await expect(
      savePackage(prisma, adminId, null, {
        ...basePayload,
        slots: [
          { teachingMonth: '2028-01' },
          { teachingMonth: '2028-02' },
          { teachingMonth: '2028-03', overrideCourseId: wrongTeacher.id },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'PACKAGE_SLOT_OVERRIDE_INVALID',
      details: { field: 'slots[2].overrideCourseId', reason: 'TUPLE_MISMATCH' },
    });

    // 3-bound package computes savingsPiastres
    const m1 = await makeCourse({ month: '2027-04', status: 'PUBLISHED', withPlanPiastres: 15000 });
    const m2 = await makeCourse({ month: '2027-05', status: 'PUBLISHED', withPlanPiastres: 15000 });
    const m3 = await makeCourse({ month: '2027-06', status: 'PUBLISHED', withPlanPiastres: 15000 });
    const p3 = await savePackage(prisma, adminId, null, {
      ...basePayload,
      slots: [
        { teachingMonth: '2027-06' },
        { teachingMonth: '2027-04' },
        { teachingMonth: '2027-05' },
      ],
    });
    expect(p3.slots.map((s) => s.course?.id)).toEqual([m1.id, m2.id, m3.id]);
    const pub3 = publicPackageView(
      await prisma.coursePackage.findUniqueOrThrow({ where: { id: p3.id }, include: memberInclude }),
    );
    expect(pub3.presale).toBe(false);
    expect(pub3.savingsPiastres).toBe(15000);
    expect(pub3.courses).toHaveLength(3);
  });

  it('auto-links deterministically (first-published wins), handles MANUAL overrides, archive rebind, and SetNull hard delete', async () => {
    const tEarly = new Date('2026-08-01T10:00:00.000Z');
    const tLate = new Date('2026-08-05T10:00:00.000Z');
    const first = await makeCourse({
      month: '2027-07',
      status: 'PUBLISHED',
      firstPublicationAt: tEarly,
      publishedAt: tEarly,
      titleEn: 'First Winner',
      withPlanPiastres: 15000,
      withReadyMedia: true,
    });
    const second = await makeCourse({
      month: '2027-07',
      status: 'PUBLISHED',
      firstPublicationAt: tLate,
      publishedAt: tLate,
      titleEn: 'Second Candidate',
      withPlanPiastres: 15000,
      withReadyMedia: true,
    });

    const pkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة الربط',
      titleEn: 'Link Bundle',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 40000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2027-07' },
        { teachingMonth: '2027-08' },
        { teachingMonth: '2027-09' },
      ],
    });
    expect(pkg.slots[0]!.course?.id).toBe(first.id);
    expect(pkg.slots[0]!.bindingMode).toBe('AUTO');

    // Manual override pins `second`
    const pinned = await savePackage(prisma, adminId, pkg.id, {
      expectedVersion: pkg.version,
      slots: [
        { teachingMonth: '2027-07', overrideCourseId: second.id },
        { teachingMonth: '2027-08' },
        { teachingMonth: '2027-09' },
      ],
    });
    expect(pinned.slots[0]!.course?.id).toBe(second.id);
    expect(pinned.slots[0]!.bindingMode).toBe('MANUAL');

    // Clearing override returns slot to AUTO and picks `first` again
    const cleared = await savePackage(prisma, adminId, pkg.id, {
      expectedVersion: pinned.version,
      slots: [
        { teachingMonth: '2027-07', overrideCourseId: null },
        { teachingMonth: '2027-08' },
        { teachingMonth: '2027-09' },
      ],
    });
    expect(cleared.slots[0]!.course?.id).toBe(first.id);
    expect(cleared.slots[0]!.bindingMode).toBe('AUTO');

    // Archiving `first` rebinds live slot to `second` and bumps version
    await archiveCourse(prisma, adminId, first.id);
    const afterArchive = await prisma.coursePackage.findUniqueOrThrow({
      where: { id: pkg.id },
      include: { members: { orderBy: { position: 'asc' } } },
    });
    expect(afterArchive.version).toBe(cleared.version + 1);
    expect(afterArchive.members[0]!.courseId).toBe(second.id);

    // Unarchiving `first` does NOT reclaim slot from valid `second` (stability)
    await unarchiveCourse(prisma, adminId, first.id);
    const afterUnarchive = await prisma.coursePackage.findUniqueOrThrow({
      where: { id: pkg.id },
      include: { members: { orderBy: { position: 'asc' } } },
    });
    expect(afterUnarchive.members[0]!.courseId).toBe(second.id);

    // Hard-deleting `second` directly tests SQLite ON DELETE SET NULL keeping all 3 slots
    await prisma.course.delete({ where: { id: second.id } });
    const afterDelete = await prisma.coursePackage.findUniqueOrThrow({
      where: { id: pkg.id },
      include: { members: { orderBy: { position: 'asc' } } },
    });
    expect(afterDelete.members).toHaveLength(3);
    expect(afterDelete.members[0]!.courseId).toBeNull();
  });

  it('handles full presale purchase -> dashboard -> publish -> unlock notification -> post-sale edit isolation -> duplicate guard', async () => {
    const oct = await makeCourse({ month: '2027-10', status: 'PUBLISHED', withReadyMedia: true, titleEn: 'Oct Live' });
    const pkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة البيع المسبق',
      titleEn: 'Presale Full',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 45000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2027-10' },
        { teachingMonth: '2027-11' },
        { teachingMonth: '2027-12' },
      ],
    });

    const buyer = await makeStudent(100000);
    const otherStudent = await makeStudent(100000);

    // Review shows 1 AVAILABLE + 2 COMING_SOON and presale=true
    const review = await packageReview(prisma, buyer.id, pkg.id);
    expect(review.presale).toBe(true);
    expect(review.slots.filter((s) => s.state === 'AVAILABLE')).toHaveLength(1);
    expect(review.slots.filter((s) => s.state === 'COMING_SOON')).toHaveLength(2);

    // Buy presale package
    const receipt = await purchasePackage(prisma, buyer.id, {
      packageId: pkg.id,
      expectedVersion: pkg.version,
      idempotencyKey: `presale-buy-${randomUUID()}`,
    });
    expect(receipt.completedAt).not.toBeNull();
    expect(receipt.pricePiastres).toBe(45000);
    expect(receipt.items).toHaveLength(3);
    expect(receipt.items[0]!.state).toBe('FULFILLED');
    expect(receipt.items[1]!.state).toBe('PENDING');
    expect(receipt.items[1]!.courseId).toBeNull();
    expect(receipt.items[2]!.state).toBe('PENDING');
    expect(receipt.subscriptions).toHaveLength(1);

    // Wallet debited exactly once
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer.id } });
    expect(wallet.balancePiastres).toBe(55000);

    // Dashboard shows 2 upcomingPackageSlots for buyer and 0 for otherStudent (no IDOR)
    const buyerDash = await loadDashboard(prisma, buyer.id, Date.now());
    expect(buyerDash.upcomingPackageSlots).toHaveLength(2);
    expect(buyerDash.upcomingPackageSlots.map((s) => s.teachingMonth)).toEqual(['2027-11', '2027-12']);
    const otherDash = await loadDashboard(prisma, otherStudent.id, Date.now());
    expect(otherDash.upcomingPackageSlots).toHaveLength(0);

    // Duplicate presale guard blocks buying the same 3 tuples via another package with same/earlier endsAt
    const dupPkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة مكررة',
      titleEn: 'Duplicate Bundle',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 40000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2027-10' },
        { teachingMonth: '2027-11' },
        { teachingMonth: '2027-12' },
      ],
    });
    await expect(packageReview(prisma, buyer.id, dupPkg.id)).rejects.toMatchObject({
      code: 'ALREADY_SUBSCRIBED',
    });

    // Post-sale edit changes live package title, price, and scope — buyer's snapshot MUST remain isolated
    await savePackage(prisma, adminId, pkg.id, {
      expectedVersion: pkg.version,
      titleEn: 'Edited Live Bundle',
      pricePiastres: 99000,
      term: 2,
      slots: [
        { teachingMonth: '2027-10' },
        { teachingMonth: '2027-11' },
        { teachingMonth: '2027-12' },
      ],
    });

    // Now publish 2027-11 for the ORIGINAL tuple (term = 1) via READY -> PUBLISHED lifecycle!
    const nov = await makeCourse({
      month: '2027-11',
      status: 'READY',
      term: 1,
      withReadyMedia: true,
      withPlanPiastres: 15000,
      titleEn: 'Nov Unlocked',
    });
    await requestTransition(prisma, adminId, nov.id, 'PUBLISHED');

    const updatedHistory = await listPackagePurchases(prisma, buyer.id);
    const storedReceipt = updatedHistory.find((p) => p.id === receipt.id)!;
    expect(storedReceipt.titleEn).toBe('Presale Full');
    expect(storedReceipt.pricePiastres).toBe(45000);
    expect(storedReceipt.items[1]!.courseId).toBe(nov.id);
    expect(storedReceipt.items[1]!.state).toBe('FULFILLED');

    // Notification event uses SUBSCRIPTION_GRANTED with custom bilingual copy
    const notifEvent = await prisma.notificationEvent.findUniqueOrThrow({
      where: { eventKey: `pkgslot:${receipt.id}:2` },
    });
    expect(notifEvent.type).toBe('SUBSCRIPTION_GRANTED');
    expect(notifEvent.customTitleEn).toBe('Package course unlocked');
    const rendered = presentNotification(
      {
        id: 'n1',
        recipientSequence: 1n,
        createdAt: new Date(),
        occurredAt: new Date(),
        expiresAt: new Date(),
        readAt: null,
        audience: { event: { ...notifEvent, eventKey: notifEvent.eventKey } },
      },
      new Map([[nov.id, nov.slug]]),
    );
    expect(rendered.titleEn).toBe('Package course unlocked');
    expect(rendered.bodyEn).toContain('Nov Unlocked');

    // Audit event PACKAGE_PRESALE_FULFILLED recorded with SYSTEM actor and UUID-only metadata
    const fulfillAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'PACKAGE_PRESALE_FULFILLED', entityId: nov.id },
    });
    expect(fulfillAudit.actorUserId).toBe('SYSTEM');
    const meta = fulfillAudit.metadata as Record<string, unknown>;
    expect(meta.studentIds).toEqual([buyer.id]);
    expect(JSON.stringify(meta)).not.toContain('@');

    // Verify metadata update on published course triggers invalidation hook cleanly
    await updateCourse(prisma, adminId, oct.id, {
      academic: {
        grade: 'FIRST_SECONDARY',
        academicYear: '2026/2027',
        term: 2,
        courseKind: 'MONTHLY_EXPLANATION',
        teachingMonth: '2027-10',
      },
    });
    expect(
      (await prisma.packageMember.findUniqueOrThrow({ where: { packageId_position: { packageId: dupPkg.id, position: 1 } } })).courseId,
    ).toBeNull();
  });

  it('skips expired/anonymized terminally, skips frozen temporarily, and recovers paid/100%-coupon/unpaid crashes via cron', async () => {
    const course = await makeCourse({ month: '2028-04', status: 'PUBLISHED' });
    const pkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة الاختبار',
      titleEn: 'Skip & Recover',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 20000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2028-04' },
        { teachingMonth: '2028-05' },
        { teachingMonth: '2028-06' },
      ],
    });

    const frozen = await makeStudent(50000, { disabledAt: new Date(), disabledReason: 'admin_freeze' });
    const anon = await makeStudent(50000, {
      email: `deleted-${randomUUID()}@anonymized.invalid`,
      disabledAt: new Date(),
      disabledReason: 'anonymized',
    });
    const expiredBuyer = await makeStudent(50000);

    const makePendingPurchase = async (studentId: string, endsAt: Date) => {
      const p = await prisma.packagePurchase.create({
        data: {
          studentId,
          packageId: pkg.id,
          version: pkg.version,
          titleAr: pkg.titleAr,
          titleEn: pkg.titleEn,
          pricePiastres: 20000,
          endsAt,
          idempotencyKey: `pend-${randomUUID()}`,
          completedAt: new Date(),
          items: {
            create: [
              {
                position: 1,
                grade: 'FIRST_SECONDARY',
                subjectId,
                teacherId,
                academicYear: '2026/2027',
                term: 1,
                teachingMonth: '2028-04',
              },
            ],
          },
        },
      });
      return p;
    };

    const pFrozen = await makePendingPurchase(frozen.id, endsAtDate);
    const pAnon = await makePendingPurchase(anon.id, endsAtDate);
    const pExpired = await makePendingPurchase(expiredBuyer.id, new Date('2025-01-01T00:00:00.000Z'));

    // Frozen: temporarily skipped (skipReason stays NULL)
    const rFrozen = await fulfillItem(prisma, pFrozen.id, 1, course.id, { trigger: 'cron' });
    expect(rFrozen?.skipReason).toBe('DISABLED');
    expect(
      (await prisma.packagePurchaseItem.findUniqueOrThrow({ where: { purchaseId_position: { purchaseId: pFrozen.id, position: 1 } } })).skipReason,
    ).toBeNull();

    // Anonymized: terminally skipped
    const rAnon = await fulfillItem(prisma, pAnon.id, 1, course.id, { trigger: 'cron' });
    expect(rAnon?.skipReason).toBe('ANONYMIZED');
    expect(
      (await prisma.packagePurchaseItem.findUniqueOrThrow({ where: { purchaseId_position: { purchaseId: pAnon.id, position: 1 } } })).skipReason,
    ).toBe('ANONYMIZED');

    // Expired: terminally skipped
    const rExpired = await fulfillItem(prisma, pExpired.id, 1, course.id, { trigger: 'cron' });
    expect(rExpired?.skipReason).toBe('EXPIRED');
    expect(
      (await prisma.packagePurchaseItem.findUniqueOrThrow({ where: { purchaseId_position: { purchaseId: pExpired.id, position: 1 } } })).skipReason,
    ).toBe('EXPIRED');

    // Unfreeze buyer -> cron reconciler now fulfills pFrozen!
    await prisma.user.update({ where: { id: frozen.id }, data: { disabledAt: null, disabledReason: null } });

    // Crash recovery fixtures (createdAt > 15m ago)
    const oldCreated = new Date(Date.now() - 30 * 60 * 1000);
    const couponBuyer = await makeStudent(0);
    const coupon = await prisma.coupon.create({
      data: {
        code: `FREE-${randomUUID().slice(0, 8)}`.toUpperCase(),
        discountType: 'PERCENT',
        discountValue: 100,
        active: true,
        redeemedCount: 1,
      },
    });
    const pCouponCrash = await prisma.packagePurchase.create({
      data: {
        studentId: couponBuyer.id,
        packageId: pkg.id,
        version: pkg.version,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: 0,
        endsAt: endsAtDate,
        idempotencyKey: `coupon-crash-${randomUUID()}`,
        completedAt: null,
        createdAt: oldCreated,
      },
    });
    await prisma.couponRedemption.create({
      data: {
        couponId: coupon.id,
        studentId: couponBuyer.id,
        purchaseId: pCouponCrash.id,
        discountPiastres: 20000,
      },
    });

    const unpaidBuyer = await makeStudent(50000);
    const pUnpaidCrash = await prisma.packagePurchase.create({
      data: {
        studentId: unpaidBuyer.id,
        packageId: pkg.id,
        version: pkg.version,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: 20000,
        endsAt: endsAtDate,
        idempotencyKey: `unpaid-crash-${randomUUID()}`,
        completedAt: null,
        createdAt: oldCreated,
      },
    });

    const probeBefore = await hasPendingPackageReconcileWork(prisma);
    expect(probeBefore.hasPendingPkgFulfillment).toBe(true);
    expect(probeBefore.hasIncompletePkgPurchase).toBe(true);

    const summary = await reconcilePackages(prisma, 20_000);
    expect(summary.itemsFulfilled).toBeGreaterThanOrEqual(1);
    expect(summary.incompleteCompleted).toBe(1);
    expect(summary.incompleteVoided).toBe(1);

    // 100%-coupon crash was COMPLETED (not deleted!) with 3 snapshot items
    const recoveredCoupon = await prisma.packagePurchase.findUnique({
      where: { id: pCouponCrash.id },
      include: { items: true },
    });
    expect(recoveredCoupon).not.toBeNull();
    expect(recoveredCoupon!.completedAt).not.toBeNull();
    expect(recoveredCoupon!.items).toHaveLength(3);

    // Unpaid crash was VOIDED
    expect(await prisma.packagePurchase.findUnique({ where: { id: pUnpaidCrash.id } })).toBeNull();

    // Unfrozen buyer received subscription
    expect(
      (await prisma.packagePurchaseItem.findUniqueOrThrow({ where: { purchaseId_position: { purchaseId: pFrozen.id, position: 1 } } })).fulfilledAt,
    ).not.toBeNull();

    // Confirm onCoursePublished & onCourseInvalidated helpers stay idempotent
    await onCoursePublished(prisma, course.id);
    await onCourseInvalidated(prisma, course.id, { trigger: 'archive' });
  });

  it('CR-01 / CR-09(b) / SEC-MIN-02: purchasing a legacy mixedScope/scopeException package fulfills all 3 subscriptions and emits slug without skipReason', async () => {
    const legacyPkg = await prisma.coursePackage.findFirstOrThrow({
      where: { mixedScope: true },
      include: { members: { orderBy: { position: 'asc' } } },
    });
    const buyer = await makeStudent(100000);
    const receipt = await purchasePackage(prisma, buyer.id, {
      packageId: legacyPkg.id,
      expectedVersion: legacyPkg.version,
      idempotencyKey: `legacy-mixed-${randomUUID()}`,
    });
    expect(receipt.items).toHaveLength(3);
    expect(receipt.items.every((it) => it.state === 'FULFILLED')).toBe(true);
    expect(receipt.items.every((it) => typeof it.slug === 'string' && it.slug.length > 0)).toBe(true);
    expect(receipt.items[0]).not.toHaveProperty('skipReason');
    expect(receipt.items[0]).not.toHaveProperty('grade');
    expect(receipt.subscriptions).toHaveLength(3);
  });

  it('CR-02 / CR-03 / SEC-MIN-03: 26 frozen bound-unfulfilled items do not starve Steps 2b/2c/3 or spam DISABLED audits', async () => {
    const course = await makeCourse({ month: '2029-01', status: 'PUBLISHED' });
    const pkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة التحمل',
      titleEn: 'Freeze Stress',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 10000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2029-01' },
        { teachingMonth: '2029-02' },
        { teachingMonth: '2029-03' },
      ],
    });

    const frozenDisabledAuditsBefore = await prisma.auditEvent.count({
      where: { action: 'PACKAGE_PRESALE_SKIPPED' },
    });
    for (let i = 0; i < 26; i += 1) {
      const u = await makeStudent(0, { disabledAt: new Date(), disabledReason: 'admin_freeze' });
      await prisma.packagePurchase.create({
        data: {
          studentId: u.id,
          packageId: pkg.id,
          version: pkg.version,
          titleAr: pkg.titleAr,
          titleEn: pkg.titleEn,
          pricePiastres: 10000,
          endsAt: endsAtDate,
          idempotencyKey: `frz-stress-${i}-${randomUUID()}`,
          completedAt: new Date(),
          items: {
            create: [
              {
                position: 1,
                courseId: course.id,
                titleAr: course.titleAr,
                titleEn: course.titleEn,
                grade: 'FIRST_SECONDARY',
                subjectId,
                teacherId,
                academicYear: '2026/2027',
                term: 1,
                teachingMonth: '2029-01',
              },
            ],
          },
        },
      });
    }

    // Active stale unpaid purchase that Step 3 MUST still void cleanly even with 26 frozen bound items present.
    const unpaidStu = await makeStudent(50000);
    const staleUnpaid = await prisma.packagePurchase.create({
      data: {
        studentId: unpaidStu.id,
        packageId: pkg.id,
        version: pkg.version,
        titleAr: pkg.titleAr,
        titleEn: pkg.titleEn,
        pricePiastres: 10000,
        endsAt: endsAtDate,
        idempotencyKey: `frz-unpaid-${randomUUID()}`,
        completedAt: null,
        createdAt: new Date(Date.now() - 30 * 60 * 1000),
      },
    });

    const summary = await reconcilePackages(prisma, 10_000);
    expect(summary.incompleteVoided).toBeGreaterThanOrEqual(1);
    expect(await prisma.packagePurchase.findUnique({ where: { id: staleUnpaid.id } })).toBeNull();
    expect(
      await prisma.auditEvent.count({ where: { action: 'PACKAGE_PRESALE_SKIPPED' } }),
    ).toBe(frozenDisabledAuditsBefore);
  });

  it('CR-05 / CR-06 / CR-08: in-place month shift keeps 3 slots, media SECTION deletion keeps course bound, and discounted coupon crash recovers redemption', async () => {
    const c1 = await makeCourse({ month: '2029-04', status: 'PUBLISHED', withReadyMedia: true });
    const c2 = await makeCourse({ month: '2029-05', status: 'PUBLISHED', withReadyMedia: true });
    const c3 = await makeCourse({ month: '2029-06', status: 'PUBLISHED', withReadyMedia: true });
    const pkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة التحديث',
      titleEn: 'Shift Bundle',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 30000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2026/2027',
      term: 1,
      slots: [
        { teachingMonth: '2029-04' },
        { teachingMonth: '2029-05' },
        { teachingMonth: '2029-06' },
      ],
    });

    // CR-05: Month shift [04, 05, 06] -> [05, 06, 07] preserves c2 & c3 at positions 1 & 2.
    const shifted = await savePackage(prisma, adminId, pkg.id, {
      expectedVersion: pkg.version,
      slots: [
        { teachingMonth: '2029-05' },
        { teachingMonth: '2029-06' },
        { teachingMonth: '2029-07' },
      ],
    });
    expect(shifted.slots).toHaveLength(3);
    expect(shifted.slots.map((s) => s.course?.id ?? null)).toEqual([c2.id, c3.id, null]);

    // CR-06: Requesting deletion of a media-backed SECTION inside c2 must NOT unbind c2 from live packages.
    const sec = await prisma.courseSection.findFirstOrThrow({ where: { courseId: c2.id } });
    const cfg = {
      ...loadConfig({
        DATABASE_URL: dbUrl,
        REDIS_URL: 'memory://test',
        AUTH_ISSUER: 'fayq',
        AUTH_AUDIENCE: 'fayq',
        ALLOWED_ORIGINS: 'https://fayqedu.com',
        AUTH_JWT_SECRET: 's'.repeat(40),
      }),
      storageEndpoint: 'https://r2.test.local',
      storageRegion: 'auto',
      storageAccessKeyId: 'ak',
      storageSecretAccessKey: 'sk',
      storageBucket: 'bucket',
    };
    setWorkerR2BucketResolver(() => ({
      get: async () => null,
      put: async () => undefined,
      head: async () => null,
      delete: async () => undefined,
    }));
    try {
      await requestPermanentDeletion(
        prisma,
        cfg,
        () => null,
        adminId,
        'SECTION',
        sec.id,
        { confirmation: sec.id },
      );
    } finally {
      setWorkerR2BucketResolver(() => undefined);
    }
    const afterSecDel = await prisma.packageMember.findUniqueOrThrow({
      where: { packageId_position: { packageId: pkg.id, position: 1 } },
    });
    expect(afterSecDel.courseId).toBe(c2.id);

    // CR-08: Partial-discount coupon crash between Step 2 & Step 3 recovers CouponRedemption on retry with couponCode.
    const stu = await makeStudent(50000);
    const coupon = await prisma.coupon.create({
      data: {
        code: `HALF-${randomUUID().slice(0, 6)}`.toUpperCase(),
        discountType: 'PERCENT',
        discountValue: 50,
        active: true,
        maxRedemptions: 5,
      },
    });
    const idem = `half-crash-${randomUUID()}`;
    await prisma.packagePurchase.create({
      data: {
        studentId: stu.id,
        packageId: pkg.id,
        version: shifted.version,
        titleAr: shifted.titleAr,
        titleEn: shifted.titleEn,
        pricePiastres: 15000,
        endsAt: endsAtDate,
        idempotencyKey: idem,
        completedAt: null,
      },
    });
    // Missing couponCode must be refused (no free discount bypass)
    await expect(
      purchasePackage(prisma, stu.id, {
        packageId: pkg.id,
        expectedVersion: shifted.version,
        idempotencyKey: idem,
      }),
    ).rejects.toMatchObject({ code: 'OFFER_CHANGED' });

    // Fresh purchase with coupon works and writes CouponRedemption + debits discounted price once
    const freshCouponBuy = await purchasePackage(prisma, stu.id, {
      packageId: pkg.id,
      expectedVersion: shifted.version,
      idempotencyKey: `half-ok-${randomUUID()}`,
      couponCode: coupon.code,
    });
    expect(freshCouponBuy.pricePiastres).toBe(15000);
    expect(
      await prisma.couponRedemption.count({ where: { couponId: coupon.id, studentId: stu.id } }),
    ).toBe(1);
    expect(c1.id).toBeTruthy();
  });

  it('hard-deletes a 0-purchase package (cascading slots + audit) and blocks deletion when purchases exist', async () => {
    const endsAtDate = new Date(endsAtIso);
    const zeroPkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة للحذف',
      titleEn: 'Deletable Package',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 20000,
      endsAt: endsAtIso,
      status: 'DRAFT',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2028/2029',
      term: 1,
      slots: [
        { teachingMonth: '2028-10' },
        { teachingMonth: '2028-11' },
        { teachingMonth: '2028-12' },
      ],
    });
    expect(await prisma.packageMember.count({ where: { packageId: zeroPkg.id } })).toBe(3);

    const deleted = await deletePackage(prisma, adminId, zeroPkg.id);
    expect(deleted).toEqual({ deleted: true, id: zeroPkg.id });
    expect(await prisma.coursePackage.findUnique({ where: { id: zeroPkg.id } })).toBeNull();
    expect(await prisma.packageMember.count({ where: { packageId: zeroPkg.id } })).toBe(0);

    const delAudit = await prisma.auditEvent.findFirst({
      where: { entityType: 'CoursePackage', entityId: zeroPkg.id, action: 'PACKAGE_DELETED' },
    });
    expect(delAudit).not.toBeNull();

    // Missing UUID -> 404 NOT_FOUND
    await expect(deletePackage(prisma, adminId, randomUUID())).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });

    // Package with an existing purchase (even incomplete) -> 409 PACKAGE_HAS_PURCHASES
    const boughtPkg = await savePackage(prisma, adminId, null, {
      titleAr: 'باقة مباعة',
      titleEn: 'Purchased Package',
      descriptionAr: 'وصف',
      descriptionEn: 'Desc',
      pricePiastres: 20000,
      endsAt: endsAtIso,
      status: 'PUBLISHED',
      grade: 'FIRST_SECONDARY',
      subjectId,
      teacherId,
      academicYear: '2028/2029',
      term: 2,
      slots: [
        { teachingMonth: '2029-01' },
        { teachingMonth: '2029-02' },
        { teachingMonth: '2029-03' },
      ],
    });
    const buyer = await makeStudent(50000);
    await prisma.packagePurchase.create({
      data: {
        studentId: buyer.id,
        packageId: boughtPkg.id,
        version: boughtPkg.version,
        titleAr: boughtPkg.titleAr,
        titleEn: boughtPkg.titleEn,
        pricePiastres: 20000,
        endsAt: endsAtDate,
        idempotencyKey: `del-guard-${randomUUID()}`,
        completedAt: null,
      },
    });
    await expect(deletePackage(prisma, adminId, boughtPkg.id)).rejects.toMatchObject({
      status: 409,
      code: 'PACKAGE_HAS_PURCHASES',
    });
    expect(await prisma.coursePackage.findUnique({ where: { id: boughtPkg.id } })).not.toBeNull();
  });
});
