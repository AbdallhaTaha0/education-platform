import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  claimSubmissionReview,
  releaseSubmissionReviewClaim,
  reviewEssaySubmission,
  REVIEW_CLAIM_TTL_MS,
} from '../../src/modules/assessments/service.js';
import { ApiError } from '../../src/modules/identity/errors.js';

describe('submission review optimistic concurrency and soft claims', () => {
  let tmpDir: string;
  let prisma: PrismaClient;
  let adminAId: string;
  let adminBId: string;
  let studentId: string;
  let assessmentId: string;
  let versionId: string;

  async function createPendingSubmission(): Promise<string> {
    const sub = await prisma.assessmentSubmission.create({
      data: {
        id: randomUUID(),
        studentId,
        assessmentId,
        versionId,
        idempotencyKey: randomUUID(),
        inputHash: 'essay-hash',
        answers: [{ questionId: 'q1', text: 'My solution' }],
        state: 'PENDING_REVIEW',
        result: { correct: false, pendingReview: true, questions: [] },
      },
    });
    return sub.id;
  }

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'review-concurrency-'));
    const dbPath = join(tmpDir, 'test.sqlite');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    const prismaCli = resolve(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    const migrationsDir = resolve(process.cwd(), 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      execFileSync(
        process.execPath,
        [prismaCli, 'db', 'execute', '--file', resolve(migrationsDir, file), '--url', dbUrl],
        { cwd: process.cwd(), stdio: 'pipe' },
      );
    }
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await prisma.$connect();

    const adminA = await prisma.user.create({
      data: {
        email: 'admin-a@test.local',
        phone: '+201000000101',
        displayName: 'Admin Alpha',
        passwordHash: 'hash',
        role: 'ADMIN',
      },
    });
    const adminB = await prisma.user.create({
      data: {
        email: 'admin-b@test.local',
        phone: '+201000000102',
        displayName: 'Admin Beta',
        passwordHash: 'hash',
        role: 'ADMIN',
      },
    });
    const student = await prisma.user.create({
      data: {
        email: 'student@test.local',
        phone: '+201000000103',
        displayName: 'Student One',
        passwordHash: 'hash',
        role: 'STUDENT',
      },
    });
    adminAId = adminA.id;
    adminBId = adminB.id;
    studentId = student.id;

    const course = await prisma.course.create({
      data: {
        slug: 'essay-concurrency-course',
        titleAr: 'كورس',
        titleEn: 'Course',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        status: 'PUBLISHED',
        sections: {
          create: {
            titleAr: 'قسم',
            titleEn: 'Section',
            position: 1,
            lessons: {
              create: {
                titleAr: 'درس',
                titleEn: 'Lesson',
                position: 1,
              },
            },
          },
        },
      },
      include: { sections: { include: { lessons: true } } },
    });
    const lessonId = course.sections[0]!.lessons[0]!.id;
    const assessment = await prisma.assessment.create({
      data: {
        lessonId,
        kind: 'ASSIGNMENT',
        status: 'PUBLISHED',
        required: true,
        version: 1,
        content: { titleAr: 'واجب', titleEn: 'Assignment', questions: [] },
        versions: {
          create: {
            version: 1,
            content: { titleAr: 'واجب', titleEn: 'Assignment', questions: [] },
          },
        },
      },
      include: { versions: true },
    });
    assessmentId = assessment.id;
    versionId = assessment.versions[0]!.id;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prevents Admin B from silently overwriting Admin A via optimistic reviewVersion check', async () => {
    const subId = await createPendingSubmission();
    const t0 = 1_700_000_000_000;

    // Admin A submits with expectedVersion = 0
    const approved = await reviewEssaySubmission(
      prisma,
      adminAId,
      assessmentId,
      subId,
      { decision: 'CORRECT', feedback: 'Great work', expectedVersion: 0 },
      t0,
    );
    expect(approved.state).toBe('CORRECT');
    expect(approved.reviewVersion).toBe(1);
    expect(approved.reviewClaim).toBeNull();
    expect((approved.result as Record<string, unknown>).reviewedByName).toBe('Admin Alpha');

    // Admin B submits stale expectedVersion = 0 -> rejected with 409 REVIEW_CONFLICT
    let err: unknown;
    try {
      await reviewEssaySubmission(
        prisma,
        adminBId,
        assessmentId,
        subId,
        { decision: 'INCORRECT', feedback: 'Try again', expectedVersion: 0 },
        t0 + 1000,
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ApiError);
    const conflict = err as ApiError;
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe('REVIEW_CONFLICT');
    expect(conflict.details?.reviewVersion).toBe(1);
    expect(conflict.details?.state).toBe('CORRECT');

    // Admin A's decision and AssessmentPass remain intact
    const pass = await prisma.assessmentPass.findUnique({
      where: { studentId_assessmentId: { studentId, assessmentId } },
    });
    expect(pass).not.toBeNull();

    // Admin B explicitly overrides with expectedVersion = 1 and empty feedback -> succeeds and clears stale feedback
    const overridden = await reviewEssaySubmission(
      prisma,
      adminBId,
      assessmentId,
      subId,
      { decision: 'INCORRECT', feedback: '', expectedVersion: 1 },
      t0 + 2000,
    );
    expect(overridden.state).toBe('INCORRECT');
    expect(overridden.reviewVersion).toBe(2);
    expect((overridden.result as Record<string, unknown>).feedback).toBeUndefined();
    expect((overridden.result as Record<string, unknown>).reviewedByName).toBe('Admin Beta');
  });

  it('enforces soft claim leases, blocks concurrent claims/reviews, supports takeover and expiry', async () => {
    const subId = await createPendingSubmission();
    const t0 = 1_700_000_100_000;

    // Admin A claims the submission
    const claimed = await claimSubmissionReview(prisma, adminAId, assessmentId, subId, {}, t0);
    expect(claimed.reviewClaim?.adminId).toBe(adminAId);
    expect(claimed.reviewClaim?.adminName).toBe('Admin Alpha');

    // Admin B cannot claim without takeover while active
    await expect(
      claimSubmissionReview(prisma, adminBId, assessmentId, subId, {}, t0 + 1000),
    ).rejects.toMatchObject({ status: 409, code: 'REVIEW_CLAIMED' });

    // Admin B cannot review while Admin A holds an active claim
    await expect(
      reviewEssaySubmission(
        prisma,
        adminBId,
        assessmentId,
        subId,
        { decision: 'CORRECT', feedback: 'Sniped', expectedVersion: 0 },
        t0 + 2000,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'REVIEW_CLAIMED' });

    // Admin B releasing does NOT clear Admin A's claim
    const fakeRelease = await releaseSubmissionReviewClaim(prisma, adminBId, assessmentId, subId);
    expect(fakeRelease.released).toBe(false);

    // Admin B can explicitly take over the claim
    const taken = await claimSubmissionReview(
      prisma,
      adminBId,
      assessmentId,
      subId,
      { takeover: true },
      t0 + 3000,
    );
    expect(taken.reviewClaim?.adminId).toBe(adminBId);

    // Once expired, Admin A can reclaim without takeover
    const afterExpiry = await claimSubmissionReview(
      prisma,
      adminAId,
      assessmentId,
      subId,
      {},
      t0 + 3000 + REVIEW_CLAIM_TTL_MS + 1,
    );
    expect(afterExpiry.reviewClaim?.adminId).toBe(adminAId);

    // Holder can release their own claim
    const released = await releaseSubmissionReviewClaim(prisma, adminAId, assessmentId, subId);
    expect(released.released).toBe(true);
  });

  it('rejects review requests missing expectedVersion', async () => {
    const subId = await createPendingSubmission();
    await expect(
      reviewEssaySubmission(prisma, adminAId, assessmentId, subId, { decision: 'CORRECT' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });
});
