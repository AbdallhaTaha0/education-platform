import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { withEntityLocks } from '../../../infra/locks-do.js';

export const MAX_NOTES_PER_LESSON = 50;

export async function getLessonNotesAndBookmark(
  prisma: PrismaClient,
  studentId: string,
  lessonId: string,
) {
  const [notes, bookmark] = await Promise.all([
    prisma.lessonNote.findMany({
      where: { studentId, lessonId },
      orderBy: [{ timestampSeconds: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        timestampSeconds: true,
        body: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.lessonBookmark.findUnique({
      where: { studentId_lessonId: { studentId, lessonId } },
      select: { id: true, createdAt: true },
    }),
  ]);
  return {
    bookmarked: bookmark !== null,
    notes: notes.map((n) => ({
      id: n.id,
      timestampSeconds: n.timestampSeconds,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    })),
  };
}

export async function createLessonNote(
  prisma: PrismaClient,
  studentId: string,
  lessonId: string,
  input: { timestampSeconds?: unknown; body?: unknown },
) {
  const rawBody = typeof input.body === 'string' ? input.body.trim() : '';
  if (!rawBody || rawBody.length > 2000) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Note body must be between 1 and 2000 characters.');
  }
  const rawTs = input.timestampSeconds;
  const timestampSeconds =
    rawTs === undefined || rawTs === null
      ? 0
      : typeof rawTs === 'number' && Number.isFinite(rawTs)
        ? Math.max(0, Math.min(86_400, Math.floor(rawTs)))
        : null;
  if (timestampSeconds === null) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'timestampSeconds must be a valid number.');
  }

  const created = await withEntityLocks([`notes:${studentId}:${lessonId}`], async () => {
    const count = await prisma.lessonNote.count({ where: { studentId, lessonId } });
    if (count >= MAX_NOTES_PER_LESSON) {
      throw new ApiError(
        409,
        'NOTE_LIMIT_REACHED',
        `Maximum of ${MAX_NOTES_PER_LESSON} notes per lesson reached.`,
      );
    }

    return prisma.lessonNote.create({
      data: { studentId, lessonId, timestampSeconds, body: rawBody },
      select: {
        id: true,
        timestampSeconds: true,
        body: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });

  return {
    id: created.id,
    timestampSeconds: created.timestampSeconds,
    body: created.body,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function deleteLessonNote(
  prisma: PrismaClient,
  studentId: string,
  lessonId: string,
  noteId: string,
) {
  const deleted = await prisma.lessonNote.deleteMany({
    where: { id: noteId, studentId, lessonId },
  });
  if (deleted.count === 0) {
    throw new ApiError(404, 'NOT_FOUND', 'Note not found.');
  }
  return { deleted: true, id: noteId };
}

export async function setLessonBookmark(
  prisma: PrismaClient,
  studentId: string,
  lessonId: string,
  bookmarked: boolean,
) {
  if (bookmarked) {
    try {
      await prisma.lessonBookmark.upsert({
        where: { studentId_lessonId: { studentId, lessonId } },
        create: { studentId, lessonId },
        update: {},
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (
        code !== 'P2002' &&
        !(err instanceof Error && err.message.includes('UNIQUE constraint failed'))
      ) {
        throw err;
      }
    }
  } else {
    await prisma.lessonBookmark.deleteMany({
      where: { studentId, lessonId },
    });
  }
  return { bookmarked };
}

export async function listStudentBookmarks(prisma: PrismaClient, studentId: string) {
  const rows = await prisma.lessonBookmark.findMany({
    where: { studentId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      lessonId: true,
      createdAt: true,
      lesson: {
        select: {
          titleAr: true,
          titleEn: true,
          section: {
            select: {
              course: {
                select: { id: true, slug: true, titleAr: true, titleEn: true },
              },
            },
          },
        },
      },
    },
  });

  return rows.map((r) => ({
    lessonId: r.lessonId,
    lessonTitleAr: r.lesson.titleAr,
    lessonTitleEn: r.lesson.titleEn,
    courseId: r.lesson.section.course.id,
    courseSlug: r.lesson.section.course.slug,
    courseTitleAr: r.lesson.section.course.titleAr,
    courseTitleEn: r.lesson.section.course.titleEn,
    createdAt: r.createdAt.toISOString(),
  }));
}
