import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError, ok } from '../identity/errors.js';
import { rateLimit } from '../identity/middleware.js';

export function createPreviewRouter(
  prisma: PrismaClient,
  storage?: StorageClient | null,
): Router {
  const router = Router();

  /** Public free preview metadata for a published course. */
  router.get('/catalog/courses/:slug/preview', rateLimit('preview-meta', { windowSec: 60, max: 60 }), async (req, res, next) => {
    try {
      const slug = String(req.params['slug'] ?? '');
      const course = await prisma.course.findFirst({
        where: { slug, status: 'PUBLISHED', historical: false, deletionRequestedAt: null },
        select: {
          id: true,
          sections: {
            orderBy: { position: 'asc' },
            select: {
              lessons: {
                where: { isFreePreview: true },
                orderBy: { position: 'asc' },
                select: {
                  id: true,
                  titleAr: true,
                  titleEn: true,
                  media: { select: { status: true, durationSeconds: true, assetId: true, retiredAt: true } },
                },
              },
            },
          },
        },
      });
      if (!course) {
        res.json(ok({ previews: [] }));
        return;
      }
      const previews = course.sections
        .flatMap((s) => s.lessons)
        .filter(
          (l) =>
            l.media?.status === 'READY' &&
            !l.media.retiredAt &&
            Boolean(l.media.assetId),
        )
        .map((l) => ({
          lessonId: l.id,
          titleAr: l.titleAr,
          titleEn: l.titleEn,
          durationSeconds: l.media?.durationSeconds ?? null,
          streamUrl: `/api/catalog/preview-video/${encodeURIComponent(l.id)}`,
        }));
      res.json(ok({ previews }));
    } catch (err) {
      next(err);
    }
  });

  /** Public redirect to short-lived R2 signed URL for explicitly marked free-preview lessons ONLY (0 Worker RAM). */
  router.get('/catalog/preview-video/:lessonId', rateLimit('preview-video', { windowSec: 60, max: 60 }), async (req, res, next) => {
    try {
      const lessonId = String(req.params['lessonId'] ?? '');
      const lesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: {
          isFreePreview: true,
          section: {
            select: {
              course: { select: { status: true, deletionRequestedAt: true, historical: true } },
            },
          },
          media: { select: { status: true, assetId: true, retiredAt: true } },
        },
      });
      if (
        !lesson ||
        !lesson.isFreePreview ||
        lesson.section.course.status !== 'PUBLISHED' ||
        Boolean(lesson.section.course.historical) ||
        lesson.section.course.deletionRequestedAt !== null ||
        lesson.media?.status !== 'READY' ||
        Boolean(lesson.media.retiredAt) ||
        !lesson.media.assetId ||
        !storage
      ) {
        throw new ApiError(404, 'NOT_FOUND', 'Free preview video not available.');
      }
      const objectId = lesson.media.assetId;
      const key = objectId.startsWith('lesson-videos/') ? objectId : `lesson-videos/${objectId}`;
      const signedUrl = storage.presign('GET', key, 1800);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, signedUrl);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
