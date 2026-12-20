import express from 'express';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { createSeoRouter, renderSite, setEdgeSsrBundle } from '../../src/modules/seo/router.js';
import { presentNotification, type PresentationRow } from '../../src/modules/notifications/presentation.js';
import { generateParentReport } from '../../src/modules/parent-reports/reportServer.js';
import { reviewEssaySubmission } from '../../src/modules/assessments/service.js';
import { createSection, deleteSection, createLesson, deleteLesson } from '../../src/modules/catalog/hierarchy/service.js';
import { renewPlaybackToken, type PlaybackDeps } from '../../src/modules/learning/playback/service.js';
import { recordExpiry } from '../../src/modules/notifications/producers.js';
import { savePackage } from '../../src/modules/catalog/packages.js';

const UUID_1 = '10000000-0000-4000-8000-000000000001';
const UUID_2 = '10000000-0000-4000-8000-000000000002';
const UUID_3 = '10000000-0000-4000-8000-000000000003';
const UUID_4 = '10000000-0000-4000-8000-000000000004';
const UUID_5 = '10000000-0000-4000-8000-000000000005';

describe('SEO SSR replacement safety and open-redirect guard', () => {
  it('never redirects protocol-relative multi-slash paths off-site', async () => {
    const prisma = {
      course: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) },
      coursePackage: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) },
      supportContact: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const app = express();
    app.use(
      createSeoRouter(
        prisma as unknown as PrismaClient,
        { origin: 'https://seo.example.test', indexing: true },
        async () => '<html><head></head><body><h1>Not Found</h1></body></html>',
      ),
    );

    for (const malicious of ['//evil.com/', '///evil.com/', '//evil.com/path/']) {
      const res = await request(app).get(malicious);
      if (res.status >= 300 && res.status < 400) {
        expect(res.headers.location).toMatch(/^\/[^/\\]/);
        expect(res.headers.location).not.toMatch(/^\/\//);
      } else {
        expect(res.status).toBe(404);
      }
    }
  });

  it('preserves $&, $\', $`, and $$ tokens in rendered SSR head, body, and JSON data', async () => {
    const tricky = "Price $$100 $& $' $` end";
    setEdgeSsrBundle({
      html: '<!doctype html><html lang="en"><head><title>x</title></head><body><div id="root"></div></body></html>',
      renderPublicPage: () => ({
        head: `<title>${tricky}</title>`,
        body: `<h1>${tricky}</h1>`,
      }),
    });

    const out = await renderSite({
      lang: 'en',
      path: '/en/courses/test',
      page: 'course-detail',
      pageNumber: 1,
      pageSize: 10,
      indexing: true,
      course: { titleEn: tricky } as never,
    });

    expect(out).toContain(`<title>${tricky}</title></head>`);
    expect(out).toContain(`<div id="root"><h1>${tricky}</h1></div>`);
    const match = out.match(/<script id="public-page-data" type="application\/json">([\s\S]*?)<\/script><\/body>/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!) as { course: { titleEn: string } };
    expect(parsed.course.titleEn).toBe(tricky);
  });
});

describe('Parent report PENDING_REVIEW status and N+1 batching', () => {
  it('reports PENDING_REVIEW essay submissions as checking and batches course/lesson queries', async () => {
    const nowMs = Date.parse('2026-10-10T12:00:00.000Z');
    const started = new Date('2026-09-01T00:00:00.000Z');
    const findCourseUniqueOrThrow = vi.fn();
    const lessonFindMany = vi.fn().mockResolvedValue([
      {
        id: 'lesson-1',
        titleAr: 'الدرس الأول',
        titleEn: 'Lesson 1',
        createdAt: started,
        media: null,
        section: { courseId: UUID_1 },
      },
      {
        id: 'lesson-2',
        titleAr: 'الدرس الثاني',
        titleEn: 'Lesson 2',
        createdAt: started,
        media: null,
        section: { courseId: UUID_2 },
      },
    ]);
    const subscriptionFindMany = vi.fn().mockResolvedValue([
      { courseId: UUID_1, startsAt: started, expiresAt: null },
      { courseId: UUID_2, startsAt: started, expiresAt: null },
    ]);

    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: UUID_3, role: 'STUDENT', displayName: 'Ali' }) },
      subscription: { findMany: subscriptionFindMany },
      course: {
        findMany: vi.fn().mockResolvedValue([
          { id: UUID_1, status: 'PUBLISHED', titleAr: 'دورة ١', titleEn: 'Course 1' },
          { id: UUID_2, status: 'PUBLISHED', titleAr: 'دورة ٢', titleEn: 'Course 2' },
        ]),
        findUniqueOrThrow: findCourseUniqueOrThrow,
      },
      lesson: { findMany: lessonFindMany },
      assessment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'assess-1',
            kind: 'ASSIGNMENT',
            content: { titleAr: 'واجب مقالي', titleEn: 'Essay HW' },
            lesson: { titleAr: 'الدرس الأول', titleEn: 'Lesson 1', position: 1, section: { position: 1, courseId: UUID_1 } },
          },
        ]),
      },
      assessmentSubmission: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'sub-1',
            assessmentId: 'assess-1',
            createdAt: new Date(nowMs - 3600_000),
            state: 'PENDING_REVIEW',
            result: { correct: false, pendingReview: true },
          },
        ]),
      },
      assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
      studentProfile: { findUnique: vi.fn().mockResolvedValue({ parentPhone: '01000000000' }) },
    };

    const prisma = {
      $transaction: async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx),
    } as unknown as PrismaClient;

    const reader = {
      trackingStartedAt: vi.fn().mockResolvedValue(started),
      sessionsInWindow: vi.fn().mockResolvedValue([]),
      courseTotals: vi.fn().mockResolvedValue(new Map()),
      lessonMediaTotals: vi.fn().mockResolvedValue(new Map()),
      sessionsForLessons: vi.fn().mockResolvedValue([]),
    };

    const report = await generateParentReport(prisma, reader, {
      studentId: UUID_3,
      courseIds: [UUID_1, UUID_2],
      reportType: 'WEEK',
      language: 'en',
      nowMs,
    });

    const fullText = report.parts.map((p) => p.text).join('\n');
    expect(fullText).toContain(': checking — attempts in period: 1');
    expect(fullText.toLowerCase()).not.toContain('not yet passed');
    // Batched: no per-course course.findUniqueOrThrow, and subscription/lesson queried once
    expect(findCourseUniqueOrThrow).not.toHaveBeenCalled();
    expect(subscriptionFindMany).toHaveBeenCalledTimes(1);
    expect(lessonFindMany).toHaveBeenCalledTimes(1);
  });
});

describe('Notifications RECHARGE_SUBMITTED custom copy and walletless recordExpiry', () => {
  it('uses customTitle/customBody for RECHARGE_SUBMITTED when present and falls back otherwise', () => {
    const baseRow: PresentationRow = {
      id: 'notif-1',
      recipientSequence: 1n,
      createdAt: new Date('2026-10-01T10:00:00.000Z'),
      occurredAt: new Date('2026-10-01T10:00:00.000Z'),
      expiresAt: new Date('2026-11-01T10:00:00.000Z'),
      readAt: null,
      audience: {
        event: {
          eventKey: `recharge:${UUID_1}:submitted`,
          type: 'RECHARGE_SUBMITTED',
          courseId: null,
          schemaVersion: 1,
          customTitleAr: 'عنوان مخصص',
          customTitleEn: 'Custom Recharge Title',
          customBodyAr: 'قدّم الطالب أحمد طلب شحن بمبلغ 250 ج.م.',
          customBodyEn: 'Ahmed submitted a 250 EGP recharge request for review.',
        },
      },
    };

    const withCustom = presentNotification(baseRow, new Map());
    expect(withCustom.titleAr).toBe('عنوان مخصص');
    expect(withCustom.titleEn).toBe('Custom Recharge Title');
    expect(withCustom.bodyAr).toBe('قدّم الطالب أحمد طلب شحن بمبلغ 250 ج.م.');
    expect(withCustom.bodyEn).toBe('Ahmed submitted a 250 EGP recharge request for review.');

    const withoutCustom = presentNotification(
      {
        ...baseRow,
        audience: {
          event: {
            ...baseRow.audience.event,
            customTitleAr: null,
            customTitleEn: null,
            customBodyAr: null,
            customBodyEn: null,
          },
        },
      },
      new Map(),
    );
    expect(withoutCustom.titleEn).toBe('New wallet recharge request');
    expect(withoutCustom.bodyEn).toBe('A student submitted a new wallet recharge request for review.');
  });

  it('records expiry marker for walletless students instead of returning early', async () => {
    const now = new Date('2026-10-10T12:00:00.000Z');
    const expiry = new Date('2026-10-09T12:00:00.000Z');
    const installedAt = new Date('2026-10-01T00:00:00.000Z');
    const upsertMarker = vi.fn().mockResolvedValue({});
    const createEvent = vi.fn().mockResolvedValue({ id: 'evt-1' });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: { findUnique: vi.fn().mockResolvedValue({ role: 'STUDENT' }) },
      notificationRollout: { findUniqueOrThrow: vi.fn().mockResolvedValue({ installedAt }) },
      subscription: {
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi.fn().mockResolvedValue({ _max: { expiresAt: expiry } }),
      },
      notificationExpiryMarker: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: upsertMarker,
      },
      notificationEvent: { create: createEvent },
    };
    const prisma = {
      $transaction: async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx),
    } as unknown as PrismaClient;

    const recorded = await recordExpiry(prisma, UUID_1, UUID_2, () => now.getTime());
    expect(recorded).toBe(true);
    expect(createEvent).toHaveBeenCalledTimes(1);
    expect(upsertMarker).toHaveBeenCalledTimes(1);
  });
});

describe('reviewEssaySubmission AssessmentPass preservation', () => {
  function makeReviewDb(remainingCorrectCount: number) {
    const deletePass = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      assessmentSubmission: {
        findFirst: vi.fn().mockResolvedValue({
          id: UUID_1,
          studentId: UUID_2,
          state: 'PENDING_REVIEW',
          reviewVersion: 0,
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          result: { correct: false, pendingReview: true },
          version: { version: 1 },
          student: { displayName: 'Student', email: 's@example.com' },
          reviewClaimedBy: null,
          assessment: { lesson: { section: { courseId: UUID_3 } } },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: UUID_1,
          studentId: UUID_2,
          state: 'INCORRECT',
          reviewVersion: 1,
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          reviewClaimedBy: null,
          answers: [],
          result: { correct: false, pendingReview: false },
          createdAt: new Date(),
          student: { displayName: 'Student', email: 's@example.com' },
          version: { version: 1 },
        }),
        count: vi.fn().mockResolvedValue(remainingCorrectCount),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ displayName: 'Admin' }) },
      assessmentPass: { deleteMany: deletePass, upsert: vi.fn() },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx),
      notificationEvent: { create: vi.fn().mockRejectedValue(new Error('skip notify')) },
    } as unknown as PrismaClient;
    return { prisma, deletePass };
  }

  it('preserves AssessmentPass when another CORRECT submission exists', async () => {
    const { prisma, deletePass } = makeReviewDb(1);
    await reviewEssaySubmission(prisma, UUID_4, UUID_5, UUID_1, { decision: 'INCORRECT', expectedVersion: 0 });
    expect(deletePass).not.toHaveBeenCalled();
  });

  it('deletes AssessmentPass when no CORRECT submission remains', async () => {
    const { prisma, deletePass } = makeReviewDb(0);
    await reviewEssaySubmission(prisma, UUID_4, UUID_5, UUID_1, { decision: 'INCORRECT', expectedVersion: 0 });
    expect(deletePass).toHaveBeenCalledWith({ where: { studentId: UUID_2, assessmentId: UUID_5 } });
  });
});

describe('SQLite two-step position shifting and MaterialObject cleanup', () => {
  it('uses +100000 staging offset when inserting and deleting sections', async () => {
    const executedSql: string[] = [];
    const materialUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const draftCourse = { id: UUID_1, status: 'DRAFT', deletionRequestedAt: null, revisionOwnerId: null };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockImplementation(async (query: { strings?: readonly string[] }) => {
        executedSql.push((query.strings ?? []).join('?'));
        return 1;
      }),
      course: {
        findUnique: vi.fn().mockResolvedValue(draftCourse),
        findUniqueOrThrow: vi.fn().mockResolvedValue(draftCourse),
      },
      courseSection: {
        count: vi.fn().mockResolvedValue(2),
        create: vi.fn().mockResolvedValue({ id: UUID_2, courseId: UUID_1, position: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: UUID_2,
          courseId: UUID_1,
          position: 1,
          course: draftCourse,
          lessons: [{ id: UUID_3, media: null }],
        }),
        delete: vi.fn().mockResolvedValue({}),
      },
      lesson: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      lessonResource: { findMany: vi.fn().mockResolvedValue([{ storageKey: 'resources/l1/r1' }]) },
      materialObject: { updateMany: materialUpdateMany },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      course: { findUnique: vi.fn().mockResolvedValue({ revisionOwnerId: null }) },
      courseSection: { findUnique: vi.fn().mockResolvedValue({ courseId: UUID_1 }) },
      $transaction: async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx),
    } as unknown as PrismaClient;

    await createSection(prisma, UUID_4, UUID_1, { titleAr: 'قسم', titleEn: 'Section', position: 1 });
    expect(executedSql[0]).toContain('position = position + 100000');
    expect(executedSql[1]).toContain('position = position - 99999');

    executedSql.length = 0;
    await deleteSection(prisma, UUID_4, UUID_2);
    expect(materialUpdateMany).toHaveBeenCalledWith({
      where: { storageKey: { in: ['resources/l1/r1'] } },
      data: { state: 'DELETE' },
    });
    expect(executedSql[0]).toContain('position = position + 100000');
    expect(executedSql[1]).toContain('position = position - 100001');
  });

  it('uses +100000 staging offset when inserting and deleting lessons', async () => {
    const executedSql: string[] = [];
    const materialUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const draftCourse = { id: UUID_1, status: 'DRAFT', deletionRequestedAt: null, revisionOwnerId: null };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockImplementation(async (query: { strings?: readonly string[] }) => {
        executedSql.push((query.strings ?? []).join('?'));
        return 1;
      }),
      course: {
        findUnique: vi.fn().mockResolvedValue(draftCourse),
        findUniqueOrThrow: vi.fn().mockResolvedValue(draftCourse),
      },
      courseSection: {
        findUnique: vi.fn().mockResolvedValue({ id: UUID_2, courseId: UUID_1, course: draftCourse }),
      },
      lesson: {
        count: vi.fn().mockResolvedValue(2),
        create: vi.fn().mockResolvedValue({ id: UUID_3, sectionId: UUID_2, position: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: UUID_3,
          sectionId: UUID_2,
          position: 1,
          media: null,
          section: { courseId: UUID_1, course: draftCourse },
        }),
        delete: vi.fn().mockResolvedValue({}),
      },
      lessonResource: { findMany: vi.fn().mockResolvedValue([{ storageKey: 'resources/l2/r2' }]) },
      materialObject: { updateMany: materialUpdateMany },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      course: { findUnique: vi.fn().mockResolvedValue({ revisionOwnerId: null }) },
      courseSection: { findUnique: vi.fn().mockResolvedValue({ courseId: UUID_1 }) },
      lesson: { findUnique: vi.fn().mockResolvedValue({ section: { courseId: UUID_1 } }) },
      $transaction: async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx),
    } as unknown as PrismaClient;

    await createLesson(prisma, UUID_4, UUID_2, { titleAr: 'درس', titleEn: 'Lesson', position: 1 });
    expect(executedSql[0]).toContain('position = position + 100000');
    expect(executedSql[1]).toContain('position = position - 99999');

    executedSql.length = 0;
    await deleteLesson(prisma, UUID_4, UUID_3);
    expect(materialUpdateMany).toHaveBeenCalledWith({
      where: { storageKey: { in: ['resources/l2/r2'] } },
      data: { state: 'DELETE' },
    });
    expect(executedSql[0]).toContain('position = position + 100000');
    expect(executedSql[1]).toContain('position = position - 100001');
  });
});

describe('Playback renewal course status check and package optimistic lock', () => {
  it('denies renewal when course is archived or deletion-pending', async () => {
    const nowMs = Date.parse('2026-10-10T12:00:00.000Z');
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      playbackReference: {
        findFirst: vi.fn().mockResolvedValue({
          id: UUID_1,
          status: 'ACTIVE',
          externalSessionId: 'ext-1',
          studentId: UUID_2,
          courseId: UUID_3,
          lessonId: UUID_4,
          externalAssetId: 'asset-1',
          provider: 'NO_DRM',
          sessionExpiresAt: new Date(nowMs + 60_000),
        }),
        updateMany,
      },
      course: {
        findUnique: vi.fn().mockResolvedValue({ status: 'ARCHIVED', deletionRequestedAt: null }),
      },
      subscription: {
        findMany: vi.fn().mockResolvedValue([{ courseId: UUID_3, startsAt: new Date(nowMs - 1000), expiresAt: null }]),
      },
    } as unknown as PrismaClient;

    const outcome = await renewPlaybackToken(
      { prisma, drm: null, storage: null, assertion: {} as never, drmPublicBaseUrl: undefined } as PlaybackDeps,
      { referenceId: UUID_1, studentId: UUID_2, nowMs },
    );
    expect(outcome).toEqual({ renewed: false, reason: 'NOT_RENEWABLE' });
  });

  it('throws OFFER_CHANGED when savePackage updateMany sees a concurrent version bump', async () => {
    const prisma = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: UUID_1,
          version: 2,
          status: 'DRAFT',
          titleAr: 'باقة',
          titleEn: 'Pkg',
          descriptionAr: 'وصف',
          descriptionEn: 'Desc',
          pricePiastres: 10000,
          endsAt: new Date('2027-01-01T00:00:00.000Z'),
          grade: 'FIRST_SECONDARY',
          subjectId: UUID_2,
          teacherId: UUID_3,
          academicYear: '2026/2027',
          term: 1,
          mixedScope: false,
          subject: { id: UUID_2, slug: 's', nameAr: 'س', nameEn: 'S', active: true },
          teacher: { id: UUID_3, slug: 't', nameAr: 'ت', nameEn: 'T', bioAr: null, bioEn: null, active: true },
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          members: [
            { position: 1, teachingMonth: '2026-10', courseId: UUID_2, bindingMode: 'AUTO', scopeException: false, boundAt: null, course: null },
            { position: 2, teachingMonth: '2026-11', courseId: UUID_3, bindingMode: 'AUTO', scopeException: false, boundAt: null, course: null },
            { position: 3, teachingMonth: '2026-12', courseId: UUID_4, bindingMode: 'AUTO', scopeException: false, boundAt: null, course: null },
          ],
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    } as unknown as PrismaClient;

    await expect(
      savePackage(prisma, UUID_5, UUID_1, { status: 'ARCHIVED', expectedVersion: 2 }),
    ).rejects.toMatchObject({ status: 409, code: 'OFFER_CHANGED' });
  });
});
