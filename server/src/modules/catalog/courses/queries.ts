import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { pageInfo, type ListPage } from '../../../list-pagination.js';
import type { PublicCourse } from '../types.js';
import { assertUuid, rejectUnknownFields, validateSlug } from '../validation.js';
import { effectiveHierarchy } from './revisions.js';

const DEFAULT_LIST_LIMIT = 100;
const MAX_BOUNDED_COURSES = 500;

function toPublicCourse(row: {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverId: string | null;
  publishedAt: Date | null;
  grade: string | null;
  academicYear: string | null;
  term: number | null;
  courseKind: string | null;
  teachingMonth: string | null;
  subject?: { id: string; slug: string; nameAr: string; nameEn: string } | null;
  teacher?: {
    id: string;
    slug: string;
    nameAr: string;
    nameEn: string;
    bioAr: string | null;
    bioEn: string | null;
  } | null;
  plans: {
    id: string;
    currentPricePiastres: number;
    previousPricePiastres: number | null;
    durationDays: number | null;
    accessMode: 'DURATION' | 'TERM_END' | 'YEAR_END' | 'UNTIL_REMOVAL';
    accessEndsAt: Date | null;
  }[];
}): PublicCourse {
  return {
    id: row.id,
    slug: row.slug,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    coverUrl: row.coverId ? `/catalog/courses/${row.id}/cover?v=${row.coverId}` : null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    subject: row.subject
      ? {
          id: row.subject.id,
          slug: row.subject.slug,
          nameAr: row.subject.nameAr,
          nameEn: row.subject.nameEn,
        }
      : null,
    teacher: row.teacher
      ? {
          id: row.teacher.id,
          slug: row.teacher.slug,
          nameAr: row.teacher.nameAr,
          nameEn: row.teacher.nameEn,
          bioAr: row.teacher.bioAr,
          bioEn: row.teacher.bioEn,
        }
      : null,
    academic: {
      grade: row.grade,
      academicYear: row.academicYear,
      term: row.term,
      courseKind: row.courseKind,
      teachingMonth: row.teachingMonth,
    },
    plans: row.plans.map((p) => ({
      id: p.id,
      currentPricePiastres: p.currentPricePiastres,
      previousPricePiastres: p.previousPricePiastres,
      durationDays: p.durationDays,
      accessMode: p.accessMode,
      accessEndsAt: p.accessEndsAt?.toISOString() ?? null,
    })),
  };
}

function buildPublishedCourseWhere(filters: Record<string, unknown>): Record<string, unknown> {
  rejectUnknownFields(
    filters,
    new Set([
      'grade',
      'academicYear',
      'term',
      'courseKind',
      'teachingMonth',
      'subjectId',
      'teacherId',
      'subjectSlug',
      'teacherSlug',
    ]),
  );
  const where: Record<string, unknown> = {};
  for (const field of ['grade', 'academicYear', 'courseKind', 'teachingMonth'] as const) {
    if (filters[field] !== undefined) {
      const value = filters[field];
      if (typeof value !== 'string' || value.length > 20)
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid catalog filter.');
      if (field === 'grade' && !['FIRST_SECONDARY', 'SECOND_SECONDARY'].includes(value))
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid grade.');
      if (field === 'courseKind' && !['MONTHLY_EXPLANATION', 'REVISION'].includes(value))
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid course kind.');
      if (field === 'academicYear' && !/^\d{4}\/\d{4}$/.test(value))
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid academic year.');
      if (field === 'teachingMonth' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value))
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid teaching month.');
      where[field] = value;
    }
  }
  if (filters.term !== undefined) {
    if (filters.term !== '1' && filters.term !== '2')
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid term.');
    where.term = Number(filters.term);
  }
  if (filters.subjectId !== undefined) {
    where.subjectId = assertUuid(filters.subjectId, 'subjectId');
  }
  if (filters.teacherId !== undefined) {
    where.teacherId = assertUuid(filters.teacherId, 'teacherId');
  }
  if (filters.subjectSlug !== undefined) {
    where.subject = { slug: validateSlug(filters.subjectSlug), active: true };
  }
  if (filters.teacherSlug !== undefined) {
    where.teacher = { slug: validateSlug(filters.teacherSlug), active: true };
  }
  return { status: 'PUBLISHED', deletionRequestedAt: null, ...where };
}

export async function listPublishedCoursesBounded(
  prisma: PrismaClient,
  take = DEFAULT_LIST_LIMIT,
): Promise<PublicCourse[]> {
  const limit = Math.max(1, Math.min(MAX_BOUNDED_COURSES, Math.trunc(take)));
  const rows = await prisma.course.findMany({
    where: { status: 'PUBLISHED', deletionRequestedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { plans: true, subject: true, teacher: true },
    take: limit,
  });
  return rows.map(toPublicCourse);
}

export async function listPublishedCourses(
  prisma: PrismaClient,
  filters: Record<string, unknown> = {},
  paging?: Pick<ListPage, 'page' | 'pageSize'>,
): Promise<PublicCourse[]> {
  const where = buildPublishedCourseWhere(filters);
  const rows = await prisma.course.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { plans: true, subject: true, teacher: true },
    ...(paging ? { take: paging.pageSize, skip: (paging.page - 1) * paging.pageSize } : {}),
  });
  return rows.map(toPublicCourse);
}

export async function listPublishedCoursesPage(
  prisma: PrismaClient,
  filters: Record<string, unknown>,
  paging: ListPage,
): Promise<{ courses: PublicCourse[]; pagination: { page: number; pageSize: number; total: number } }> {
  const where = buildPublishedCourseWhere(filters);
  const total = await prisma.course.count({ where });
  const pagination = pageInfo(paging, total);
  const rows = await prisma.course.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { plans: true, subject: true, teacher: true },
    take: pagination.pageSize,
    skip: (pagination.page - 1) * pagination.pageSize,
  });
  return { courses: rows.map(toPublicCourse), pagination };
}

export async function getPublishedCourseBySlug(
  prisma: PrismaClient,
  slug: string,
): Promise<PublicCourse> {
  const clean = slug.trim().toLowerCase();
  const row = await prisma.course.findUnique({
    where: { slug: clean },
    include: { plans: true, subject: true, teacher: true },
  });
  if (row === null || row.status !== 'PUBLISHED' || row.deletionRequestedAt !== null) {
    throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
  }
  return toPublicCourse(row);
}

export async function listCoursesAdmin(
  prisma: PrismaClient,
  paging?: Pick<ListPage, 'page' | 'pageSize'>,
) {
  return prisma.course.findMany({
    where: { revisionOwnerId: null },
    orderBy: { createdAt: 'desc' },
    include: { plans: true, subject: true, teacher: true, _count: { select: { sections: true } } },
    ...(paging ? { take: paging.pageSize, skip: (paging.page - 1) * paging.pageSize } : {}),
  });
}

export async function listCoursesAdminPage(prisma: PrismaClient, paging: ListPage) {
  const where = { revisionOwnerId: null };
  const total = await prisma.course.count({ where });
  const pagination = pageInfo(paging, total);
  const courses = await listCoursesAdmin(prisma, {
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  return { courses, pagination };
}

export async function getCourseAdmin(prisma: PrismaClient, courseId: string) {
  assertUuid(courseId, 'courseId');
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, historical: true },
  });
  if (course === null) throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
  if (course.historical) throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
  return effectiveHierarchy(prisma, courseId);
}
