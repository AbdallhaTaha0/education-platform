import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { academicPlacement, type AcademicPlacement } from '../academic.js';
import { audit } from '../audit.js';
import { withCourseLock } from '../courseTx.js';
import { onCourseInvalidated, onCoursePublished } from '../packages-hooks.js';
import { schedulePackageHook } from '../packages-public.js';
import { assertUuid, nonBlankString, rejectUnknownFields, validateSlug } from '../validation.js';
import { cleanupUnusedCover, validateCourseCover } from './cover.js';
import { ensureMutable, resolveSubjectId, resolveTeacherId } from './guards.js';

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
  let created;
  try {
    created = await prisma.course.create({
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
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : '';
    if (code === 'P2002' || /UNIQUE constraint failed/i.test(msg)) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Slug is already taken.');
    }
    throw err;
  }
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
