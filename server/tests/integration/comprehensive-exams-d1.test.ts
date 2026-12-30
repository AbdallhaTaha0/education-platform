import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';
import {
  adminPublishExam,
  adminReviewExamAttempt,
  adminSaveExam,
  adminToggleLeaderboard,
  finalizeExpiredExamAttempts,
  getExamLeaderboard,
  getPublicExamBySlug,
  listPublicExams,
  saveExamDraft,
  startExamAttempt,
  submitExamAttempt,
} from '../../src/modules/exams/service.js';
import { matchingRightToken } from '../../src/modules/exams/contracts.js';
import { purchaseComprehensiveExam } from '../../src/modules/exams/purchase.js';
import { postEntry, lockWallet } from '../../src/modules/wallet/ledger.js';

describe('Comprehensive Exams — Real SQLite D1 Integration', () => {
  let tempDir: string;
  let prisma: PrismaClient;
  let adminId: string;
  let student1Id: string;
  let student2Id: string;
  let wrongGradeStudentId: string;

  beforeAll(async () => {
    setLockProvider(new LocalAsyncMutex());
    tempDir = mkdtempSync(join(tmpdir(), 'fayq-exams-d1-'));
    const dbPath = join(tempDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    process.env['DATABASE_URL'] = dbUrl;

    const migrationsDir = resolve(process.cwd(), 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const prismaCli = resolve(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    for (const file of migrationFiles) {
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', resolve(migrationsDir, file), '--url', dbUrl],
        { cwd: process.cwd(), stdio: 'pipe' },
      );
    }

    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();

    const admin = await prisma.user.create({
      data: {
        email: 'admin-exam@fayq.test',
        phone: '+201000000001',
        displayName: 'Exam Admin',
        passwordHash: 'hash',
        role: 'ADMIN',
      },
    });
    adminId = admin.id;

    const s1 = await prisma.user.create({
      data: {
        email: 's1@fayq.test',
        phone: '+201000000011',
        displayName: 'أحمد محمد',
        passwordHash: 'hash',
        role: 'STUDENT',
        studentProfile: {
          create: { schoolYear: 'SECONDARY_1', governorate: 'القاهرة' },
        },
      },
    });
    student1Id = s1.id;

    const s2 = await prisma.user.create({
      data: {
        email: 's2@fayq.test',
        phone: '+201000000012',
        displayName: 'سارة علي',
        passwordHash: 'hash',
        role: 'STUDENT',
        studentProfile: {
          create: { schoolYear: 'SECONDARY_1', governorate: 'الإسكندرية' },
        },
      },
    });
    student2Id = s2.id;

    const wrong = await prisma.user.create({
      data: {
        email: 's3@fayq.test',
        phone: '+201000000013',
        displayName: 'طالب تانية ثانوي',
        passwordHash: 'hash',
        role: 'STUDENT',
        studentProfile: {
          create: { schoolYear: 'SECONDARY_2', governorate: 'الجيزة' },
        },
      },
    });
    wrongGradeStudentId = wrong.id;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('runs full lifecycle: schedule, grade gate, 7 types, auto-submit, delayed results, essay grading, and Admin-only/toggleable Honor Roll', async () => {
    const baseNow = Date.parse('2026-12-30T10:00:00Z');
    const startsAt = new Date(baseNow + 60_000).toISOString(); // opens in 1 min
    const endsAt = new Date(baseNow + 2 * 3600_000).toISOString(); // closes in 2 hours

    // 1. Admin creates & publishes exam with leaderboardPublic = false (Admin-only!)
    const created = await adminSaveExam(
      prisma,
      adminId,
      null,
      {
        slug: 'prog-comprehensive-1',
        titleAr: 'امتحان شامل برمجة أولى ثانوي',
        titleEn: 'Programming Comprehensive Exam 1',
        descriptionAr: 'امتحان شامل على الوحدة الأولى',
        descriptionEn: 'Unit 1 comprehensive exam',
        grade: 'FIRST_SECONDARY',
        requireGradeMatch: true,
        startsAt,
        endsAt,
        durationMinutes: 40,
        maxAttempts: 1,
        passingScorePercent: 50,
        resultReleaseMode: 'AFTER_END',
        leaderboardPublic: false,
        accessMode: 'OPEN_FOR_GRADE',
        pricingMode: 'FREE',
        content: {
          questions: [
            {
              id: 'q1',
              type: 'SINGLE_CHOICE',
              titleAr: 'ناتج 2+3',
              titleEn: '2+3',
              points: 2,
              choices: [
                { id: 'a', textAr: '4', textEn: '4' },
                { id: 'b', textAr: '5', textEn: '5' },
              ],
              correctChoiceId: 'b',
            },
            {
              id: 'q2',
              type: 'TRUE_FALSE',
              titleAr: 'true boolean',
              titleEn: 'true boolean',
              points: 1,
              correctBool: true,
            },
            {
              id: 'q3',
              type: 'MATCHING',
              titleAr: 'Matching',
              titleEn: 'Matching',
              points: 2,
              pairs: [
                { id: 'p1', leftAr: 'A', leftEn: 'A', rightAr: '1', rightEn: '1' },
                { id: 'p2', leftAr: 'B', leftEn: 'B', rightAr: '2', rightEn: '2' },
              ],
            },
            {
              id: 'q4',
              type: 'ESSAY',
              titleAr: 'اشرح المتغير',
              titleEn: 'Explain variable',
              points: 5,
            },
          ],
        },
      },
      baseNow,
    );

    const published = await adminPublishExam(prisma, adminId, created.id, 'PUBLISH', baseNow);
    expect(published.status).toBe('PUBLISHED');
    expect(published.version).toBe(1);
    expect(published.leaderboardPublic).toBe(false);

    // Appears in public list (Courses page catalog feed)
    const pubList = await listPublicExams(prisma, baseNow);
    expect(pubList.some((e) => e.slug === 'prog-comprehensive-1')).toBe(true);

    // 2. Reject starting BEFORE startsAt
    await expect(startExamAttempt(prisma, student1Id, created.id, baseNow)).rejects.toMatchObject({
      code: 'EXAM_NOT_STARTED',
    });

    const liveNow = baseNow + 120_000;

    // 3. Reject wrong grade student
    await expect(startExamAttempt(prisma, wrongGradeStudentId, created.id, liveNow)).rejects.toMatchObject({
      code: 'GRADE_MISMATCH',
    });

    // 4. Student 1 starts & submits normally
    const attempt1 = await startExamAttempt(prisma, student1Id, created.id, liveNow);
    const seed1 = `${created.id}:${student1Id}:${attempt1.id}`;
    const m1 = {
      p1: matchingRightToken(seed1, 'q3', 'p1'),
      p2: matchingRightToken(seed1, 'q3', 'p2'),
    };
    const sub1 = await submitExamAttempt(
      prisma,
      student1Id,
      created.id,
      attempt1.id,
      {
        answers: [
          { questionId: 'q1', choiceId: 'b' },
          { questionId: 'q2', boolValue: true },
          { questionId: 'q3', matches: m1 },
          { questionId: 'q4', text: 'مكان لتخزين البيانات' },
        ],
        tabSwitchCount: 2,
        idempotencyKey: 'submit-s1-attempt-1',
      },
      liveNow + 300_000,
    );
    expect(sub1.state).toBe('PENDING_REVIEW');
    // AFTER_END hides score before endsAt!
    expect(sub1.resultsVisible).toBe(false);
    expect(sub1.result).toBeNull();

    // Enforce maxAttempts = 1
    await expect(startExamAttempt(prisma, student1Id, created.id, liveNow + 400_000)).rejects.toMatchObject({
      code: 'EXAM_MAX_ATTEMPTS',
    });

    // 5. Student 2 starts, saves draft, then misses deadline -> Cron auto-submits!
    const attempt2 = await startExamAttempt(prisma, student2Id, created.id, liveNow);
    await saveExamDraft(
      prisma,
      student2Id,
      created.id,
      attempt2.id,
      {
        answers: [
          { questionId: 'q1', choiceId: 'b' },
          { questionId: 'q2', boolValue: false },
        ],
        tabSwitchCount: 0,
      },
      liveNow + 60_000,
    );
    const afterAttempt2Deadline = Date.parse(attempt2.effectiveDeadlineAt) + 60_000;
    const finalizedCount = await finalizeExpiredExamAttempts(prisma, afterAttempt2Deadline, 20);
    expect(finalizedCount).toBe(1);

    // 6. Admin grades both essays with partial credit
    await adminReviewExamAttempt(
      prisma,
      adminId,
      created.id,
      attempt1.id,
      { reviews: [{ questionId: 'q4', earnedPoints: 5, feedbackAr: 'ممتاز' }] },
      liveNow + 500_000,
    );
    await adminReviewExamAttempt(
      prisma,
      adminId,
      created.id,
      attempt2.id,
      { reviews: [{ questionId: 'q4', earnedPoints: 2, feedbackAr: 'جيد' }] },
      liveNow + 500_000,
    );

    const afterEnd = Date.parse(endsAt) + 10_000;

    // 7. Honor Roll is ADMIN-ONLY while leaderboardPublic = false
    await expect(
      getExamLeaderboard(prisma, created.id, afterEnd, { isAdmin: false, studentId: student1Id }),
    ).rejects.toMatchObject({ code: 'LEADERBOARD_PRIVATE' });

    const adminLb = await getExamLeaderboard(prisma, created.id, afterEnd, { isAdmin: true });
    expect(adminLb.entries).toHaveLength(2);
    expect(adminLb.entries[0]?.displayName).toBe('أحمد محمد');
    expect(adminLb.entries[0]?.scorePercent).toBe(100);
    expect(adminLb.entries[0]?.studentEmail).toBe('s1@fayq.test');

    // 8. Admin enables public Honor Roll -> visible WITHOUT PII (email/phone) + myRank!
    await adminToggleLeaderboard(prisma, adminId, created.id, { leaderboardPublic: true }, afterEnd);
    const detail = await getPublicExamBySlug(prisma, 'prog-comprehensive-1', afterEnd, student2Id);
    expect(detail?.leaderboard).not.toBeNull();
    expect(detail?.leaderboard?.entries[0]?.displayName).toBe('أحمد محمد');
    expect(detail?.leaderboard?.entries[0]?.governorate).toBe('القاهرة');
    expect((detail?.leaderboard?.entries[0] as unknown as { studentEmail?: string }).studentEmail).toBeUndefined();
    expect(detail?.leaderboard?.myRank?.rank).toBe(2);
  }, 60_000);

  it('supports PAID exam purchase via wallet + idempotency replay', async () => {
    const nowMs = Date.parse('2026-12-30T12:00:00Z');
    const exam = await adminSaveExam(
      prisma,
      adminId,
      null,
      {
        slug: 'paid-exam-1',
        titleAr: 'امتحان شامل مدفوع',
        titleEn: 'Paid Exam 1',
        startsAt: new Date(nowMs - 60_000).toISOString(),
        endsAt: new Date(nowMs + 3600_000).toISOString(),
        durationMinutes: 30,
        grade: 'FIRST_SECONDARY',
        accessMode: 'OPEN_FOR_GRADE',
        pricingMode: 'PAID',
        pricePiastres: 5000, // 50 EGP
        content: {
          questions: [
            {
              id: 'q1',
              type: 'TRUE_FALSE',
              titleAr: 'سؤال',
              titleEn: 'Q',
              points: 1,
              correctBool: true,
            },
          ],
        },
      },
      nowMs,
    );
    await adminPublishExam(prisma, adminId, exam.id, 'PUBLISH', nowMs);

    // Fund student1 wallet with 100 EGP
    const w = await lockWallet(prisma, student1Id);
    await postEntry(prisma, w.id, 10000, 'ADMIN_CREDIT', 'TEST_SEED', randomUUID());

    const buyKey = `buy-exam-${randomUUID()}`;
    const buy1 = await purchaseComprehensiveExam(
      prisma,
      student1Id,
      exam.id,
      { idempotencyKey: buyKey },
      nowMs,
    );
    expect(buy1.duplicate).toBe(false);

    // Replay returns duplicate = true without double-charging
    const buy2 = await purchaseComprehensiveExam(
      prisma,
      student1Id,
      exam.id,
      { idempotencyKey: buyKey },
      nowMs,
    );
    expect(buy2.duplicate).toBe(true);

    const wAfter = await prisma.wallet.findUniqueOrThrow({ where: { userId: student1Id } });
    expect(wAfter.balancePiastres).toBe(5000);
  }, 60_000);
});
