import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import {
  getPublishedCourseBySlug,
  listPublishedCourses,
  listPublishedCoursesPage,
} from '../courses/service.js';
import type { CatalogRouteContext, PublicPlan } from '../types.js';
import { asyncRoute } from './shared.js';
import { listPackages, listPackagesPage, memberInclude, publicPackageView } from '../packages.js';
import { assertUuid, UUID_PATTERN } from '../validation.js';
import { ApiError } from '../../identity/errors.js';
import { readCourseCover, readPackageCover } from '../courses/cover.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { createStorageClient } from '../../../infra/storage.js';
import { listPublicSubjects } from '../subjects.js';
import { listPublicTeachers } from '../teachers.js';
import { parseListPage } from '../../../list-pagination.js';
import { rateLimit } from '../../identity/middleware.js';

export function createCatalogPublicRouter(ctx: CatalogRouteContext): Router {
  const router = Router();
  router.get(
    '/subjects',
    asyncRoute(async (_req, res) => {
      res.json(ok({ subjects: await listPublicSubjects(ctx.prisma) }));
    }),
  );
  router.get(
    '/teachers',
    asyncRoute(async (_req, res) => {
      res.json(ok({ teachers: await listPublicTeachers(ctx.prisma) }));
    }),
  );
  router.get('/courses/:id/cover', asyncRoute(async (req, res) => {
    const image = await readCourseCover(ctx.prisma, req.params.id, false, createStorageClient(ctx.config));
    const cacheControl =
      typeof req.query.v === 'string' && req.query.v.length > 0
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate';
    res.set({ 'Content-Type': image.mime, 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(Buffer.from(image.bytes));
  }));
  router.get('/packages/:id/cover', asyncRoute(async (req, res) => {
    const image = await readPackageCover(ctx.prisma, req.params.id, false, createStorageClient(ctx.config));
    const cacheControl =
      typeof req.query.v === 'string' && req.query.v.length > 0
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate';
    res.set({ 'Content-Type': image.mime, 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(Buffer.from(image.bytes));
  }));
  router.get(
    '/packages',
    asyncRoute(async (req, res) => {
      const paging = parseListPage(req.query);
      if (paging) {
        res.json(ok(await listPackagesPage(ctx.prisma, false, paging)));
        return;
      }
      res.json(ok({ packages: await listPackages(ctx.prisma) }));
    }),
  );
  router.get(
    '/packages/:id',
    asyncRoute(async (req, res) => {
      const id = assertUuid(req.params.id);
      const row = await ctx.prisma.coursePackage.findUnique({
        where: { id },
        include: memberInclude,
      });
      if (!row || row.status !== 'PUBLISHED')
        throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
      res.json(ok({ package: publicPackageView(row) }));
    }),
  );
  router.get(
    '/plans/:planId',
    asyncRoute(async (req, res) => {
      const planId = String(req.params['planId'] ?? '');
      if (!UUID_PATTERN.test(planId)) {
        throw new ApiError(404, 'NOT_FOUND', 'Plan not found.');
      }
      const row = await ctx.prisma.subscriptionPlan.findUnique({
        where: { id: planId },
        select: {
          id: true,
          currentPricePiastres: true,
          previousPricePiastres: true,
          durationDays: true,
          accessMode: true,
          accessEndsAt: true,
          course: {
            select: {
              id: true,
              slug: true,
              titleAr: true,
              titleEn: true,
              status: true,
              historical: true,
              deletionRequestedAt: true,
              grade: true,
              academicYear: true,
              term: true,
              subject: { select: { id: true, slug: true, nameAr: true, nameEn: true } },
              teacher: { select: { id: true, slug: true, nameAr: true, nameEn: true } },
            },
          },
        },
      });
      if (
        !row ||
        row.course.status !== 'PUBLISHED' ||
        row.course.historical ||
        row.course.deletionRequestedAt !== null
      ) {
        throw new ApiError(404, 'NOT_FOUND', 'Plan not found.');
      }
      const plan: PublicPlan = {
        id: row.id,
        currentPricePiastres: row.currentPricePiastres,
        previousPricePiastres: row.previousPricePiastres,
        durationDays: row.durationDays,
        accessMode: row.accessMode,
        accessEndsAt: row.accessEndsAt?.toISOString() ?? null,
      };
      res.status(200).json(
        ok({
          plan,
          course: {
            id: row.course.id,
            slug: row.course.slug,
            titleAr: row.course.titleAr,
            titleEn: row.course.titleEn,
            grade: row.course.grade,
            academicYear: row.course.academicYear,
            term: row.course.term,
            subject: row.course.subject,
            teacher: row.course.teacher,
          },
        }),
      );
    }),
  );
  router.get(
    '/courses',
    asyncRoute(async (req, res) => {
      const paging = parseListPage(req.query);
      const filters = { ...(req.query as Record<string, unknown>) };
      delete filters['page'];
      delete filters['pageSize'];
      if (paging) {
        res.status(200).json(ok(await listPublishedCoursesPage(ctx.prisma, filters, paging)));
        return;
      }
      res.status(200).json(ok({ courses: await listPublishedCourses(ctx.prisma, filters) }));
    }),
  );
  router.get(
    '/courses/:slug/outline',
    rateLimit('preview-meta', { windowSec: 60, max: 60 }),
    asyncRoute(async (req, res) => {
      const slug = String(req.params['slug'] ?? '').trim().toLowerCase();
      const course = await ctx.prisma.course.findUnique({
        where: { slug },
        select: {
          status: true,
          historical: true,
          deletionRequestedAt: true,
          sections: {
            orderBy: { position: 'asc' },
            select: {
              id: true,
              titleAr: true,
              titleEn: true,
              lessons: {
                orderBy: { position: 'asc' },
                select: {
                  id: true,
                  titleAr: true,
                  titleEn: true,
                  isFreePreview: true,
                },
              },
            },
          },
        },
      });
      if (
        !course ||
        course.status !== 'PUBLISHED' ||
        course.historical ||
        course.deletionRequestedAt !== null
      ) {
        throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
      }
      const lessonIds = course.sections.flatMap((s) => s.lessons.map((l) => l.id));
      const durationByLesson = new Map<string, number | null>();
      const quizCountByLesson = new Map<string, number>();
      if (
        lessonIds.length > 0 &&
        typeof ctx.prisma.mediaMapping?.findMany === 'function' &&
        typeof ctx.prisma.assessment?.findMany === 'function'
      ) {
        const chunks = chunkForIn(lessonIds, 4);
        const [mediaRows, assessmentRows] = await Promise.all([
          Promise.all(
            chunks.map((idChunk) =>
              ctx.prisma.mediaMapping.findMany({
                where: { lessonId: { in: idChunk } },
                select: { lessonId: true, durationSeconds: true },
              }),
            ),
          ).then((pages) => pages.flat()),
          Promise.all(
            chunks.map((idChunk) =>
              ctx.prisma.assessment.findMany({
                where: { lessonId: { in: idChunk }, status: 'PUBLISHED' },
                select: { lessonId: true },
              }),
            ),
          ).then((pages) => pages.flat()),
        ]);
        for (const m of mediaRows) durationByLesson.set(m.lessonId, m.durationSeconds ?? null);
        for (const a of assessmentRows) {
          quizCountByLesson.set(a.lessonId, (quizCountByLesson.get(a.lessonId) ?? 0) + 1);
        }
      } else {
        for (const s of course.sections) {
          for (const l of s.lessons) {
            const embedded = l as unknown as {
              media?: { durationSeconds?: number | null } | null;
              assessments?: Array<{ id: string }>;
            };
            if (embedded.media !== undefined) {
              durationByLesson.set(l.id, embedded.media?.durationSeconds ?? null);
            }
            if (Array.isArray(embedded.assessments)) {
              quizCountByLesson.set(l.id, embedded.assessments.length);
            }
          }
        }
      }
      const sections = course.sections.map((section) => ({
        id: section.id,
        titleAr: section.titleAr,
        titleEn: section.titleEn,
        lessons: section.lessons.map((lesson) => ({
          id: lesson.id,
          titleAr: lesson.titleAr,
          titleEn: lesson.titleEn,
          durationSeconds: durationByLesson.get(lesson.id) ?? null,
          isFreePreview: Boolean(lesson.isFreePreview),
          quizCount: quizCountByLesson.get(lesson.id) ?? 0,
        })),
      }));
      res.status(200).json(ok({ sections }));
    }),
  );
  router.get(
    '/courses/:slug',
    asyncRoute(async (req, res) => {
      const course = await getPublishedCourseBySlug(ctx.prisma, req.params['slug'] as string);
      res.status(200).json(ok({ course }));
    }),
  );
  return router;
}
