import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { audit } from '../audit.js';
import { withCourseLock } from '../courseTx.js';
import { nonBlankString, rejectUnknownFields, validateSlug, assertUuid } from '../validation.js';
import type { PublicCourse } from '../types.js';
import { academicPlacement, type AcademicPlacement } from '../academic.js';
import { pageInfo, type ListPage } from '../../../list-pagination.js';
import { effectiveHierarchy } from './revisions.js';
import { cleanupUnusedCover, validateCourseCover } from './cover.js';
import { onCourseInvalidated, onCoursePublished } from '../packages-hooks.js';
import { schedulePackageHook } from '../packages-public.js';

const DEFAULT_LIST_LIMIT = 100;
const MAX_BOUNDED_COURSES = 500;

const CREATE_FIELDS = new Set([
  'slug',
  'titleAr',
  'titleEn',
  'descriptionAr',
  'descriptionEn',
  'academic',
  'coverImage',
  'subjectId',
  'teacherId',
]);
const UPDATE_FIELDS = new Set([
  'slug',
  'titleAr',
  'titleEn',
  'descriptionAr',
  'descriptionEn',
  'academic',
  'coverImage',
  'subjectId',
  'teacherId',
]);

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

async function resolveSubjectId(
  prisma: PrismaClient | import('../types.js').TxClient,
  raw: unknown,
): Promise<string | null> {
  if (raw === null) return null;
  const id = assertUuid(raw, 'subjectId');
  const subject = await prisma.subject.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!subject) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  if (!subject.active) throw new ApiError(409, 'SUBJECT_INACTIVE', 'Subject is inactive.');
  return subject.id;
}

async function resolveTeacherId(
  prisma: PrismaClient | import('../types.js').TxClient,
  raw: unknown,
): Promise<string | null> {
  if (raw === null) return null;
  const id = assertUuid(raw, 'teacherId');
  const teacher = await prisma.teacher.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!teacher) throw new ApiError(404, 'TEACHER_NOT_FOUND', 'Teacher not found.');
  if (!teacher.active) throw new ApiError(409, 'TEACHER_INACTIVE', 'Teacher is inactive.');
  return teacher.id;
}

export async function createCourse(prisma: PrismaClient, actorId: string, raw: unknown) {
  rejectUnknownFields(raw, CREATE_FIELDS);
  const body = raw as Record<string, unknown>;
  const slug = validateSlug(body['slug']);
  const titleAr = nonBlankString(body['titleAr'], 'titleAr', 300);
  const titleEn = nonBlankString(body['titleEn'], 'titleEn', 300);
  const descriptionAr = nonBlankString(body['descriptionAr'], 'descriptionAr', 5000);
  const descriptionEn = nonBlankString(body['descriptionEn'], 'descriptionEn', 5000);
  const subjectId =
    body['subjectId'] !== undefined ? await resolveSubjectId(prisma, body['subjectId']) : undefined;
  const teacherId =
    body['teacherId'] !== undefined ? await resolveTeacherId(prisma, body['teacherId']) : undefined;
  if ((await prisma.course.findUnique({ where: { slug } })) !== null) {
    throw new ApiError(409, 'SLUG_TAKEN', 'Slug is already taken.');
  }
  const created = await prisma.course.create({
    data: {
      slug,
      titleAr,
      titleEn,
      descriptionAr,
      descriptionEn,
      status: 'DRAFT',
      ...(subjectId ? { subject: { connect: { id: subjectId } } } : {}),
      ...(teacherId ? { teacher: { connect: { id: teacherId } } } : {}),
      ...(body.coverImage === undefined ? {} : { cover: { create: validateCourseCover(body.coverImage) } }),
      ...(body.academic === undefined ? {} : academicPlacement(body.academic)),
    },
    include: { subject: true, teacher: true },
  });
  await audit(prisma, {
    actorUserId: actorId,
    action: 'COURSE_CREATED',
    entityType: 'Course',
    entityId: created.id,
    metadata: { slug },
  });
  return created;
}

export async function updateCourse(
  prisma: PrismaClient,
  actorId: string,
  courseId: string,
  raw: unknown,
) {
  assertUuid(courseId, 'courseId');
  rejectUnknownFields(raw, UPDATE_FIELDS);
  const body = raw as Record<string, unknown>;
  const data: Partial<AcademicPlacement> & {
    slug?: string;
    titleAr?: string;
    titleEn?: string;
    descriptionAr?: string;
    descriptionEn?: string;
    subjectId?: string | null;
    teacherId?: string | null;
    cover?: { create: ReturnType<typeof validateCourseCover> };
  } = {};
  if (body.academic !== undefined) Object.assign(data, academicPlacement(body.academic));
  if (body.coverImage !== undefined) data.cover = { create: validateCourseCover(body.coverImage) };
  if (body['slug'] !== undefined) data.slug = validateSlug(body['slug']);
  if (body['titleAr'] !== undefined) data.titleAr = nonBlankString(body['titleAr'], 'titleAr', 300);
  if (body['titleEn'] !== undefined) data.titleEn = nonBlankString(body['titleEn'], 'titleEn', 300);
  if (body['descriptionAr'] !== undefined)
    data.descriptionAr = nonBlankString(body['descriptionAr'], 'descriptionAr', 5000);
  if (body['descriptionEn'] !== undefined)
    data.descriptionEn = nonBlankString(body['descriptionEn'], 'descriptionEn', 5000);
  if (body['subjectId'] !== undefined) {
    data.subjectId = body['subjectId'] === null ? null : assertUuid(body['subjectId'], 'subjectId');
  }
  if (body['teacherId'] !== undefined) {
    data.teacherId = body['teacherId'] === null ? null : assertUuid(body['teacherId'], 'teacherId');
  }
  if (Object.keys(data).length === 0)
    throw new ApiError(400, 'VALIDATION_ERROR', 'No updatable fields.');
  const outcome = await withCourseLock(prisma, courseId, async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (course === null) throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
    ensureMutable(course, 'Course update');
    if (body['subjectId'] !== undefined) {
      data.subjectId = await resolveSubjectId(tx, body['subjectId']);
    }
    if (body['teacherId'] !== undefined) {
      data.teacherId = await resolveTeacherId(tx, body['teacherId']);
    }
    if (body.academic !== undefined) {
      const effective = { ...course, ...data };
      const plans = await tx.subscriptionPlan.findMany({ where: { courseId } });
      if (
        plans.some(
          (p) =>
            ['TERM_END', 'YEAR_END'].includes(p.accessMode) &&
            (!effective.academicYear || (p.accessMode === 'TERM_END' && !effective.term)),
        )
      ) {
        throw new ApiError(
          409,
          'VALIDATION_ERROR',
          'Academic placement is required by an existing access plan.',
        );
      }
    }
    try {
      if (data.slug && course.revisionOwnerId) {
        const taken = await tx.course.findUnique({ where: { slug: data.slug } });
        if (taken && taken.id !== course.revisionOwnerId) throw new ApiError(409, 'SLUG_TAKEN', 'Slug is already taken.');
      }
      const { subjectId: nextSubjectId, teacherId: nextTeacherId, ...restData } = data;
      const updatePayload = {
        ...restData,
        ...(nextSubjectId !== undefined
          ? { subject: nextSubjectId === null ? { disconnect: true } : { connect: { id: nextSubjectId } } }
          : {}),
        ...(nextTeacherId !== undefined
          ? { teacher: nextTeacherId === null ? { disconnect: true } : { connect: { id: nextTeacherId } } }
          : {}),
      };
      const updated = await tx.course.update({
        where: { id: courseId },
        data: course.revisionOwnerId && restData.slug ? { ...updatePayload, slug: course.slug, requestedSlug: restData.slug } : updatePayload,
        include: { subject: true, teacher: true },
      });
      await audit(tx, {
        actorUserId: actorId,
        action: 'COURSE_UPDATED',
        entityType: 'Course',
        entityId: courseId,
        metadata: { fields: Object.keys(data) },
      });
      const shouldSyncPackages =
        course.status === 'PUBLISHED' &&
        !course.revisionOwnerId &&
        (body.academic !== undefined || body['subjectId'] !== undefined || body['teacherId'] !== undefined);
      const replacedCoverId =
        body.coverImage !== undefined && course.coverId && course.coverId !== updated.coverId
          ? course.coverId
          : null;
      return { value: updated, shouldSyncPackages, replacedCoverId };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002')
        throw new ApiError(409, 'SLUG_TAKEN', 'Slug is already taken.');
      throw err;
    }
  });
  if (outcome.replacedCoverId) {
    await cleanupUnusedCover(prisma, outcome.replacedCoverId);
  }
  if (outcome.shouldSyncPackages) {
    await schedulePackageHook('course-metadata-updated', async () => {
      await onCourseInvalidated(prisma, courseId, { trigger: 'update', reason: 'METADATA_DRIFT' });
      await onCoursePublished(prisma, courseId, { trigger: 'update' });
    });
  }
  return outcome.value;
}
