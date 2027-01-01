import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ok, ApiError } from '../../identity/errors.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { lockWallet, postEntry } from '../ledger.js';
import {
  rateLimit,
  requireAdminPermission,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireSuperAdmin,
} from '../../identity/middleware.js';
import { cleanupExpiredProofs } from '../cleanup/service.js';
import { getProofBytes, getRequestForReview, listRequestsForReview, reviewRequestPage } from '../recharge/queries.js';
import { parseListPage } from '../../../list-pagination.js';
import { reviewRecharge } from '../recharge/service.js';
import type { RechargeReviewInput } from '../types.js';
import { authOf } from './auth.js';
import type { ServerConfig } from '../../../config.js';
import { auditBestEffort } from '../../catalog/audit.js';
import { getInstaPay, saveInstaPay, getVodafoneCash, saveVodafoneCash } from '../payment-settings.js';
import { readQr, saveQr, removeQr } from '../payment-qr.js';
import { createStorageClient } from '../../../infra/storage.js';

export interface WalletAdminDeps {
  prisma: PrismaClient;
  config: ServerConfig;
}

const superReadGuard = [requireAuth, requireSuperAdmin];
const superWriteGuard = [requireOrigin, requireAuth, requireSuperAdmin, requireSessionCsrf];
const rechargeReadGuard = [requireAuth, requireAdminPermission('recharge.review')];
const rechargeWriteGuard = [requireOrigin, requireAuth, requireAdminPermission('recharge.review'), requireSessionCsrf];
const walletAdjustWriteGuard = [requireOrigin, requireAuth, requireAdminPermission('wallet.adjust'), requireSessionCsrf];

/** Admin recharge-review router. Proof bytes never leave this router except to an authorized admin. */
export function createWalletAdminRouter(deps: WalletAdminDeps) {
  const router = Router();
  router.get('/payment-settings/instapay/qr', ...superReadGuard, async (_req, res, next) => {
    try { const image = await readQr(deps.prisma, true, createStorageClient(deps.config)); res.set({ 'Content-Type': image.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(image.bytes); } catch (error) { next(error); }
  });
  for (const method of ['post', 'delete'] as const) router[method]('/payment-settings/instapay/qr', ...superWriteGuard, rateLimit('payment-qr-write', { windowSec: 60, max: 20 }), async (req, res, next) => {
    try {
      if (method === 'post') await saveQr(deps.prisma, req.body); else await removeQr(deps.prisma, req.body);
      await auditBestEffort(deps.prisma, {
        actorUserId: authOf(req).userId,
        action: method === 'post' ? 'PAYMENT_QR_UPDATED' : 'PAYMENT_QR_REMOVED',
        entityType: 'PaymentSetting',
        entityId: 'INSTAPAY_QR',
        metadata: {},
      });
      res.set('Cache-Control', 'no-store').json(ok(await getInstaPay(deps.prisma, deps.config.paymentChannels)));
    } catch (error) { next(error); }
  });
  router.get('/payment-settings/instapay', ...superReadGuard, async (_req, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(ok(await getInstaPay(deps.prisma, deps.config.paymentChannels))); } catch (error) { next(error); }
  });
  router.put('/payment-settings/instapay', ...superWriteGuard, rateLimit('admin-payment-settings', { windowSec: 60, max: 30 }), async (req, res, next) => {
    try {
      await saveInstaPay(deps.prisma, req.body);
      await auditBestEffort(deps.prisma, {
        actorUserId: authOf(req).userId,
        action: 'PAYMENT_SETTINGS_UPDATED',
        entityType: 'PaymentSetting',
        entityId: 'INSTAPAY',
        metadata: {},
      });
      res.set('Cache-Control', 'no-store').json(ok(await getInstaPay(deps.prisma, deps.config.paymentChannels)));
    } catch (error) { next(error); }
  });

  router.get('/payment-settings/vodafone-cash', ...superReadGuard, async (_req, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(ok(await getVodafoneCash(deps.prisma, deps.config.paymentChannels))); } catch (error) { next(error); }
  });
  router.put('/payment-settings/vodafone-cash', ...superWriteGuard, rateLimit('admin-payment-settings', { windowSec: 60, max: 30 }), async (req, res, next) => {
    try {
      const saved = await saveVodafoneCash(deps.prisma, req.body);
      await auditBestEffort(deps.prisma, {
        actorUserId: authOf(req).userId,
        action: 'PAYMENT_SETTINGS_UPDATED',
        entityType: 'PaymentSetting',
        entityId: 'VODAFONE_CASH',
        metadata: { enabled: saved.enabled },
      });
      res.set('Cache-Control', 'no-store').json(ok({ enabled: saved.enabled, accountLabel: saved.accountLabel, instructionsAr: saved.instructionsAr, instructionsEn: saved.instructionsEn, version: saved.version }));
    } catch (error) { next(error); }
  });

  router.get('/recharge-requests', ...rechargeReadGuard, async (req, res, next) => {
    try {
      const status = req.query['status'];
      const channel = req.query['channel'];
      const paging = parseListPage(req.query);
      if (paging) {
        res.set('Cache-Control', 'no-store').json(ok(await reviewRequestPage(deps.prisma, {
          ...(status === 'PENDING' || status === 'APPROVED' || status === 'REJECTED' ? { status } : {}),
          ...(typeof channel === 'string' ? { channel } : {}),
        }, paging))); return;
      }
      res.json(
        ok({
          requests: await listRequestsForReview(deps.prisma, {
            ...(status === 'PENDING' || status === 'APPROVED' || status === 'REJECTED'
              ? { status }
              : {}),
            ...(typeof channel === 'string' ? { channel } : {}),
          }),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/recharge-requests/:id', ...rechargeReadGuard, async (req, res, next) => {
    try {
      const request = await getRequestForReview(deps.prisma, req.params['id'] as string);
      res.set('Cache-Control', 'no-store').json(ok({ request }));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/recharge-requests/:id/review',
    ...rechargeWriteGuard,
    rateLimit('wallet-recharge-review', { windowSec: 60, max: 30 }),
    async (req, res, next) => {
      try {
        const { userId: reviewerId } = authOf(req);
        const view = await reviewRecharge(
          deps.prisma,
          reviewerId,
          req.params['id'] as string,
          req.body as RechargeReviewInput,
        );
        res.json(ok(view));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/recharge-requests/:id/proof', ...rechargeReadGuard, async (req, res, next) => {
    try {
      const proof = await getProofBytes(
        deps.prisma,
        req.params['id'] as string,
        createStorageClient(deps.config),
      );
      const safe = (req.params['id'] as string).replace(/[^a-zA-Z0-9-]/g, '');
      res.setHeader('Content-Type', proof.mime);
      res.setHeader('Content-Length', String(proof.size));
      res.setHeader('Content-Disposition', `inline; filename="proof-${safe}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(proof.bytes);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/maintenance/proof-cleanup',
    ...superWriteGuard,
    rateLimit('wallet-proof-cleanup', { windowSec: 300, max: 5 }),
    async (req, res, next) => {
      try {
        const { userId: reviewerId } = authOf(req);
        res.json(
          ok(
            await cleanupExpiredProofs(
              deps.prisma,
              100,
              reviewerId,
              createStorageClient(deps.config),
            ),
          ),
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/wallets/:studentId/adjust',
    ...walletAdjustWriteGuard,
    rateLimit('admin-wallet-adjust', { windowSec: 60, max: 30 }),
    async (req, res, next) => {
      try {
        const studentId = String(req.params['studentId'] ?? '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studentId)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'studentId is invalid.');
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const direction = body['direction'];
        if (direction !== 'CREDIT' && direction !== 'DEBIT') {
          throw new ApiError(400, 'VALIDATION_ERROR', 'direction must be CREDIT or DEBIT.');
        }
        const amountPiastres = body['amountPiastres'];
        if (
          typeof amountPiastres !== 'number' ||
          !Number.isSafeInteger(amountPiastres) ||
          amountPiastres < 1 ||
          amountPiastres > 10_000_000
        ) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'amountPiastres must be a positive integer.');
        }
        const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
        if (reason.length < 5 || reason.length > 500) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'reason must be between 5 and 500 characters.');
        }
        const idempotencyKey =
          typeof body['idempotencyKey'] === 'string' ? body['idempotencyKey'].trim() : '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'idempotencyKey must be between 8 and 128 characters.');
        }

        const actorUserId = authOf(req).userId;
        const entryType = direction === 'CREDIT' ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT';
        const signedAmount = direction === 'CREDIT' ? amountPiastres : -amountPiastres;

        const outcome = await withEntityLocks([`wallet:${studentId}`], () =>
          deps.prisma.$transaction(async (tx) => {
            const student = await tx.user.findUnique({
              where: { id: studentId },
              select: { id: true, role: true },
            });
            if (!student || student.role !== 'STUDENT') {
              throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
            }
            const wallet = await lockWallet(tx, studentId);
            const existing = await tx.walletLedgerEntry.findUnique({
              where: { refType_refId: { refType: 'ADMIN_ADJUSTMENT', refId: idempotencyKey } },
              select: { id: true, walletId: true, entryType: true, amountPiastres: true },
            });
            if (existing) {
              if (existing.walletId !== wallet.id || existing.amountPiastres !== signedAmount) {
                throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another adjustment.');
              }
              return {
                walletId: wallet.id,
                balancePiastres: wallet.balancePiastres,
                entryType: existing.entryType,
                amountPiastres: existing.amountPiastres,
                replayed: true,
              };
            }
            await postEntry(tx, wallet.id, signedAmount, entryType, 'ADMIN_ADJUSTMENT', idempotencyKey);
            const freshWallet = await tx.wallet.findUnique({
              where: { id: wallet.id },
              select: { balancePiastres: true },
            });
            await auditBestEffort(tx, {
              actorUserId,
              action: 'ADMIN_WALLET_ADJUSTED',
              entityType: 'Wallet',
              entityId: wallet.id,
              metadata: {
                studentId,
                direction,
                entryType,
                amountPiastres,
                reason,
                idempotencyKey,
              },
            });
            return {
              walletId: wallet.id,
              balancePiastres: freshWallet?.balancePiastres ?? wallet.balancePiastres + signedAmount,
              entryType,
              amountPiastres: signedAmount,
              replayed: false,
            };
          }),
        );

        res.set('Cache-Control', 'no-store').status(outcome.replayed ? 200 : 201).json(ok(outcome));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
