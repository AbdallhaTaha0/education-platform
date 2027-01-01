import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { audit } from '../catalog/audit.js';
import { ensureMutable } from '../catalog/courses/service.js';
import { withEntityLocks } from '../../infra/locks-do.js';

async function withCourseOwnerLocks<T>(
  prisma: PrismaClient,
  courseId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const owner = prisma.course?.findUnique
    ? await prisma.course.findUnique({
        where: { id: courseId },
        select: { revisionOwnerId: true },
      })
    : null;
  const keys = owner?.revisionOwnerId
    ? [`course:${owner.revisionOwnerId}`, `course:${courseId}`]
    : [`course:${courseId}`];
  return withEntityLocks(keys, fn);
}
import {
  actorId,
  adminWriteFor,
  reorderCourseSectionsSafely,
  reorderSectionLessonsSafely,
} from './shared.js';

export function createContentRouter(prisma: PrismaClient): Router {
  const router = Router();
  const adminWrite = adminWriteFor('courses.manage');

  /** Toggle free preview flag on a lesson. */
  router.patch('/admin/ops/lessons/:lessonId/preview', ...adminWrite, async (req, res, next) => {
    try {
      const lessonId = String(req.params['lessonId'] ?? '');
      const isFreePreview = Boolean((req.body as Record<string, unknown> | undefined)?.['isFreePreview']);
      const lookup = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: {
          id: true,
          section: {
            select: {
              courseId: true,
              course: { select: { historical: true, deletionRequestedAt: true } },
            },
          },
        },
      });
      if (!lookup) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
      const courseId = lookup.section.courseId;
      const updated = await withCourseOwnerLocks(prisma, courseId, async () => {
        const course = await prisma.course.findUnique({
          where: { id: courseId },
        });
        if (!course || course.historical) {
          throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
        }
        if (course.deletionRequestedAt !== null) {
          throw new ApiError(409, 'DELETION_PENDING', 'Content deletion is pending.');
        }
        ensureMutable(course, 'Lesson preview update');
        return prisma.lesson.update({
          where: { id: lessonId },
          data: { isFreePreview },
          select: { id: true, isFreePreview: true, titleAr: true, titleEn: true },
        });
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: isFreePreview ? 'LESSON_PREVIEW_ENABLED' : 'LESSON_PREVIEW_DISABLED',
        entityType: 'Lesson',
        entityId: updated.id,
        metadata: { isFreePreview, courseId },
      });
      res.json(ok(updated));
    } catch (err) {
      next(err);
    }
  });

  /** Reorder sections in a course OR lessons in a section safely. */
  router.post('/admin/ops/courses/:courseId/reorder', ...adminWrite, async (req, res, next) => {
    try {
      const courseId = String(req.params['courseId'] ?? '');
      const body = (req.body ?? {}) as {
        sectionIds?: string[];
        sectionId?: string;
        lessonIds?: string[];
      };
      let auditMeta: Record<string, unknown>;
      if (Array.isArray(body.sectionIds) && body.sectionIds.length > 0) {
        const ids = body.sectionIds;
        if (new Set(ids).size !== ids.length) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Duplicate section IDs are not allowed.');
        }
        await withCourseOwnerLocks(prisma, courseId, () =>
          reorderCourseSectionsSafely(prisma, courseId, ids),
        );
        auditMeta = { kind: 'sections', sectionIds: ids };
      } else if (body.sectionId && Array.isArray(body.lessonIds) && body.lessonIds.length > 0) {
        const sectionId = body.sectionId;
        const ids = body.lessonIds;
        if (new Set(ids).size !== ids.length) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Duplicate lesson IDs are not allowed.');
        }
        await withCourseOwnerLocks(prisma, courseId, () =>
          reorderSectionLessonsSafely(prisma, courseId, sectionId, ids),
        );
        auditMeta = { kind: 'lessons', sectionId, lessonIds: ids };
      } else {
        throw new ApiError(400, 'VALIDATION_ERROR', 'sectionIds or sectionId + lessonIds required.');
      }
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'COURSE_CONTENT_REORDERED',
        entityType: 'Course',
        entityId: courseId,
        metadata: auditMeta,
      });
      res.json(ok({ reordered: true }));
    } catch (err) {
      next(err);
    }
  });

  /** Duplicate an assessment as a new DRAFT on the same lesson. */
  router.post('/admin/ops/assessments/:assessmentId/clone', ...adminWrite, async (req, res, next) => {
    try {
      const assessmentId = String(req.params['assessmentId'] ?? '');
      const source = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: { lesson: { select: { section: { select: { courseId: true } } } } },
      });
      if (!source) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
      const courseId = source.lesson.section.courseId;
      const cloned = await withCourseOwnerLocks(prisma, courseId, async () => {
        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course || course.historical) {
          throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
        }
        if (course.deletionRequestedAt !== null) {
          throw new ApiError(409, 'DELETION_PENDING', 'Content deletion is pending.');
        }
        ensureMutable(course, 'Assessment clone');
        const rawContent = (source.content ?? {}) as Record<string, unknown>;
        const clonedContent = {
          ...rawContent,
          ...(typeof rawContent['titleAr'] === 'string'
            ? { titleAr: `${rawContent['titleAr']} (نسخة)` }
            : {}),
          ...(typeof rawContent['titleEn'] === 'string'
            ? { titleEn: `${rawContent['titleEn']} (Copy)` }
            : {}),
        };
        return prisma.assessment.create({
          data: {
            lessonId: source.lessonId,
            kind: source.kind,
            required: source.required,
            status: 'DRAFT',
            content: clonedContent as never,
            version: 0,
          },
        });
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'ASSESSMENT_CLONED',
        entityType: 'Assessment',
        entityId: cloned.id,
        metadata: { sourceId: source.id, courseId },
      });
      res.status(201).json(ok({ id: cloned.id }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
