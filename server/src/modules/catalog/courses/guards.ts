import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import type { TxClient } from '../types.js';
import { assertUuid } from '../validation.js';

export function ensureMutable(
  course: { status: string; deletionRequestedAt: Date | null; workingCopyId?: string | null; historical?: boolean },
  op: string,
): void {
  if (course.workingCopyId || course.historical) throw new ApiError(409, 'COURSE_NOT_DRAFT', 'Open the working draft to edit this course.');
  if (course.deletionRequestedAt !== null) {
    throw new ApiError(409, 'DELETION_PENDING', `${op} is blocked while deletion is pending.`);
  }
  if (course.status === 'ARCHIVED') {
    throw new ApiError(409, 'COURSE_ARCHIVED', `${op} is blocked while archived. Use unarchive.`);
  }
}

export function ensureStructuralAllowed(course: {
  status: string;
  deletionRequestedAt: Date | null;
}): void {
  ensureMutable(course, 'Structural change');
  if (course.status !== 'DRAFT') {
    throw new ApiError(
      409,
      'COURSE_NOT_DRAFT',
      'Structural and media changes are allowed only in DRAFT.',
    );
  }
}

/** Owner-approved additions to live courses; existing structural edits stay draft-only. */
export function ensureLessonAdditionAllowed(course: {
  status: string;
  deletionRequestedAt: Date | null;
}): void {
  ensureMutable(course, 'Lesson addition');
  if (course.status !== 'DRAFT' && course.status !== 'PUBLISHED') {
    throw new ApiError(409, 'COURSE_NOT_DRAFT', 'Lesson addition and initial media upload require DRAFT or PUBLISHED.');
  }
}

export async function resolveSubjectId(
  prisma: PrismaClient | TxClient,
  raw: unknown,
): Promise<string | null> {
  if (raw === null) return null;
  const id = assertUuid(raw, 'subjectId');
  const subject = await prisma.subject.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!subject) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  if (!subject.active) throw new ApiError(409, 'SUBJECT_INACTIVE', 'Subject is inactive.');
  return subject.id;
}

export async function resolveTeacherId(
  prisma: PrismaClient | TxClient,
  raw: unknown,
): Promise<string | null> {
  if (raw === null) return null;
  const id = assertUuid(raw, 'teacherId');
  const teacher = await prisma.teacher.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!teacher) throw new ApiError(404, 'TEACHER_NOT_FOUND', 'Teacher not found.');
  if (!teacher.active) throw new ApiError(409, 'TEACHER_INACTIVE', 'Teacher is inactive.');
  return teacher.id;
}
