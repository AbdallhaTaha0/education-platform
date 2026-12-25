import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { DAY_MS } from './calculations.js';
import type { UpcomingPackageSlot } from './types.js';

export async function fetchEnrolledCourseData(
  prisma: PrismaClient,
  studentId: string,
  enrolledCourseIds: readonly string[],
  nowMs: number,
) {
  const thirtyDaysAgo = new Date(nowMs - 30 * DAY_MS);
  const enrolledChunks = chunkForIn([...enrolledCourseIds], 4);
  const [
    allProgressRows,
    allLessons,
    allPasses,
    allActiveSubmissions,
    allPreservedUnlocks,
    recentViewSessions,
  ] = enrolledCourseIds.length
    ? await Promise.all([
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.lessonProgress.findMany({
              where: { studentId, courseId: { in: courseChunk } },
              select: {
                courseId: true,
                lessonId: true,
                positionSeconds: true,
                completedAt: true,
                lastAccessedAt: true,
              },
              orderBy: { lastAccessedAt: 'desc' },
            }),
          ),
        ).then((pages) =>
          pages.flat().sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime()),
        ),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.lesson.findMany({
              where: { section: { courseId: { in: courseChunk } } },
              select: {
                id: true,
                titleAr: true,
                titleEn: true,
                position: true,
                section: { select: { courseId: true, position: true } },
                media: { select: { status: true, externalAssetId: true, durationSeconds: true } },
                assessments: {
                  where: { status: 'PUBLISHED', required: true },
                  select: { id: true },
                },
              },
            }),
          ),
        ).then((pages) => pages.flat()),
        prisma.assessmentPass.findMany({
          where: { studentId },
          select: { assessmentId: true, passedAt: true },
        }),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.assessmentSubmission.findMany({
              where: {
                studentId,
                state: { in: ['PENDING_REVIEW', 'INCORRECT'] },
                assessment: {
                  status: 'PUBLISHED',
                  required: true,
                  lesson: { section: { courseId: { in: courseChunk } } },
                },
              },
              select: { assessmentId: true, state: true },
            }),
          ),
        ).then((pages) => pages.flat()),
        Promise.all(
          enrolledChunks.map((courseChunk) =>
            prisma.preservedLessonUnlock.findMany({
              where: { studentId, lesson: { section: { courseId: { in: courseChunk } } } },
              select: { lessonId: true },
            }),
          ),
        ).then((pages) => pages.flat()),
        prisma.m10VideoViewSession.findMany({
          where: { studentId, startedAt: { gte: thirtyDaysAgo } },
          select: { startedAt: true, playedMilliseconds: true },
        }),
      ])
    : [[], [], [], [], [], []];

  return {
    allProgressRows,
    allLessons,
    allPasses,
    allActiveSubmissions,
    allPreservedUnlocks,
    recentViewSessions,
  };
}

export async function fetchUpcomingPackageSlots(
  prisma: PrismaClient,
  studentId: string,
  nowDate: Date,
): Promise<UpcomingPackageSlot[]> {
  const upcomingRows =
    typeof prisma.packagePurchaseItem?.findMany === 'function'
      ? await prisma.packagePurchaseItem.findMany({
          where: {
            fulfilledAt: null,
            skipReason: null,
            purchase: {
              studentId,
              completedAt: { not: null },
              endsAt: { gt: nowDate },
            },
          },
          select: {
            purchaseId: true,
            position: true,
            teachingMonth: true,
            subjectNameAr: true,
            subjectNameEn: true,
            teacherNameAr: true,
            teacherNameEn: true,
            purchase: {
              select: {
                packageId: true,
                titleAr: true,
                titleEn: true,
                endsAt: true,
              },
            },
          },
          orderBy: [
            { purchase: { endsAt: 'asc' } },
            { teachingMonth: 'asc' },
            { position: 'asc' },
          ],
          take: 60,
        })
      : [];

  return upcomingRows.map((row) => ({
    purchaseId: row.purchaseId,
    position: row.position,
    packageId: row.purchase.packageId,
    packageTitleAr: row.purchase.titleAr,
    packageTitleEn: row.purchase.titleEn,
    teachingMonth: row.teachingMonth,
    subject: { nameAr: row.subjectNameAr, nameEn: row.subjectNameEn },
    teacher: { nameAr: row.teacherNameAr, nameEn: row.teacherNameEn },
    endsAt: row.purchase.endsAt.toISOString(),
  }));
}
