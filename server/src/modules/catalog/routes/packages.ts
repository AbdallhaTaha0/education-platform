import { Router } from 'express';
import { ok } from '../../identity/errors.js';
import { createStorageClient } from '../../../infra/storage.js';
import { readPackageCover } from '../courses/cover.js';
import { deletePackage, listPackages, listPackagesPage, savePackage } from '../packages.js';
import type { CatalogRouteContext } from '../types.js';
import { readGuardFor, writeGuardFor, limit } from './guards.js';
import { asyncRoute, authOf } from './shared.js';
import { parseListPage } from '../../../list-pagination.js';

export function createPackageAdminRouter(ctx: CatalogRouteContext) {
  const router = Router();
  const readGuard = readGuardFor('packages.manage');
  const writeGuard = writeGuardFor('packages.manage');
  router.get(
    '/catalog/packages/:id/cover',
    [...readGuard],
    asyncRoute(async (req, res) => {
      const image = await readPackageCover(
        ctx.prisma,
        req.params.id as string,
        true,
        createStorageClient(ctx.config),
      );
      res
        .set({
          'Content-Type': image.mime,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        })
        .send(Buffer.from(image.bytes));
    }),
  );
  router.get(
    '/catalog/packages',
    [...readGuard],
    asyncRoute(async (req, res) => {
      const paging = parseListPage(req.query);
      if (paging) {
        res.json(ok(await listPackagesPage(ctx.prisma, true, paging)));
        return;
      }
      res.json(ok({ packages: await listPackages(ctx.prisma, true) }));
    }),
  );
  router.post(
    '/catalog/packages',
    [...writeGuard, limit()],
    asyncRoute(async (req, res) => {
      res
        .status(201)
        .json(
          ok({
            package: await savePackage(
              ctx.prisma,
              authOf(req).userId,
              null,
              req.body,
              createStorageClient(ctx.config),
            ),
          }),
        );
    }),
  );
  router.patch(
    '/catalog/packages/:id',
    [...writeGuard],
    asyncRoute(async (req, res) => {
      res.json(
        ok({
          package: await savePackage(
            ctx.prisma,
            authOf(req).userId,
            req.params.id as string,
            req.body,
            createStorageClient(ctx.config),
          ),
        }),
      );
    }),
  );
  router.delete(
    '/catalog/packages/:id',
    [...writeGuard, limit()],
    asyncRoute(async (req, res) => {
      res.json(
        ok(
          await deletePackage(
            ctx.prisma,
            authOf(req).userId,
            req.params.id as string,
            createStorageClient(ctx.config),
          ),
        ),
      );
    }),
  );
  return router;
}
