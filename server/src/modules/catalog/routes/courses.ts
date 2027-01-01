import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import { limit, readGuardFor, writeGuardFor } from './guards.js';
import {
  createCourse,
  getCourseAdmin,
  listCoursesAdmin,
  listCoursesAdminPage,
  updateCourse,
} from '../courses/service.js';
import { parseListPage } from '../../../list-pagination.js';
import { archiveCourse, requestTransition, unarchiveCourse } from '../lifecycle/service.js';
import { availableLifecycleActions } from '../lifecycle/policy.js';
import type { CatalogRouteContext } from '../types.js';
import { asyncRoute, authOf } from './shared.js';
import { readCourseCover } from '../courses/cover.js';
import { createStorageClient } from '../../../infra/storage.js';

export function createCourseAdminRouter(ctx: CatalogRouteContext): Router {
  const router = Router();
  const courseReadGuard = readGuardFor(
    'courses.manage',
    'courses.publish_delete',
    'grading.review',
    'parent_reports.manage',
    'students.enrollments',
    'packages.manage',
  );
  const courseManageWriteGuard = writeGuardFor('courses.manage');
  const courseLifecycleReadGuard = readGuardFor('courses.publish_delete', 'courses.manage');
  const courseLifecycleWriteGuard = writeGuardFor('courses.publish_delete');

  router.get('/catalog/courses/:id/cover', [...courseReadGuard], asyncRoute(async (req, res) => {
    const image = await readCourseCover(ctx.prisma, req.params.id, true, createStorageClient(ctx.config));
    res.set({ 'Content-Type': image.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(Buffer.from(image.bytes));
  }));

  router.get(
    '/catalog/courses',
    [...courseReadGuard],
    asyncRoute(async (req, res) => {
      const paging = parseListPage(req.query);
      if (paging) {
        res.status(200).json(ok(await listCoursesAdminPage(ctx.prisma, paging)));
        return;
      }
      res.status(200).json(ok({ courses: await listCoursesAdmin(ctx.prisma) }));
    }),
  );

  router.post(
    '/catalog/courses',
    [...courseManageWriteGuard, limit()],
    asyncRoute(async (req, res) => {
      const created = await createCourse(ctx.prisma, authOf(req).userId, req.body);
      res.status(201).json(ok({ course: created }));
    }),
  );

  router.get(
    '/catalog/courses/:id',
    [...courseReadGuard],
    asyncRoute(async (req, res) => {
      const course = await getCourseAdmin(ctx.prisma, req.params['id'] as string);
      res.status(200).json(ok({ course }));
    }),
  );

  router.patch(
    '/catalog/courses/:id',
    [...courseManageWriteGuard],
    asyncRoute(async (req, res) => {
      const updated = await updateCourse(
        ctx.prisma,
        authOf(req).userId,
        req.params['id'] as string,
        req.body,
      );
      res.status(200).json(ok({ course: updated }));
    }),
  );

  router.get(
    '/catalog/courses/:id/lifecycle-actions',
    [...courseLifecycleReadGuard],
    asyncRoute(async (req, res) => {
      const course = await getCourseAdmin(ctx.prisma, req.params['id'] as string);
      const actions = availableLifecycleActions(course.status);
      res.status(200).json(ok({ actions }));
    }),
  );

  router.post(
    '/catalog/courses/:id/transitions',
    [...courseLifecycleWriteGuard],
    asyncRoute(async (req, res) => {
      const body = req.body as { to?: unknown };
      const updated = await requestTransition(
        ctx.prisma,
        authOf(req).userId,
        req.params['id'] as string,
        String(body.to ?? ''),
      );
      res.status(200).json(ok({ course: updated }));
    }),
  );

  router.post(
    '/catalog/courses/:id/archive',
    [...courseLifecycleWriteGuard],
    asyncRoute(async (req, res) => {
      const updated = await archiveCourse(
        ctx.prisma,
        authOf(req).userId,
        req.params['id'] as string,
      );
      res.status(200).json(ok({ course: updated }));
    }),
  );

  router.post(
    '/catalog/courses/:id/unarchive',
    [...courseLifecycleWriteGuard],
    asyncRoute(async (req, res) => {
      const updated = await unarchiveCourse(
        ctx.prisma,
        authOf(req).userId,
        req.params['id'] as string,
      );
      res.status(200).json(ok({ course: updated }));
    }),
  );

  return router;
}
