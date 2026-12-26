import type { PrismaClient } from '@prisma/client';
import { getLogger } from '../../logger.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { auditBestEffort } from '../catalog/audit.js';
import { recordSessionAnomalyDetected } from '../notifications/producers.js';
import {
  ANOMALY_HIGH_THRESHOLD,
  scoreStudentSessions,
} from './session-anomaly-scoring.js';

const ALERT_COOLDOWN_MS = 24 * 3_600_000;
const LOOKBACK_DAYS = 7;

/**
 * Best-effort evaluation invoked after a STUDENT login revokes at least one
 * active prior session. Serialized with `anomaly-review:<studentId>` so
 * concurrent logins and admin dismissals cannot race. Writes `lastAlertedAt`
 * only AFTER `recordSessionAnomalyDetected` succeeds so transient failures
 * never burn the 24h cooldown.
 */
export async function evaluateAndAlertSessionAnomaly(
  prisma: PrismaClient,
  studentId: string,
  studentName: string,
  now: Date = new Date(),
): Promise<{ alerted: boolean; score: number }> {
  try {
    return await withEntityLocks([`anomaly-review:${studentId}`], async () => {
      const existingReview = await prisma.sessionAnomalyReview.findUnique({
        where: { studentId },
        select: { dismissedUntil: true, lastAlertedAt: true },
      });
      if (existingReview?.dismissedUntil && existingReview.dismissedUntil.getTime() > now.getTime()) {
        return { alerted: false, score: 0 };
      }
      if (
        existingReview?.lastAlertedAt &&
        now.getTime() - existingReview.lastAlertedAt.getTime() < ALERT_COOLDOWN_MS
      ) {
        return { alerted: false, score: 0 };
      }

      const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
      const [sessions, playbacks] = await Promise.all([
        prisma.authSession.findMany({
          where: {
            userId: studentId,
            OR: [{ createdAt: { gte: since } }, { revokedAt: { gte: since } }],
          },
          select: {
            id: true,
            createdAt: true,
            revokedAt: true,
            revokeReason: true,
            deviceClass: true,
            deviceSignature: true,
            cfAsn: true,
            cfCountry: true,
            cfCity: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 250,
        }),
        prisma.m10VideoViewSession.findMany({
          where: { studentId, startedAt: { gte: since } },
          select: { startedAt: true },
          orderBy: { startedAt: 'desc' },
          take: 250,
        }),
      ]);

      const ascSessions = [...sessions].reverse();
      const result = scoreStudentSessions({
        sessions: ascSessions,
        playbacks,
        now,
        windowDays: LOOKBACK_DAYS,
      });

      if (result.score < ANOMALY_HIGH_THRESHOLD) {
        return { alerted: false, score: result.score };
      }

      // Send notification FIRST so a transient failure never burns the 24h cooldown.
      await recordSessionAnomalyDetected(prisma, {
        studentId,
        studentName,
        score: result.score,
        distinctDevices: result.metrics.distinctDevices,
        forcedKicks24h: result.metrics.forcedKicks24h,
        now,
      });

      await prisma.sessionAnomalyReview.upsert({
        where: { studentId },
        create: {
          studentId,
          lastAlertedAt: now,
          updatedById: 'system',
        },
        update: {
          lastAlertedAt: now,
        },
      });

      await auditBestEffort(prisma, {
        actorUserId: 'system',
        action: 'SESSION_ANOMALY_ALERTED',
        entityType: 'User',
        entityId: studentId,
        metadata: {
          score: result.score,
          band: result.band,
          reasons: result.reasons,
          forcedKicks24h: result.metrics.forcedKicks24h,
          distinctDevices: result.metrics.distinctDevices,
          distinctAsns: result.metrics.distinctAsns,
          playbackPingPongs: result.metrics.playbackPingPongs,
        },
      });

      return { alerted: true, score: result.score };
    });
  } catch (err) {
    getLogger().warn({ err, studentId }, 'session anomaly alert evaluation failed');
    return { alerted: false, score: 0 };
  }
}
