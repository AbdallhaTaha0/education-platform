import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { auditBestEffort } from '../catalog/audit.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { recordSessionAnomalyWarning } from '../notifications/producers.js';
import { adminReadFor, adminWriteFor } from './shared.js';
import {
  ANOMALY_MEDIUM_THRESHOLD,
  NEW_LOGIN_REVOKE_REASON,
  scoreStudentSessions,
} from './session-anomaly-scoring.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_WINDOW_DAYS = new Set([1, 7, 14]);
const ALLOWED_DISMISS_DAYS = new Set([0, 7, 30, 90]);

function assertStudentId(value: unknown): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid studentId.');
  }
  return value;
}

function actorIdOf(req: unknown): string {
  return (req as { auth?: { userId?: string } }).auth?.userId ?? 'unknown';
}

export function createSessionAnomalyRouter(prisma: PrismaClient): Router {
  const router = Router();
  const adminRead = adminReadFor('security.manage');
  const adminWrite = adminWriteFor('security.manage');

  /**
   * Read-only Admin Security Radar surfacing students with high sequential
   * account-sharing risk scores derived from privacy-safe AuthSession metadata.
   */
  router.get('/admin/ops/session-anomalies', ...adminRead, async (req, res, next) => {
    try {
      const rawWindow = req.query['windowDays'];
      const parsedWindow = typeof rawWindow === 'string' && /^\d+$/.test(rawWindow) ? Number(rawWindow) : 7;
      const windowDays = ALLOWED_WINDOW_DAYS.has(parsedWindow) ? parsedWindow : 7;

      const rawMinScore = req.query['minScore'];
      const minScore =
        typeof rawMinScore === 'string' && /^\d+$/.test(rawMinScore)
          ? Math.max(0, Math.min(100, Number(rawMinScore)))
          : ANOMALY_MEDIUM_THRESHOLD;

      const includeDismissed = req.query['includeDismissed'] === 'true';

      const rawLimit = req.query['limit'];
      const limit =
        typeof rawLimit === 'string' && /^\d+$/.test(rawLimit)
          ? Math.max(1, Math.min(100, Number(rawLimit)))
          : 50;

      const now = new Date();
      const since = new Date(now.getTime() - windowDays * 86_400_000);

      const sessions = await prisma.authSession.findMany({
        where: {
          OR: [{ createdAt: { gte: since } }, { revokedAt: { gte: since } }],
          user: { role: 'STUDENT', disabledAt: null },
        },
        select: {
          id: true,
          userId: true,
          createdAt: true,
          revokedAt: true,
          revokeReason: true,
          deviceClass: true,
          deviceSignature: true,
          cfAsn: true,
          cfCountry: true,
          cfCity: true,
          user: {
            select: {
              id: true,
              displayName: true,
              email: true,
              phone: true,
              studentProfile: { select: { schoolYear: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 2500,
      });

      const byStudent = new Map<
        string,
        {
          user: (typeof sessions)[number]['user'];
          sessions: typeof sessions;
        }
      >();
      for (const s of sessions) {
        const entry = byStudent.get(s.userId);
        if (entry) {
          entry.sessions.push(s);
        } else {
          byStudent.set(s.userId, { user: s.user, sessions: [s] });
        }
      }

      const studentIds = [...byStudent.keys()];
      if (studentIds.length === 0) {
        res.json(
          ok({
            windowDays,
            summary: { totalFlagged: 0, highCount: 0, mediumCount: 0 },
            items: [],
          }),
        );
        return;
      }

      const playbacksByStudent = new Map<string, Array<{ startedAt: Date }>>();
      const reviewsByStudent = new Map<
        string,
        {
          dismissedUntil: Date | null;
          lastWarnedAt: Date | null;
          lastAlertedAt: Date | null;
          note: string | null;
        }
      >();

      for (const idChunk of chunkForIn(studentIds, 3)) {
        const [playbacks, reviews] = await Promise.all([
          prisma.m10VideoViewSession.findMany({
            where: { studentId: { in: idChunk }, startedAt: { gte: since } },
            select: { studentId: true, startedAt: true },
            orderBy: { startedAt: 'desc' },
            take: 2500,
          }),
          prisma.sessionAnomalyReview.findMany({
            where: { studentId: { in: idChunk } },
            select: {
              studentId: true,
              dismissedUntil: true,
              lastWarnedAt: true,
              lastAlertedAt: true,
              note: true,
            },
          }),
        ]);
        for (const p of playbacks) {
          const list = playbacksByStudent.get(p.studentId);
          if (list) list.push({ startedAt: p.startedAt });
          else playbacksByStudent.set(p.studentId, [{ startedAt: p.startedAt }]);
        }
        for (const r of reviews) {
          reviewsByStudent.set(r.studentId, {
            dismissedUntil: r.dismissedUntil,
            lastWarnedAt: r.lastWarnedAt,
            lastAlertedAt: r.lastAlertedAt,
            note: r.note,
          });
        }
      }

      const scoredItems = [];
      let highCount = 0;
      let mediumCount = 0;

      for (const [studentId, entry] of byStudent) {
        const review = reviewsByStudent.get(studentId) ?? null;
        const isDismissed = Boolean(review?.dismissedUntil && review.dismissedUntil.getTime() > now.getTime());
        if (isDismissed && !includeDismissed) continue;

        const scored = scoreStudentSessions({
          sessions: entry.sessions,
          playbacks: playbacksByStudent.get(studentId) ?? [],
          now,
          windowDays,
        });
        if (scored.score < minScore) continue;

        if (!isDismissed) {
          if (scored.band === 'HIGH') highCount += 1;
          else if (scored.band === 'MEDIUM') mediumCount += 1;
        }

        const latestSession = entry.sessions[0];
        scoredItems.push({
          studentId,
          displayName: entry.user.displayName,
          email: entry.user.email,
          phone: entry.user.phone,
          schoolYear: entry.user.studentProfile?.schoolYear ?? null,
          score: scored.score,
          band: scored.band,
          reasons: scored.reasons,
          metrics: scored.metrics,
          lastSeenAt: latestSession ? latestSession.createdAt.toISOString() : null,
          dismissedUntil: review?.dismissedUntil ? review.dismissedUntil.toISOString() : null,
          lastWarnedAt: review?.lastWarnedAt ? review.lastWarnedAt.toISOString() : null,
          lastAlertedAt: review?.lastAlertedAt ? review.lastAlertedAt.toISOString() : null,
          note: review?.note ?? null,
        });
      }

      scoredItems.sort((a, b) => b.score - a.score || b.metrics.forcedKicks24h - a.metrics.forcedKicks24h);

      res.json(
        ok({
          windowDays,
          summary: {
            totalFlagged: highCount + mediumCount,
            highCount,
            mediumCount,
          },
          items: scoredItems.slice(0, limit),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /**
   * Chronological session timeline for a single student for Admin review.
   */
  router.get('/admin/ops/session-anomalies/:studentId/timeline', ...adminRead, async (req, res, next) => {
    try {
      const studentId = assertStudentId(req.params['studentId']);
      const rawWindow = req.query['windowDays'];
      const parsedWindow = typeof rawWindow === 'string' && /^\d+$/.test(rawWindow) ? Number(rawWindow) : 14;
      const windowDays = ALLOWED_WINDOW_DAYS.has(parsedWindow) ? parsedWindow : 14;

      const student = await prisma.user.findUnique({
        where: { id: studentId },
        select: {
          id: true,
          role: true,
          displayName: true,
          email: true,
          phone: true,
          disabledAt: true,
          studentProfile: { select: { schoolYear: true } },
        },
      });
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }

      const now = new Date();
      const since = new Date(now.getTime() - windowDays * 86_400_000);
      const [sessions, playbacks, review] = await Promise.all([
        prisma.authSession.findMany({
          where: {
            userId: studentId,
            OR: [{ createdAt: { gte: since } }, { revokedAt: { gte: since } }],
          },
          select: {
            id: true,
            createdAt: true,
            lastUsedAt: true,
            revokedAt: true,
            revokeReason: true,
            deviceClass: true,
            deviceSignature: true,
            cfAsn: true,
            cfCountry: true,
            cfCity: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.m10VideoViewSession.findMany({
          where: { studentId, startedAt: { gte: since } },
          select: { startedAt: true },
          orderBy: { startedAt: 'desc' },
          take: 250,
        }),
        prisma.sessionAnomalyReview.findUnique({
          where: { studentId },
          select: {
            dismissedUntil: true,
            lastWarnedAt: true,
            lastAlertedAt: true,
            note: true,
            updatedAt: true,
          },
        }),
      ]);

      const ascSessions = [...sessions].reverse();
      const scored = scoreStudentSessions({
        sessions: ascSessions,
        playbacks,
        now,
        windowDays,
      });

      const timeline = sessions.map((s, idx) => {
        const startMs = s.createdAt.getTime();
        const newerSession = idx > 0 ? sessions[idx - 1] : undefined;
        const endMs = s.revokedAt
          ? s.revokedAt.getTime()
          : newerSession
            ? newerSession.createdAt.getTime()
            : Number.POSITIVE_INFINITY;
        const hadPlayback = playbacks.some((p) => {
          const t = p.startedAt.getTime();
          return t >= startMs && t <= endMs;
        });
        return {
          id: s.id,
          createdAt: s.createdAt.toISOString(),
          lastUsedAt: s.lastUsedAt.toISOString(),
          revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
          revokeReason: s.revokeReason,
          kickedByNewLogin: s.revokeReason === NEW_LOGIN_REVOKE_REASON,
          deviceClass: s.deviceClass,
          deviceSignature: s.deviceSignature,
          cfAsn: s.cfAsn,
          cfCountry: s.cfCountry,
          cfCity: s.cfCity,
          hadPlayback,
        };
      });

      res.json(
        ok({
          student: {
            id: student.id,
            displayName: student.displayName,
            email: student.email,
            phone: student.phone,
            schoolYear: student.studentProfile?.schoolYear ?? null,
            disabledAt: student.disabledAt ? student.disabledAt.toISOString() : null,
          },
          windowDays,
          score: scored.score,
          band: scored.band,
          reasons: scored.reasons,
          metrics: scored.metrics,
          review: review
            ? {
                dismissedUntil: review.dismissedUntil ? review.dismissedUntil.toISOString() : null,
                lastWarnedAt: review.lastWarnedAt ? review.lastWarnedAt.toISOString() : null,
                lastAlertedAt: review.lastAlertedAt ? review.lastAlertedAt.toISOString() : null,
                note: review.note,
                updatedAt: review.updatedAt.toISOString(),
              }
            : null,
          timeline,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /**
   * Send a polite bilingual in-app warning notification to the flagged active student
   * using RISK-07 inbox locking, materializeNotification, and live WebSocket push.
   */
  router.post('/admin/ops/session-anomalies/:studentId/warn', ...adminWrite, async (req, res, next) => {
    try {
      const studentId = assertStudentId(req.params['studentId']);
      const student = await prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, disabledAt: true },
      });
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (student.disabledAt !== null) {
        throw new ApiError(409, 'ACCOUNT_DISABLED', 'Cannot warn a frozen or anonymized student account.');
      }

      const now = new Date();
      const adminId = actorIdOf(req);

      const { eventId } = await withEntityLocks([`anomaly-review:${studentId}`], async () => {
        const resWarn = await recordSessionAnomalyWarning(prisma, studentId, now);
        await prisma.sessionAnomalyReview.upsert({
          where: { studentId },
          create: {
            studentId,
            lastWarnedAt: now,
            updatedById: adminId,
          },
          update: {
            lastWarnedAt: now,
            updatedById: adminId,
          },
        });
        return resWarn;
      });

      await auditBestEffort(prisma, {
        actorUserId: adminId,
        action: 'SESSION_ANOMALY_WARNED',
        entityType: 'User',
        entityId: studentId,
        metadata: { eventId },
      });

      res.json(ok({ warned: true, lastWarnedAt: now.toISOString() }));
    } catch (err) {
      next(err);
    }
  });

  /**
   * Dismiss / whitelist a student for 7, 30, or 90 days (or pass days: 0 to restore).
   */
  router.post('/admin/ops/session-anomalies/:studentId/dismiss', ...adminWrite, async (req, res, next) => {
    try {
      const studentId = assertStudentId(req.params['studentId']);
      const student = await prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true },
      });
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawDays = body['days'];
      let days = 30;
      if (rawDays !== undefined) {
        if (typeof rawDays !== 'number' || !ALLOWED_DISMISS_DAYS.has(rawDays)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'days must be one of 0, 7, 30, or 90.');
        }
        days = rawDays;
      }
      const rawNote = body['note'];
      const note =
        typeof rawNote === 'string' && rawNote.trim().length > 0 ? rawNote.trim().slice(0, 300) : null;

      const now = new Date();
      const adminId = actorIdOf(req);
      const dismissedUntil = days > 0 ? new Date(now.getTime() + days * 86_400_000) : null;

      await withEntityLocks([`anomaly-review:${studentId}`], async () => {
        await prisma.sessionAnomalyReview.upsert({
          where: { studentId },
          create: {
            studentId,
            dismissedUntil,
            note,
            updatedById: adminId,
          },
          update: {
            dismissedUntil,
            note,
            updatedById: adminId,
          },
        });
      });

      await auditBestEffort(prisma, {
        actorUserId: adminId,
        action: 'SESSION_ANOMALY_DISMISSED',
        entityType: 'User',
        entityId: studentId,
        metadata: { days, dismissedUntil: dismissedUntil ? dismissedUntil.toISOString() : null },
      });

      res.json(
        ok({
          dismissed: days > 0,
          dismissedUntil: dismissedUntil ? dismissedUntil.toISOString() : null,
          note,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
