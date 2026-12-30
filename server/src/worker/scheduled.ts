import { Prisma } from '@prisma/client';
import { getLogger } from '../logger.js';
import { withEntityLocks } from '../infra/locks-do.js';
import { createStorageClient } from '../infra/storage.js';
import { createDrmClient } from '../modules/catalog/drmClient.js';
import { reconcilePendingOperations } from '../modules/catalog/deletion/reconciler.js';
import { reconcileRetiredMedia } from '../modules/catalog/media/retirement.js';
import { packageReconcileProbeSql, reconcilePackages } from '../modules/catalog/packages-hooks.js';
import { reconcileExpiredSessions } from '../modules/learning/expiry/reconciler.js';
import { reconcileMaterialObjects } from '../modules/learning/materials/service.js';
import { cleanupNotifications, runNotificationDeliveryPass } from '../modules/notifications/delivery.js';
import { createDurableObjectPublisher } from '../modules/notifications/realtime-do.js';
import { cleanupExpiredProofs, reconcileOrphanWalletEntries } from '../modules/wallet/cleanup/service.js';
import { cleanupExpiredPasswordResetTokens } from '../modules/identity/password-recovery.js';
import { cleanupExpiredAuthSessions } from '../modules/identity/store.js';
import { cleanupOperationalRetention } from '../modules/platform-ops/retention.js';
import { finalizeExpiredExamAttempts } from '../modules/exams/service.js';
import {
  getIsolateRuntime,
  requestStorage,
  type ExecutionContextLike,
  type ScheduledControllerLike,
  type WorkerEnv,
} from './runtime.js';

export async function handleWorkerScheduled(
  controller: ScheduledControllerLike,
  env: WorkerEnv,
  ctx: ExecutionContextLike,
): Promise<void> {
  return requestStorage.run({ env, ctx }, async () => {
    const { config, cache, prisma } = getIsolateRuntime(env);
    const storage = createStorageClient(config);
    const publisher = createDurableObjectPublisher(env.USER_REALTIME_DO);

    const run = async () => {
      if (controller.cron === '0 2 * * *') {
        const logger = getLogger();
        const runDailyJob = async (job: string, fn: () => Promise<unknown>): Promise<void> => {
          try {
            await fn();
          } catch (err) {
            const raw = err instanceof Error ? err.message : String(err);
            const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const summary = lines.length > 1 ? (lines[lines.length - 1] ?? raw) : raw;
            const errMessage = summary.slice(0, 300);
            logger.error({ job, errMessage }, 'daily cron job failed');
          }
        };
        await withEntityLocks(['cron:daily-cleanup'], async (signal) => {
          await runDailyJob('cleanupExpiredProofs', () =>
            cleanupExpiredProofs(prisma, 100, 'system', storage),
          );
          if (signal.aborted) return;
          await runDailyJob('reconcileOrphanWalletEntries', () =>
            reconcileOrphanWalletEntries(prisma),
          );
          if (signal.aborted) return;
          await runDailyJob('cleanupNotifications', () =>
            cleanupNotifications(prisma),
          );
          if (signal.aborted) return;
          await runDailyJob('cleanupExpiredPasswordResetTokens', () =>
            cleanupExpiredPasswordResetTokens(prisma),
          );
          if (signal.aborted) return;
          await runDailyJob('cleanupExpiredAuthSessions', () =>
            cleanupExpiredAuthSessions(prisma),
          );
          if (signal.aborted) return;
          await runDailyJob('cleanupOperationalRetention', () =>
            cleanupOperationalRetention(prisma),
          );
        });
        return;
      }

      // Cost-guard optimization: run 1 single D1 query to check whether any maintenance work exists
      // before acquiring any MutexDurableObject lock or running reconcilers (0 DO calls when idle).
      const nowDate = new Date();
      const expiringHorizon = new Date(nowDate.getTime() + 72 * 60 * 60 * 1000);
      const staleCutoff = new Date(nowDate.getTime() - 3_600_000);
      const incompletePkgCutoff = new Date(nowDate.getTime() - 15 * 60 * 1000);
      const expiredExamCutoff = new Date(nowDate.getTime() - 30_000);
      const [flags] = await prisma.$queryRaw<
        Array<{
          hasDeletion: number | bigint;
          hasRetiredMedia: number | bigint;
          hasPlayback: number | bigint;
          hasMaterial: number | bigint;
          hasEvent: number | bigint;
          hasSignal: number | bigint;
          hasExpiredSub: number | bigint;
          hasExpiringSoonSub: number | bigint;
          hasUnboundOrStalePkgSlot: number | bigint;
          hasPendingPkgFulfillment: number | bigint;
          hasIncompletePkgPurchase: number | bigint;
          hasExpiredExamAttempt: number | bigint;
        }>
      >(Prisma.sql`
        SELECT
          EXISTS(SELECT 1 FROM "CatalogDeletionOperation" WHERE "status" IN ('PENDING', 'RUNNING') LIMIT 1) AS hasDeletion,
          EXISTS(SELECT 1 FROM "MediaMapping" WHERE "retiredAt" IS NOT NULL AND ("retirementNextAttempt" IS NULL OR "retirementNextAttempt" <= ${nowDate}) LIMIT 1) AS hasRetiredMedia,
          EXISTS(SELECT 1 FROM "PlaybackReference" WHERE "status" = 'ACTIVE' LIMIT 1) AS hasPlayback,
          EXISTS(SELECT 1 FROM "MaterialObject" WHERE ("state" = 'PENDING' AND "updatedAt" <= ${staleCutoff}) OR "state" IN ('DELETE', 'DELETE_REQUIRED') LIMIT 1) AS hasMaterial,
          EXISTS(SELECT 1 FROM "NotificationEvent" WHERE "deliveryStatus" IN ('PENDING', 'PROCESSING') AND "nextAttemptAt" <= ${nowDate} LIMIT 1) AS hasEvent,
          EXISTS(SELECT 1 FROM "NotificationInboxState" WHERE "revision" > "deliveredRevision" AND "signalNextAttemptAt" <= ${nowDate} LIMIT 1) AS hasSignal,
          EXISTS(
            SELECT 1 FROM "Subscription" s
            JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT'
            LEFT JOIN "NotificationExpiryMarker" m ON m."studentId" = s."studentId" AND m."courseId" = s."courseId"
            CROSS JOIN "NotificationRollout" r
            WHERE r.id = 1 AND s."revokedAt" IS NULL AND s."startsAt" <= ${nowDate} AND s."expiresAt" IS NOT NULL AND s."expiresAt" <= ${nowDate} AND s."expiresAt" > r."installedAt"
              AND (m."recordedExpiry" IS NULL OR s."expiresAt" > m."recordedExpiry")
              AND NOT EXISTS (
                SELECT 1 FROM "Subscription" s2
                WHERE s2."studentId" = s."studentId"
                  AND s2."courseId" = s."courseId"
                  AND s2."revokedAt" IS NULL
                  AND s2."startsAt" <= ${nowDate}
                  AND (s2."expiresAt" IS NULL OR s2."expiresAt" > ${nowDate})
              )
            LIMIT 1
          ) AS hasExpiredSub,
          EXISTS(
            SELECT 1 FROM "Subscription" s
            JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT' AND u."disabledAt" IS NULL
            WHERE s."revokedAt" IS NULL AND s."startsAt" <= ${nowDate} AND s."expiresAt" IS NOT NULL
              AND s."expiresAt" > ${nowDate} AND s."expiresAt" <= ${expiringHorizon}
            LIMIT 1
          ) AS hasExpiringSoonSub,
          ${packageReconcileProbeSql(nowDate, incompletePkgCutoff)},
          EXISTS(SELECT 1 FROM "ComprehensiveExamAttempt" WHERE "state" = 'IN_PROGRESS' AND "effectiveDeadlineAt" <= ${expiredExamCutoff} LIMIT 1) AS hasExpiredExamAttempt
      `);

      const runIntervalJob = async (name: string, fn: () => Promise<void>): Promise<void> => {
        try {
          await fn();
        } catch (err) {
          console.error(
            JSON.stringify({
              level: 'error',
              msg: 'interval_cron_job_failed',
              job: name,
              err: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      };

      if (Number(flags?.hasDeletion ?? 0) > 0) {
        await runIntervalJob('deletion', async () => {
          await withEntityLocks(['cron:deletion'], async () => {
            await reconcilePendingOperations(prisma, config, createDrmClient, cache);
          });
        });
      }

      if (storage && Number(flags?.hasRetiredMedia ?? 0) > 0) {
        await runIntervalJob('retired-media', async () => {
          await withEntityLocks(['cron:retired-media'], async () => {
            await reconcileRetiredMedia(prisma, storage, cache, nowDate);
          });
        });
      }

      const hasPlayback = Number(flags?.hasPlayback ?? 0) > 0;
      const hasMaterial = Boolean(storage) && Number(flags?.hasMaterial ?? 0) > 0;
      if (hasPlayback || hasMaterial) {
        await runIntervalJob('learning-expiry', async () => {
          await withEntityLocks(['cron:learning-expiry'], async (signal) => {
            if (hasPlayback) {
              await reconcileExpiredSessions(prisma, cache, createDrmClient(config), Date.now());
            }
            if (hasMaterial && storage && !signal.aborted) {
              await reconcileMaterialObjects({ prisma, storage, now: Date.now });
            }
          });
        });
      }

      const hasEvent = Number(flags?.hasEvent ?? 0) > 0;
      const hasSignal = Number(flags?.hasSignal ?? 0) > 0;
      const hasExpiredSub = Number(flags?.hasExpiredSub ?? 0) > 0;
      const hasExpiringSoonSub = Number(flags?.hasExpiringSoonSub ?? 0) > 0;
      if (hasEvent || hasSignal || hasExpiredSub || hasExpiringSoonSub) {
        await runIntervalJob('notifications', async () => {
          await runNotificationDeliveryPass(prisma, publisher, Date.now, {
            hasEvent,
            hasSignal,
            hasExpiredSub,
            hasExpiringSoonSub,
          });
        });
      }

      const hasPackageWork =
        Number(flags?.hasUnboundOrStalePkgSlot ?? 0) > 0 ||
        Number(flags?.hasPendingPkgFulfillment ?? 0) > 0 ||
        Number(flags?.hasIncompletePkgPurchase ?? 0) > 0;
      if (hasPackageWork) {
        await runIntervalJob('packages', async () => {
          await reconcilePackages(prisma, 20_000, nowDate);
        });
      }

      if (Number(flags?.hasExpiredExamAttempt ?? 0) > 0) {
        await runIntervalJob('exam-finalize', async () => {
          await withEntityLocks(['cron:exam-finalize'], async () => {
            await finalizeExpiredExamAttempts(prisma, Date.now(), 50);
          });
        });
      }
    };

    ctx.waitUntil(requestStorage.run({ env, ctx }, run));
  });
}
