import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import { getPublishedCourseBySlug, listPublishedCourses } from '../courses/service.js';
import type { CatalogRouteContext } from '../types.js';
import { asyncRoute } from './shared.js';
import { listPackages, memberInclude, publicPackage } from '../packages.js';
import { assertUuid } from '../validation.js';
import { ApiError } from '../../identity/errors.js';
import { readCourseCover } from '../courses/cover.js';
import { createStorageClient } from '../../../infra/storage.js';
import { listPublicSubjects } from '../subjects.js';
import { listPublicTeachers } from '../teachers.js';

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
    asyncRoute(async (_req, res) => {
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
    '/courses',
    asyncRoute(async (req, res) => {
      res.status(200).json(ok({ courses: await listPublishedCourses(ctx.prisma, req.query) }));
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
