import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { getLogger, serializeSafeError, serializeSafeRequest } from './logger.js';
import type { ServerConfig } from './config.js';
import { checkPostgres, type DbHealthTarget } from './infra/postgres.js';
import { checkRedis, type PlatformCache } from './infra/redis.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createHealthRouter } from './routes/health.js';
import { createIdentityModule } from './modules/identity/index.js';
import { createCatalogModule } from './modules/catalog/index.js';
import { createWalletModule } from './modules/wallet/index.js';
import { createLearningModule } from './modules/learning/index.js';
import type { DrmClient } from './modules/catalog/drmClient.js';
import { createDrmClient } from './modules/catalog/drmClient.js';
import type { Clock } from './modules/identity/tokens.js';
import { createNotificationRouter } from './modules/notifications/index.js';
import { createStorageClient } from './infra/storage.js';
import { assessmentRouters } from './modules/assessments/routes.js';
import { codingIdeEnabled, setCodingIdeEnv } from './modules/assessments/availability.js';
import { createSeoRouter } from './modules/seo/router.js';
import { readSeoSettings } from './modules/seo/config.js';
import { createSupportRouter } from './modules/support/routes.js';
import { createParentReportsRouter } from './modules/parent-reports/index.js';
import { createPublicParentReportRouter } from './modules/parent-reports/share.js';
import { createPlatformOpsRouter } from './modules/platform-ops/routes.js';
import { createPaymentsAdminRouter, createPaymentsRouter } from './modules/payments/routes.js';
import { isPaymobEnabled } from './modules/payments/config.js';
import { isManualRechargeEnabled } from './modules/wallet/routes/student.js';

export interface AppDependencies {
  config: ServerConfig;
  postgresPool?: DbHealthTarget | null;
  redisClient: PlatformCache;
  prisma: PrismaClient;
  /** Optional explicit runtime environment (falls back to process.env when omitted). */
  env?: NodeJS.ProcessEnv;
}

export interface AppTunables {
  /** Override dependency checks (used by unit tests to avoid real I/O). */
  checkPostgresFn?: () => ReturnType<typeof checkPostgres>;
  checkRedisFn?: () => ReturnType<typeof checkRedis>;
  /** Override the request logger (used by unit tests to capture log output). */
  logger?: Logger;
  /** Override the clock (used by tests to simulate token/session expiry). */
  clock?: Clock;
  /** Override the DRM client factory (contract tests inject a fixture). */
  drmFactory?: (cfg: ServerConfig) => DrmClient | null;
}

/**
 * Application factory (no listening sockets here; see index.ts).
 * Identity (M2), catalog/administration (M3), wallet/purchases (M4) and
 * protected learning/playback (M5) are internal modules of this single Express
 * application — never separate services.
 */
export function createApp(deps: AppDependencies, tunables: AppTunables = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger: tunables.logger ?? getLogger(),
      serializers: { req: serializeSafeRequest, err: serializeSafeError },
      genReqId: (req) => (req as unknown as { requestId?: string }).requestId ?? 'unknown',
      customLogLevel: (_req, res, err) => {
        if (err !== undefined || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'media-src': ["'self'", 'blob:', 'https://*.r2.cloudflarestorage.com'],
          'connect-src': ["'self'", 'ws:', 'wss:', 'https://*.r2.cloudflarestorage.com'],
          'img-src': ["'self'", 'data:', 'blob:', 'https://*.r2.cloudflarestorage.com'],
        },
      },
    }),
  );
  // Cookie-authenticated and credential-bearing API responses must not persist
  // in browser/shared caches. Public-only discovery can explicitly override.
  app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use((_req, res, next) => { res.set('X-Robots-Tag', 'noindex'); next(); });
  const env = deps.env ?? process.env;
  setCodingIdeEnv(deps.env);
  app.use('/seo', createSeoRouter(deps.prisma, readSeoSettings(env)));
  app.use(cors({ origin: false }));
  app.get('/features', (_req, res) => { res.json({ data: { codingIdeEnabled: codingIdeEnabled(env), paymobEnabled: isPaymobEnabled(env) } }); });
  // Proof submission is the only JSON route allowed above the global 256 KiB
  // ceiling. Select the parser before any body has been consumed; mounting a
  // second parser inside the wallet router would be too late.
  const standardJson = express.json({ limit: '256kb' });
  const proofJson = express.json({ limit: '8mb' });
  const essayImagePath = /^\/assessments\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/essay-image$/i;
  const manualRechargeEnabled = isManualRechargeEnabled(env);
  app.use((req, res, next) => {
    const parser =
      req.method === 'POST' &&
      ((manualRechargeEnabled && req.path === '/wallet/recharge-requests') || essayImagePath.test(req.path))
        ? proofJson
        : standardJson;
    parser(req, res, next);
  });

  const startedAt = Date.now();

  // Identity guards read shared context (prisma/redis/auth) from app settings.
  const identity = createIdentityModule({
    prisma: deps.prisma,
    redis: deps.redisClient,
    storage: createStorageClient(deps.config),
    auth: {
      secret: deps.config.jwtSecret,
      ...(deps.config.jwtSecretPrevious ? { previousSecret: deps.config.jwtSecretPrevious } : {}),
      issuer: deps.config.authIssuer,
      audience: deps.config.authAudience,
      allowedOrigins: deps.config.allowedOrigins,
      cookieSecure: deps.config.cookieSecure,
      argon2: deps.config.argon2,
      studentDataKeys: deps.config.studentDataKeys,
      ...(deps.config.googleOAuth ? { googleOAuth: deps.config.googleOAuth } : {}),
      ...(deps.config.email ? { email: deps.config.email } : {}),
    },
    ...(tunables.clock ? { clock: tunables.clock } : {}),
  });
  app.set('identity', {
    prisma: deps.prisma,
    redis: deps.redisClient,
    auth: {
      secret: deps.config.jwtSecret,
      ...(deps.config.jwtSecretPrevious ? { previousSecret: deps.config.jwtSecretPrevious } : {}),
      issuer: deps.config.authIssuer,
      audience: deps.config.authAudience,
      allowedOrigins: deps.config.allowedOrigins,
    },
    ...(tunables.clock ? { clock: tunables.clock } : {}),
  });
  app.use('/auth', identity.authRouter);
  app.use('/admin', identity.adminRouter);
  app.use('/support', createSupportRouter(deps.prisma));
  app.use('/public', createPublicParentReportRouter(deps.prisma));

  // Catalog/administration (M3) is an internal module of the same app.
  const catalog = createCatalogModule({
    prisma: deps.prisma,
    redis: deps.redisClient,
    config: deps.config,
    ...(tunables.clock ? { clock: tunables.clock } : {}),
    ...(tunables.drmFactory
      ? { drmFactory: tunables.drmFactory }
      : { drmFactory: createDrmClient }),
  });
  app.set('catalog', {
    prisma: deps.prisma,
    redis: deps.redisClient,
    config: deps.config,
    drmFactory: tunables.drmFactory ?? createDrmClient,
  });
  // Public discovery (no auth) — only published offers.
  app.use('/catalog', catalog.publicRouter);
  // Admin hierarchy mounts under /admin (guards inside the router).
  app.use('/admin', catalog.adminRouter);

  // Wallet, manual recharge, and purchase (M4) — same app, own module.
  const wallet = createWalletModule({ prisma: deps.prisma, config: deps.config, env });
  app.set('wallet', { prisma: deps.prisma, config: deps.config });
  // Authenticated student endpoints (guards inside the router).
  app.use('/wallet', wallet.studentRouter);
  // Admin review endpoints (guards inside the router).
  app.use('/admin', wallet.adminRouter);

  // Paymob Unified Checkout (hosted redirect) & HMAC-SHA512 webhook (ADR-0002 / D-015 / D-021).
  app.use('/payments', createPaymentsRouter({ prisma: deps.prisma, env }));
  app.use(
    '/admin',
    createPaymentsAdminRouter({
      prisma: deps.prisma,
      env,
      ...(deps.config.argon2.pepper ? { passwordPepper: deps.config.argon2.pepper } : {}),
    }),
  );

  // Protected learning, playback, progress and expiry (M5) — same app.
  const learningDeps = {
    prisma: deps.prisma,
    redis: deps.redisClient,
    config: deps.config,
    drmFactory: tunables.drmFactory ?? createDrmClient,
    ...(tunables.clock ? { clock: tunables.clock } : {}),
  };
  const learning = createLearningModule(learningDeps);
  app.set('learning', learning.context);
  app.use('/learning', learning.router);
  app.use('/admin', learning.adminRouter);

  const assessments = assessmentRouters(deps.prisma, tunables.clock ?? Date.now, createStorageClient(deps.config));
  app.use('/assessments', assessments.studentRouter);
  app.use('/admin/assessments', assessments.adminRouter);

  // M6 recipient-only inbox APIs, inside the same modular backend.
  app.use(
    '/notifications',
    createNotificationRouter({
      prisma: deps.prisma,
      ...(tunables.clock ? { clock: tunables.clock } : {}),
    }),
  );

  // M10 ADMIN course rosters, per-student views and transient parent reports.
  // No persistence of generated reports; guards mirror the other admin modules.
  app.use(
    '/admin',
    createParentReportsRouter({
      prisma: deps.prisma,
      config: deps.config,
      ...(tunables.clock ? { clock: tunables.clock } : {}),
    }),
  );

  app.use(
    createPlatformOpsRouter({
      prisma: deps.prisma,
      storage: createStorageClient(deps.config),
    }),
  );

  app.use(
    '/health',
    createHealthRouter({
      serviceName: deps.config.serviceName,
      serviceVersion: deps.config.serviceVersion,
      readyTimeoutMs: deps.config.readyTimeoutMs,
      checkPostgres: tunables.checkPostgresFn ?? (() => checkPostgres(deps.postgresPool ?? deps.prisma)),
      checkRedis: tunables.checkRedisFn ?? (() => checkRedis(deps.redisClient)),
      startedAt,
      env,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
