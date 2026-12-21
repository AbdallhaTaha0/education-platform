import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../src/infra/storage.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createPlatformOpsRouter } from '../../src/modules/platform-ops/routes.js';

interface LessonFixture {
  id: string;
  titleAr: string;
  titleEn: string;
  isFreePreview: boolean;
  media: {
    status: string;
    durationSeconds: number | null;
    assetId: string | null;
    externalAssetId: string | null;
    retiredAt?: Date | null;
  } | null;
}

function projectMedia(
  media: LessonFixture['media'],
  select: Record<string, boolean> | undefined,
): Record<string, unknown> | null {
  if (!media) return null;
  const normalized = { ...media, retiredAt: media.retiredAt ?? null };
  if (!select) return normalized;
  const projected: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled && key in normalized) {
      projected[key] = normalized[key as keyof typeof normalized];
    }
  }
  return projected;
}

function makeTestApp(prisma: PrismaClient, storage: StorageClient | null) {
  const app = express();
  app.use(express.json());
  app.set('identity', {
    prisma,
    redis: new InMemoryCache(),
    auth: {
      secret: 's'.repeat(40),
      issuer: 'fayq-test',
      audience: 'fayq-test',
      allowedOrigins: ['http://localhost:8080'],
    },
  });
  app.use(createPlatformOpsRouter({ prisma, storage }));
  app.use(errorHandler);
  return app;
}

function makePrisma(lessons: LessonFixture[]) {
  const courseFindFirst = vi.fn(
    async (args: {
      select?: {
        sections?: {
          select?: {
            lessons?: {
              select?: {
                media?: { select?: Record<string, boolean> };
              };
            };
          };
        };
      };
    }) => {
      const mediaSelect = args.select?.sections?.select?.lessons?.select?.media?.select;
      return {
        id: 'course-1',
        sections: [
          {
            lessons: lessons
              .filter((l) => l.isFreePreview)
              .map((l) => ({
                id: l.id,
                titleAr: l.titleAr,
                titleEn: l.titleEn,
                media: projectMedia(l.media, mediaSelect),
              })),
          },
        ],
      };
    },
  );

  const lessonFindUnique = vi.fn(
    async (args: {
      where: { id: string };
      select?: { media?: { select?: Record<string, boolean> } };
    }) => {
      const found = lessons.find((l) => l.id === args.where.id);
      if (!found) return null;
      return {
        isFreePreview: found.isFreePreview,
        section: {
          course: { status: 'PUBLISHED', deletionRequestedAt: null, historical: false },
        },
        media: args.select?.media?.select
          ? projectMedia(found.media, args.select.media.select)
          : found.media
            ? {
                status: found.media.status,
                assetId: found.media.assetId,
                retiredAt: found.media.retiredAt ?? null,
              }
            : null,
      };
    },
  );

  return {
    prisma: {
      course: { findFirst: courseFindFirst },
      lesson: { findUnique: lessonFindUnique },
    } as unknown as PrismaClient,
    courseFindFirst,
    lessonFindUnique,
  };
}

describe('WP-P1-4 free preview video predicate', () => {
  it('excludes READY lessons with assetId: null even when externalAssetId is set', async () => {
    const { prisma, courseFindFirst } = makePrisma([
      {
        id: 'lesson-drm-only',
        titleAr: 'درس بدون أصل R2',
        titleEn: 'Lesson without R2 asset',
        isFreePreview: true,
        media: {
          status: 'READY',
          durationSeconds: 180,
          assetId: null,
          externalAssetId: 'ext-asset-123',
        },
      },
    ]);

    const app = makeTestApp(prisma, null);
    const res = await request(app).get('/catalog/courses/test-course/preview');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { previews: [] } });
    expect(courseFindFirst).toHaveBeenCalledTimes(1);
    const mediaSelect =
      courseFindFirst.mock.calls[0]?.[0]?.select?.sections?.select?.lessons?.select?.media?.select;
    expect(mediaSelect).toEqual({
      status: true,
      durationSeconds: true,
      assetId: true,
      retiredAt: true,
    });
  });

  it('includes READY lessons with assetId and redirects preview-video to signed URL with no-store', async () => {
    const signedUrl = 'https://r2.example.test/signed/lesson-videos/r2-obj-1?sig=abc';
    const presign = vi.fn(() => signedUrl);
    const storage = { presign } as unknown as StorageClient;

    const { prisma } = makePrisma([
      {
        id: 'lesson-drm-only',
        titleAr: 'درس بدون أصل R2',
        titleEn: 'Lesson without R2 asset',
        isFreePreview: true,
        media: {
          status: 'READY',
          durationSeconds: 120,
          assetId: null,
          externalAssetId: 'ext-asset-123',
        },
      },
      {
        id: 'lesson-r2-ready',
        titleAr: 'درس معاينة',
        titleEn: 'Preview Lesson',
        isFreePreview: true,
        media: {
          status: 'READY',
          durationSeconds: 245,
          assetId: 'r2-obj-1',
          externalAssetId: null,
        },
      },
    ]);

    const app = makeTestApp(prisma, storage);

    const metaRes = await request(app).get('/catalog/courses/test-course/preview');
    expect(metaRes.status).toBe(200);
    expect(metaRes.body).toEqual({
      data: {
        previews: [
          {
            lessonId: 'lesson-r2-ready',
            titleAr: 'درس معاينة',
            titleEn: 'Preview Lesson',
            durationSeconds: 245,
            streamUrl: '/api/catalog/preview-video/lesson-r2-ready',
          },
        ],
      },
    });

    const videoRes = await request(app).get('/catalog/preview-video/lesson-r2-ready');
    expect(videoRes.status).toBe(302);
    expect(videoRes.headers['location']).toBe(signedUrl);
    expect(videoRes.headers['cache-control']).toBe('no-store');
    expect(presign).toHaveBeenCalledWith('GET', 'lesson-videos/r2-obj-1', 1800);
  });
});
