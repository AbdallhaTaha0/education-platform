import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ok } from '../identity/errors.js';
import {
  rateLimit,
  requireAdmin,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireStudent,
} from '../identity/middleware.js';
import { authOf } from '../wallet/routes/auth.js';
import { readPaymobConfig, type PaymobConfig } from './config.js';
import type { PaymobFetch } from './client.js';
import {
  adminRefundPaymobPayment,
  getPaymobPaymentStatus,
  handlePaymobWebhook,
  listAdminPaymobPayments,
  listStudentPaymobPayments,
  startPaymobCheckout,
} from './service.js';

export interface PaymentsRouterDeps {
  prisma: PrismaClient;
  env?: NodeJS.ProcessEnv;
  paymobConfig?: PaymobConfig;
  fetchFn?: PaymobFetch;
}

const authed = [requireAuth, requireStudent];
const authedWrite = [requireOrigin, requireAuth, requireStudent, requireSessionCsrf];

export function createPaymentsRouter(deps: PaymentsRouterDeps): Router {
  const router = Router();
  const getCfg = () => deps.paymobConfig ?? readPaymobConfig(deps.env ?? process.env);

  // Public capability probe (never leaks keys or integration IDs).
  router.get('/paymob/config', (_req, res) => {
    const cfg = getCfg();
    res.set('Cache-Control', 'no-store').json(
      ok({
        enabled: cfg.enabled,
        methods: ['CARD', 'WALLET'],
      }),
    );
  });

  // Authenticated student creates a Paymob Unified Checkout intention.
  router.post(
    '/paymob/intention',
    ...authedWrite,
    rateLimit('paymob-intention', { windowSec: 60, max: 15 }),
    async (req, res, next) => {
      try {
        const { userId } = authOf(req);
        const result = await startPaymobCheckout(
          deps.prisma,
          getCfg(),
          userId,
          req.body ?? {},
          deps.fetchFn,
        );
        res.set('Cache-Control', 'no-store').status(201).json(ok(result));
      } catch (err) {
        next(err);
      }
    },
  );

  // Owner-scoped list of the authenticated student's Paymob orders for #/purchases.
  router.get('/paymob/mine', ...authed, async (req, res, next) => {
    try {
      const { userId } = authOf(req);
      const payments = await listStudentPaymobPayments(deps.prisma, userId, 20);
      res.set('Cache-Control', 'no-store').json(ok({ payments }));
    } catch (err) {
      next(err);
    }
  });

  // Owner-scoped order status lookup for #/checkout/result.
  router.get('/paymob/status/:merchantOrderId', ...authed, async (req, res, next) => {
    try {
      const { userId } = authOf(req);
      const status = await getPaymobPaymentStatus(
        deps.prisma,
        userId,
        String(req.params.merchantOrderId ?? ''),
      );
      res.set('Cache-Control', 'no-store').json(ok(status));
    } catch (err) {
      next(err);
    }
  });

  // Server-to-server Paymob webhook: no cookie/CSRF; strictly authenticated by HMAC-SHA512.
  router.post(
    '/paymob/webhook',
    rateLimit('paymob-webhook', { windowSec: 60, max: 120 }),
    async (req, res, next) => {
      try {
        const result = await handlePaymobWebhook(
          deps.prisma,
          getCfg(),
          req.query['hmac'],
          req.body,
        );
        res.set('Cache-Control', 'no-store').json(ok(result));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export interface PaymentsAdminRouterDeps {
  prisma: PrismaClient;
  env?: NodeJS.ProcessEnv;
  paymobConfig?: PaymobConfig;
  passwordPepper?: string;
  fetchFn?: PaymobFetch;
}

const adminRead = [requireAuth, requireAdmin];
const adminWrite = [requireOrigin, requireAuth, requireAdmin, requireSessionCsrf];

export function createPaymentsAdminRouter(deps: PaymentsAdminRouterDeps): Router {
  const router = Router();
  const getCfg = () => deps.paymobConfig ?? readPaymobConfig(deps.env ?? process.env);

  router.get(
    '/payments/paymob',
    ...adminRead,
    rateLimit('admin-paymob-read', { windowSec: 60, max: 60 }),
    async (req, res, next) => {
      try {
        const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
        const search = typeof req.query['search'] === 'string' ? req.query['search'] : undefined;
        const page = Number(req.query['page'] ?? 1);
        const pageSize = Number(req.query['pageSize'] ?? 20);
        const result = await listAdminPaymobPayments(deps.prisma, {
          ...(status ? { status } : {}),
          ...(search ? { search } : {}),
          page: Number.isFinite(page) ? page : 1,
          pageSize: Number.isFinite(pageSize) ? pageSize : 20,
        });
        res.set('Cache-Control', 'no-store').json(ok(result));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/payments/paymob/:paymentId/refund',
    ...adminWrite,
    rateLimit('admin-paymob-refund', { windowSec: 60, max: 10 }),
    async (req, res, next) => {
      try {
        const { userId } = authOf(req);
        const result = await adminRefundPaymobPayment(
          deps.prisma,
          getCfg(),
          {
            paymentId: String(req.params.paymentId ?? ''),
            adminUserId: userId,
            body: req.body ?? {},
            ...(deps.passwordPepper ? { passwordPepper: deps.passwordPepper } : {}),
          },
          deps.fetchFn,
        );
        res.set('Cache-Control', 'no-store').json(ok(result));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
