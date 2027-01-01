import type { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../../identity/errors.js';
import { pageInfo, parseListPage } from '../../../list-pagination.js';
import { audit } from '../../catalog/audit.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { actorId, adminReadFor, adminWriteFor, ALLOWED_DISCOUNT_TYPES } from '../shared.js';
import {
  parseCreateCouponBody,
  parseUpdateCouponBody,
  serializeCoupon,
} from './validation.js';

export function registerAdminCouponRoutes(router: Router, prisma: PrismaClient): void {
  const adminRead = adminReadFor('coupons.manage');
  const adminWrite = adminWriteFor('coupons.manage');
  /** Admin Coupons CRUD (paginated + filtered). */
  router.get('/admin/ops/coupons', ...adminRead, async (req, res, next) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toUpperCase() : '';
      const activeRaw = typeof req.query['active'] === 'string' ? req.query['active'].trim() : '';
      const typeRaw = typeof req.query['discountType'] === 'string' ? req.query['discountType'].trim() : '';
      const where: Prisma.CouponWhereInput = {
        ...(q ? { code: { contains: q } } : {}),
        ...(activeRaw === 'true' ? { active: true } : activeRaw === 'false' ? { active: false } : {}),
        ...(ALLOWED_DISCOUNT_TYPES.has(typeRaw) ? { discountType: typeRaw } : {}),
      };
      const paging = parseListPage(req.query);
      const pagination = paging
        ? pageInfo(paging, await prisma.coupon.count({ where }))
        : undefined;
      const coupons = await prisma.coupon.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: pagination?.pageSize ?? 100,
        skip: pagination ? (pagination.page - 1) * pagination.pageSize : 0,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          coupons: coupons.map(serializeCoupon),
          ...(pagination ? { pagination } : {}),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/ops/coupons', ...adminWrite, async (req, res, next) => {
    try {
      const payload = parseCreateCouponBody((req.body ?? {}) as Record<string, unknown>);
      let created;
      try {
        created = await prisma.coupon.create({
          data: {
            ...payload,
            active: true,
          },
        });
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
          throw new ApiError(409, 'COUPON_CODE_EXISTS', 'A coupon with this code already exists.', {
            field: 'code',
          });
        }
        throw err;
      }
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'COUPON_CREATED',
        entityType: 'Coupon',
        entityId: created.id,
        metadata: {
          code: created.code,
          discountType: payload.discountType,
          discountValue: payload.discountValue,
        },
      });
      res.status(201).json(ok(serializeCoupon(created)));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/admin/ops/coupons/:id', ...adminWrite, async (req, res, next) => {
    try {
      const id = String(req.params['id'] ?? '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const lookup = await prisma.coupon.findUnique({ where: { id }, select: { code: true } });
      if (!lookup) {
        throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
      }

      const { updated, data } = await withEntityLocks([`coupon:${lookup.code}`], async () => {
        const existing = await prisma.coupon.findUnique({ where: { id } });
        if (!existing) {
          throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
        }
        const parsed = parseUpdateCouponBody(body, existing);
        const saved = await prisma.coupon.update({
          where: { id },
          data: parsed,
        });
        return { updated: saved, data: parsed };
      });
      const onlyActiveChanged = Object.keys(data).length === 1 && 'active' in data;
      await audit(prisma, {
        actorUserId: actorId(req),
        action: onlyActiveChanged
          ? updated.active
            ? 'COUPON_ENABLED'
            : 'COUPON_DISABLED'
          : 'COUPON_UPDATED',
        entityType: 'Coupon',
        entityId: updated.id,
        metadata: { code: updated.code, updatedFields: Object.keys(data) },
      });
      res.json(ok(serializeCoupon(updated)));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/admin/ops/coupons/:id', ...adminWrite, async (req, res, next) => {
    try {
      const id = String(req.params['id'] ?? '');
      const lookup = await prisma.coupon.findUnique({ where: { id }, select: { id: true, code: true } });
      if (!lookup) {
        throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
      }
      const existing = await withEntityLocks([`coupon:${lookup.code}`], async () => {
        const current = await prisma.coupon.findUnique({ where: { id } });
        if (!current) {
          throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
        }
        const redemptionCount = await prisma.couponRedemption.count({ where: { couponId: id } });
        if (current.redeemedCount > 0 || redemptionCount > 0) {
          throw new ApiError(
            409,
            'COUPON_HAS_REDEMPTIONS',
            'Cannot delete a coupon that has already been redeemed. Disable it instead.',
          );
        }
        await prisma.coupon.delete({ where: { id } });
        return current;
      });
      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'COUPON_DELETED',
        entityType: 'Coupon',
        entityId: id,
        metadata: { code: existing.code },
      });
      res.json(ok({ id, deleted: true }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/ops/coupons/:id/redemptions', ...adminRead, async (req, res, next) => {
    try {
      const id = String(req.params['id'] ?? '');
      const coupon = await prisma.coupon.findUnique({ where: { id }, select: { id: true, code: true } });
      if (!coupon) {
        throw new ApiError(404, 'NOT_FOUND', 'Coupon not found.');
      }
      const paging = parseListPage(req.query);
      const total = await prisma.couponRedemption.count({ where: { couponId: id } });
      const pagination = paging ? pageInfo(paging, total) : undefined;
      const rows = await prisma.couponRedemption.findMany({
        where: { couponId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: pagination?.pageSize ?? 50,
        skip: pagination ? (pagination.page - 1) * pagination.pageSize : 0,
        select: {
          id: true,
          studentId: true,
          purchaseId: true,
          discountPiastres: true,
          createdAt: true,
          student: { select: { displayName: true, email: true } },
        },
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          couponId: coupon.id,
          code: coupon.code,
          redemptions: rows.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            studentName: r.student?.displayName ?? '',
            studentEmail: r.student?.email ?? '',
            purchaseId: r.purchaseId,
            discountPiastres: r.discountPiastres,
            createdAt: r.createdAt.toISOString(),
          })),
          ...(pagination ? { pagination } : {}),
        }),
      );
    } catch (err) {
      next(err);
    }
  });
}
