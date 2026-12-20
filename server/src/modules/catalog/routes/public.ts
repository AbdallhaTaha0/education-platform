import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import {
  getPublishedCourseBySlug,
  listPublishedCourses,
  listPublishedCoursesPage,
} from '../courses/service.js';
import type { CatalogRouteContext, PublicPlan } from '../types.js';
import { asyncRoute } from './shared.js';
import { listPackages, listPackagesPage, memberInclude, publicPackage } from '../packages.js';
import { assertUuid, UUID_PATTERN } from '../validation.js';
import { ApiError } from '../../identity/errors.js';
import { readCourseCover } from '../courses/cover.js';
import { createStorageClient } from '../../../infra/storage.js';
import { listPublicSubjects } from '../subjects.js';
import { listPublicTeachers } from '../teachers.js';
import { parseListPage } from '../../../list-pagination.js';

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
    res.set({ 'Content-Type': image.mime, 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(image.bytes));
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
      res.json(ok({ package: publicPackage(row) }));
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
    '/courses/:slug',
    asyncRoute(async (req, res) => {
      const course = await getPublishedCourseBySlug(ctx.prisma, req.params['slug'] as string);
      res.status(200).json(ok({ course }));
    }),
  );
  return router;
}
