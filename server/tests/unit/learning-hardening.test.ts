import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { D1_SAFE_MAX_PARAMS } from '../../src/infra/d1-chunk.js';
import { materializeNotificationsBatch } from '../../src/modules/notifications/store.js';
import { recordAssessmentSubmitted, recordExpiry } from '../../src/modules/notifications/producers.js';
import { loadDashboard } from '../../src/modules/learning/dashboard/service.js';
import { assertLessonUnlocked, lessonLocks } from '../../src/modules/assessments/progression.js';
import { adjustQuota, practiceEligible, reserveRun } from '../../src/modules/assessments/quota.js';
import {
  completePendingChoice,
  publishAssessment,
  reviewEssaySubmission,
} from '../../src/modules/assessments/service.js';
import { uploadResource } from '../../src/modules/learning/materials/service.js';
import { createPlaybackSession } from '../../src/modules/learning/playback/service.js';
import { recordHeartbeat } from '../../src/modules/learning/tracking/service.js';

describe('Learning, Assessments & Notifications D1 hardening', () => {
  it('LEARN-01: materializeNotificationsBatch chunks recipient IN queries within D1 bind limit', async () => {
    const recipientIds = Array.from({ length: 120 }, (_, i) => `user-${i}`);
    const notifInSizes: number[] = [];
    const stateInSizes: number[] = [];
    const prisma = {
      notificationEvent: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ev-1',
          recordedAt: new Date(1000),
          occurredAt: new Date(1000),
          expiresAt: new Date(Date.now() + 60_000),
        }),
      },
      notification: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          notifInSizes.push(where.recipientId.in.length);
          return [];
        }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notificationInboxState: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          stateInSizes.push(where.userId.in.length);
          return where.userId.in.map((userId: string) => ({ userId }));
        }),
      },
      $queryRaw: vi.fn().mockImplementation(async () => []),
      notificationAudience: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    } as unknown as PrismaClient;

    await materializeNotificationsBatch(prisma, 'ev-1', recipientIds, () => 1000);
    expect(notifInSizes.length).toBeGreaterThan(1);
    expect(stateInSizes.length).toBeGreaterThan(1);
    for (const n of notifInSizes) expect(n + 2).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
    for (const n of stateInSizes) expect(n + 2).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
  });

  it('LEARN-02: fanoutAdminEvent chunks adminIds IN queries within D1 bind limit', async () => {
    const admins = Array.from({ length: 110 }, (_, i) => ({ id: `admin-${i}` }));
    const audInSizes: number[] = [];
    const prisma = {
      user: { findMany: vi.fn().mockResolvedValue(admins) },
      notificationEvent: {
        upsert: vi.fn().mockResolvedValue({ id: 'ev-admin' }),
        findUnique: vi.fn().mockResolvedValue({
          id: 'ev-admin',
          recordedAt: new Date(1000),
          occurredAt: new Date(1000),
          expiresAt: new Date(Date.now() + 60_000),
        }),
        update: vi.fn().mockResolvedValue({ id: 'ev-admin' }),
      },
      notificationAudience: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          audInSizes.push(where.recipientId.in.length);
          return [];
        }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notificationInboxState: {
        findMany: vi.fn().mockResolvedValue(admins.map((a) => ({ userId: a.id }))),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
    } as unknown as PrismaClient;

    await recordAssessmentSubmitted(prisma, 'sub-1', 'course-1', new Date(1000));
    expect(audInSizes.length).toBeGreaterThan(1);
    for (const n of audInSizes) expect(n + 2).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
  });

  it('LEARN-03: loadDashboard chunks enrolledCourseIds and preserves descending lastAccessedAt order', async () => {
    const courseCount = 105;
    const subs = Array.from({ length: courseCount }, (_, i) => ({
      courseId: `c-${i}`,
      startsAt: new Date(0),
      expiresAt: new Date(10_000_000),
    }));
    const courseInSizes: number[] = [];
    const enrolledInSizes: number[] = [];
    const prisma = {
      subscription: { findMany: vi.fn().mockResolvedValue(subs) },
      wallet: { findUnique: vi.fn().mockResolvedValue({ balancePiastres: 500 }) },
      course: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          courseInSizes.push(where.id.in.length);
          return where.id.in.map((id: string) => ({
            id,
            slug: id,
            titleAr: id,
            titleEn: id,
            grade: null,
            academicYear: null,
            term: null,
            courseKind: null,
            teachingMonth: null,
            status: 'PUBLISHED',
            deletionRequestedAt: null,
          }));
        }),
      },
      lessonProgress: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          enrolledInSizes.push(where.courseId.in.length);
          return where.courseId.in.map((cid: string, idx: number) => ({
            courseId: cid,
            lessonId: `l-${cid}`,
            positionSeconds: 10,
            completedAt: null,
            lastAccessedAt: new Date(1000 + idx),
          }));
        }),
      },
      lesson: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          enrolledInSizes.push(where.section.courseId.in.length);
          return [];
        }),
      },
      assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
      assessmentSubmission: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          enrolledInSizes.push(where.assessment.lesson.section.courseId.in.length);
          return [];
        }),
      },
      preservedLessonUnlock: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          enrolledInSizes.push(where.lesson.section.courseId.in.length);
          return [];
        }),
      },
      m10VideoViewSession: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient;

    const payload = await loadDashboard(prisma, 'student-1', 5000);
    expect(payload.active).toHaveLength(courseCount);
    expect(courseInSizes.length).toBeGreaterThan(1);
    expect(enrolledInSizes.length).toBeGreaterThanOrEqual(8);
    for (const n of courseInSizes) expect(n + 1).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
    for (const n of enrolledInSizes) expect(n + 4).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
  });

  it('LEARN-04: progression and practiceEligible chunk IN queries within D1 bind limit', async () => {
    const reqAssessments = Array.from({ length: 105 }, (_, i) => ({ id: `a-${i}`, version: 1 }));
    const inSizes: number[] = [];
    const db = {
      courseSection: {
        findMany: vi.fn().mockResolvedValue([
          { id: 's-1', lessons: [{ id: 'l-1', assessments: reqAssessments }] },
        ]),
      },
      assessmentPass: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          if (where.assessmentId?.in) inSizes.push(where.assessmentId.in.length);
          return [];
        }),
      },
      assessmentSubmission: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          if (where.assessmentId?.in) inSizes.push(where.assessmentId.in.length);
          return [];
        }),
      },
      preservedLessonUnlock: { findMany: vi.fn().mockResolvedValue([]) },
      assessmentVersion: {
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          inSizes.push(where.assessmentId.in.length);
          return [];
        }),
      },
      lesson: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'l-2',
          position: 2,
          section: { courseId: 'c-1', position: 1 },
        }),
        findMany: vi.fn().mockResolvedValue([
          { id: 'l-1', position: 1, section: { position: 1 }, assessments: reqAssessments },
        ]),
      },
      preservedLessonUnlock_findUnique: undefined,
      subscription: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient;
    (db.preservedLessonUnlock as unknown as { findUnique: unknown }).findUnique = vi.fn().mockResolvedValue(null);

    await lessonLocks(db, 'student-1', 'c-1');
    await assertLessonUnlocked(db, 'student-1', 'c-1', 'l-2');
    await expect(practiceEligible(db, 'student-1', 1000)).rejects.toThrow();
    expect(inSizes.length).toBeGreaterThanOrEqual(4);
    for (const n of inSizes) expect(n + 2).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
  });

  it('LEARN-05: completePendingChoice upserts assessmentPass before updating submission state', async () => {
    const order: string[] = [];
    const tx = {
      assessmentSubmission: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'sub-1',
          studentId: 'st-1',
          assessmentId: 'a-1',
          state: 'PENDING',
          answers: [{ questionId: 'q-1', choiceId: 'c-1' }],
          version: {
            version: 1,
            content: { questions: [{ id: 'q-1', type: 'CHOICE', correctChoiceId: 'c-1' }] },
          },
        }),
        update: vi.fn().mockImplementation(async () => {
          order.push('submission.update');
          throw new Error('D1_WRITE_FAILED');
        }),
      },
      assessmentPass: {
        upsert: vi.fn().mockImplementation(async () => {
          order.push('pass.upsert');
          return {};
        }),
      },
    };
    const db = {
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    await expect(completePendingChoice(db, 'sub-1')).rejects.toThrow('D1_WRITE_FAILED');
    expect(order).toEqual(['pass.upsert', 'submission.update']);
  });

  it('LEARN-06: publishAssessment compensates version on failure; reviewEssaySubmission bumps reviewVersion last', async () => {
    const courseId = '11111111-1111-4111-8111-111111111111';
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const pubTx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      lesson: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'l-1', section: { courseId } }) },
      course: {
        findUnique: vi.fn().mockResolvedValue({ id: courseId, revisionOwnerId: null }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: courseId, status: 'DRAFT', deletionRequestedAt: null }),
      },
      assessment: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'a-1',
          version: 1,
          required: true,
          draftRequired: true,
          content: {
            titleAr: 'ت',
            titleEn: 'T',
            instructionsAr: 'ت',
            instructionsEn: 'I',
            questions: [
              {
                id: 'q-1',
                type: 'CHOICE',
                titleAr: 'س',
                titleEn: 'Q',
                choices: [
                  { id: '1', textAr: 'أ', textEn: 'A' },
                  { id: '2', textAr: 'ب', textEn: 'B' },
                ],
                correctChoiceId: '1',
              },
            ],
          },
        }),
        update: vi.fn().mockRejectedValue(new Error('D1_UPDATE_FAILED')),
      },
      assessmentVersion: {
        upsert: vi.fn().mockResolvedValue({}),
        deleteMany,
      },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const pubDb = {
      assessment: { findUnique: vi.fn().mockResolvedValue({ id: 'a-1', lessonId: 'l-1' }) },
      lesson: { findUnique: vi.fn().mockResolvedValue({ id: 'l-1', section: { courseId, course: { deletionRequestedAt: null } } }) },
      course: { findUnique: vi.fn().mockResolvedValue({ id: courseId, revisionOwnerId: null }) },
      $transaction: vi.fn(async (fn: (t: typeof pubTx) => Promise<unknown>) => fn(pubTx)),
    } as unknown as PrismaClient;

    await expect(publishAssessment(pubDb, 'admin-1', 'a-1', 'PUBLISH')).rejects.toThrow('D1_UPDATE_FAILED');
    expect(deleteMany).toHaveBeenCalledWith({ where: { assessmentId: 'a-1', version: 2 } });

    const reviewOrder: string[] = [];
    const revTx = {
      assessmentSubmission: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'sub-1',
          studentId: 'st-1',
          state: 'PENDING_REVIEW',
          reviewVersion: 0,
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          result: {},
          version: { version: 1 },
          student: { displayName: 'Student', email: 's@example.com' },
          reviewClaimedBy: null,
          assessment: { lesson: { section: { courseId: 'c-1' } } },
        }),
        updateMany: vi.fn().mockImplementation(async () => {
          reviewOrder.push('submission.updateMany');
          throw new Error('D1_REVIEW_FAILED');
        }),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ displayName: 'Admin' }) },
      assessmentPass: {
        upsert: vi.fn().mockImplementation(async () => {
          reviewOrder.push('pass.upsert');
          return {};
        }),
      },
      auditEvent: {
        create: vi.fn().mockImplementation(async () => {
          reviewOrder.push('audit.create');
          return {};
        }),
      },
    };
    const revDb = {
      $transaction: vi.fn(async (fn: (t: typeof revTx) => Promise<unknown>) => fn(revTx)),
    } as unknown as PrismaClient;

    await expect(
      reviewEssaySubmission(revDb, 'admin-1', 'a-1', 'sub-1', { decision: 'CORRECT', expectedVersion: 0 }, 1000),
    ).rejects.toThrow('D1_REVIEW_FAILED');
    // Batch 1 fix: CAS updateMany runs FIRST so a failure/conflict never mutates
    // AssessmentPass or persists a false AuditEvent on non-atomic D1.
    expect(reviewOrder).toEqual(['submission.updateMany']);
  });

  it('LEARN-07: reserveRun increments quota before run creation and compensates on failure; adjustQuota restores on audit failure', async () => {
    const quotaUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const reserveTx = {
      practiceQuota: {
        upsert: vi.fn().mockResolvedValue({ studentId: 'st-1', limit: 50, anchor: null, used: 1, windowEnd: new Date(999_999), epoch: 1 }),
        update: vi.fn().mockResolvedValue({ studentId: 'st-1', limit: 50, anchor: null, used: 2, windowEnd: new Date(999_999), epoch: 1 }),
        updateMany: quotaUpdateMany,
      },
      practiceRun: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue(new Error('D1_RUN_FAILED')),
      },
    };
    const reserveDb = {
      subscription: { findMany: vi.fn().mockResolvedValue([{ courseId: 'c-1' }]) },
      course: { findFirst: vi.fn().mockResolvedValue({ id: 'c-1' }) },
      $transaction: vi.fn(async (fn: (t: typeof reserveTx) => Promise<unknown>) => fn(reserveTx)),
    } as unknown as PrismaClient;

    const prevIde = process.env.CODING_IDE_ENABLED;
    process.env.CODING_IDE_ENABLED = 'true';
    try {
      await expect(reserveRun(reserveDb, 'st-1', 'idem-1234', 1000)).rejects.toThrow('D1_RUN_FAILED');
      expect(quotaUpdateMany).toHaveBeenCalledWith({
        where: { studentId: 'st-1', epoch: 1, used: { gt: 0 } },
        data: { used: { decrement: 1 } },
      });
    } finally {
      if (prevIde === undefined) delete process.env.CODING_IDE_ENABLED;
      else process.env.CODING_IDE_ENABLED = prevIde;
    }

    const priorQuota = { studentId: 'st-1', limit: 50, anchor: null, windowStart: new Date(0), windowEnd: new Date(999_999), used: 3, epoch: 2 };
    const quotaUpdate = vi
      .fn()
      .mockResolvedValueOnce({ ...priorQuota, limit: 100 })
      .mockResolvedValueOnce(priorQuota);
    const adjustTx = {
      practiceQuota: {
        upsert: vi.fn().mockResolvedValue(priorQuota),
        findUniqueOrThrow: vi.fn().mockResolvedValue(priorQuota),
        update: quotaUpdate,
      },
      auditEvent: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockRejectedValue(new Error('D1_AUDIT_FAILED')),
      },
    };
    const adjustDb = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: 'st-1' }) },
      $transaction: vi.fn(async (fn: (t: typeof adjustTx) => Promise<unknown>) => fn(adjustTx)),
    } as unknown as PrismaClient;

    await expect(adjustQuota(adjustDb, 'admin-1', 'st-1', 'LIMIT', 100, 1000, 'adj-1')).rejects.toThrow('D1_AUDIT_FAILED');
    expect(quotaUpdate).toHaveBeenCalledTimes(2);
    expect(quotaUpdate.mock.calls[1]?.[0].data).toEqual({
      limit: 50,
      anchor: null,
      windowStart: priorQuota.windowStart,
      windowEnd: priorQuota.windowEnd,
      used: 3,
      epoch: 2,
    });
  });

  it('LEARN-08: uploadResource compensates lessonResource when materialObject update returns 0', async () => {
    const resourceDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      lesson: { findUnique: vi.fn().mockResolvedValue({ id: 'l-1', section: { courseId: 'c-1', course: { id: 'c-1', status: 'DRAFT', deletionRequestedAt: null } } }) },
      course: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'c-1', status: 'DRAFT', deletionRequestedAt: null, revisionOwnerId: null }) },
      $queryRaw: vi.fn().mockResolvedValue([]),
      materialObject: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      lessonResource: {
        create: vi.fn().mockResolvedValue({}),
        deleteMany: resourceDeleteMany,
      },
      auditEvent: { create: vi.fn() },
    };
    const prisma = {
      lesson: { findUnique: vi.fn().mockResolvedValue({ section: { courseId: 'c-1', course: { revisionOwnerId: null } } }) },
      materialObject: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    await expect(
      uploadResource(
        { prisma, storage: { putObject: vi.fn().mockResolvedValue(undefined) } as never, now: () => 1000 },
        'l-1',
        { labelAr: 'ملف', labelEn: 'File', fileName: 'notes.txt', mimeType: 'text/plain', content: Buffer.from('hello') },
        'admin-1',
      ),
    ).rejects.toMatchObject({ code: 'MATERIAL_STORAGE_UNAVAILABLE' });
    expect(resourceDeleteMany).toHaveBeenCalledTimes(1);
  });

  it('LEARN-09: NO_DRM createPlaybackSession excludes same-lesson session from active stream count', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      mediaMapping: { findUnique: vi.fn().mockResolvedValue({ status: 'READY', retiredAt: null, assetId: 'asset-1' }) },
      playbackReference: {
        count: vi.fn().mockResolvedValue(0),
        updateMany,
        create: vi.fn().mockResolvedValue({ id: 'ref-new' }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const grant = await createPlaybackSession(
      {
        prisma,
        drm: null,
        storage: { presign: vi.fn().mockReturnValue('https://example.com/v') } as never,
        assertion: { algorithm: 'HS256', signingKey: 's', issuer: 'i', audience: 'a', maxLifetimeSec: 60, applicationId: 'app' },
        drmPublicBaseUrl: undefined,
      },
      {
        binding: {
          studentId: 'st-1',
          courseId: 'c-1',
          courseSlug: 'c1',
          lessonId: 'l-1',
          externalAssetId: 'ext-1',
          externalAssetIdInternal: 'asset-1',
        },
        deviceId: 'dev-1',
        nowMs: 1000,
        resumePositionSeconds: 0,
      },
    );
    expect(grant.referenceId).toBe('ref-new');
    expect(tx.playbackReference.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ lessonId: { not: 'l-1' } }),
      }),
    );
  });

  it('LEARN-10: recordExpiry uses idempotent upsert on eventKey', async () => {
    const upsertEvent = vi.fn().mockResolvedValue({ id: 'ev-1' });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT' }) },
      subscription: {
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi.fn().mockResolvedValue({ _max: { expiresAt: new Date(900) } }),
      },
      notificationExpiryMarker: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({}),
      },
      notificationEvent: { upsert: upsertEvent },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const recorded = await recordExpiry(prisma, 'st-1', 'c-1', () => 1000, new Date(100));
    expect(recorded).toBe(true);
    expect(upsertEvent).toHaveBeenCalledTimes(1);
    expect(upsertEvent.mock.calls[0]?.[0].update).toEqual({});
  });

  it('LEARN-11: recordHeartbeat executes without interactive prisma.$transaction', async () => {
    const txSpy = vi.fn();
    const prisma = {
      $transaction: txSpy,
      m10VideoViewSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'vs-1',
          studentId: 'st-1',
          courseId: 'c-1',
          lessonId: 'l-1',
          mediaAssetId: 'm-1',
          mediaExternalAssetId: 'ext-1',
          playbackReferenceId: 'ref-1',
          startedAt: new Date(1000),
          countedAt: null,
          playedMilliseconds: 10_000,
        }),
      },
      playbackReference: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'ref-1',
          studentId: 'st-1',
          courseId: 'c-1',
          lessonId: 'l-1',
          externalAssetId: 'ext-1',
          status: 'ACTIVE',
          endedAt: null,
        }),
      },
      subscription: {
        findMany: vi.fn().mockResolvedValue([{ courseId: 'c-1', startsAt: new Date(0), expiresAt: null }]),
      },
      course: { findUnique: vi.fn().mockResolvedValue({ id: 'c-1', status: 'PUBLISHED', deletionRequestedAt: null }) },
      lesson: {
        findUnique: vi.fn().mockResolvedValue({ id: 'l-1', position: 1, section: { courseId: 'c-1', position: 1 } }),
      },
      preservedLessonUnlock: { findUnique: vi.fn().mockResolvedValue({ lessonId: 'l-1' }) },
      mediaMapping: {
        findFirst: vi.fn().mockResolvedValue({ id: 'm-1', externalAssetId: 'ext-1', status: 'READY', retiredAt: null }),
      },
      m10ViewTrackingState: {
        findUnique: vi.fn().mockResolvedValue({ id: 'global', startedAt: new Date(0) }),
      },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'vs-1',
            studentId: 'st-1',
            courseId: 'c-1',
            lessonId: 'l-1',
            mediaAssetId: 'm-1',
            mediaExternalAssetId: 'ext-1',
            playbackReferenceId: 'ref-1',
            startedAt: new Date(1000),
            countedAt: null,
            playedMilliseconds: 35_000,
          },
        ])
        .mockResolvedValueOnce([{ id: 'vs-1' }]),
    } as unknown as PrismaClient;

    const result = await recordHeartbeat(prisma, {
      viewSessionId: 'vs-1',
      studentId: 'st-1',
      playedMilliseconds: 35_000,
      nowMs: 2000,
    });
    expect(txSpy).not.toHaveBeenCalled();
    expect(result.counted).toBe(true);
    expect(result.newlyCounted).toBe(true);
  });
});
