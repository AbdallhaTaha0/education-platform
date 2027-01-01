import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import {
  rateLimit,
  requireAdminPermission,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
} from '../identity/middleware.js';
import { auditBestEffort } from '../catalog/audit.js';
import { chunkForIn } from '../../infra/d1-chunk.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export function hashParentReportToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function assertUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} is invalid.`);
  }
  return value;
}

/** Admin endpoints for creating, listing, and revoking shareable parent progress links. */
export function mountParentReportShareAdminRoutes(router: Router, prisma: PrismaClient): void {
  const readGuard = [requireAuth, requireAdminPermission('parent_reports.manage')];
  const writeGuard = [requireOrigin, requireAuth, requireAdminPermission('parent_reports.manage'), requireSessionCsrf];

  router.get('/students/:studentId/parent-report-links', ...readGuard, async (req, res, next) => {
    try {
      const studentId = assertUuid(req.params['studentId'], 'studentId');
      const rows = await prisma.parentReportToken.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true,
          label: true,
          expiresAt: true,
          revokedAt: true,
          lastAccessedAt: true,
          createdAt: true,
        },
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          links: rows.map((r) => ({
            id: r.id,
            label: r.label,
            expiresAt: r.expiresAt.toISOString(),
            revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
            lastAccessedAt: r.lastAccessedAt ? r.lastAccessedAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
          })),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/students/:studentId/parent-report-links',
    ...writeGuard,
    rateLimit('admin-ops-write', { windowSec: 60, max: 60 }),
    async (req, res, next) => {
    try {
      const studentId = assertUuid(req.params['studentId'], 'studentId');
      const student = await prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true },
      });
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawDays = body['expiresInDays'];
      const days =
        typeof rawDays === 'number' && Number.isInteger(rawDays)
          ? Math.max(1, Math.min(90, rawDays))
          : 30;
      const label =
        typeof body['label'] === 'string' && body['label'].trim()
          ? body['label'].trim().slice(0, 100)
          : null;
      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = hashParentReportToken(rawToken);
      const expiresAt = new Date(Date.now() + days * 86_400_000);
      const actorUserId = (req as unknown as { auth?: { userId: string } }).auth?.userId ?? 'unknown';

      const created = await prisma.parentReportToken.create({
        data: {
          studentId,
          tokenHash,
          label,
          createdById: actorUserId,
          expiresAt,
        },
        select: { id: true, label: true, expiresAt: true, createdAt: true },
      });

      await auditBestEffort(prisma, {
        actorUserId,
        action: 'PARENT_REPORT_LINK_CREATED',
        entityType: 'ParentReportToken',
        entityId: created.id,
        metadata: { studentId, expiresInDays: days },
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(
        ok({
          id: created.id,
          label: created.label,
          token: rawToken,
          path: `/#/parent-report/${rawToken}`,
          expiresAt: created.expiresAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.delete(
    '/students/:studentId/parent-report-links/:linkId',
    ...writeGuard,
    rateLimit('admin-ops-write', { windowSec: 60, max: 60 }),
    async (req, res, next) => {
      try {
        const studentId = assertUuid(req.params['studentId'], 'studentId');
        const linkId = assertUuid(req.params['linkId'], 'linkId');
        const actorUserId = (req as unknown as { auth?: { userId: string } }).auth?.userId ?? 'unknown';
        const updated = await prisma.parentReportToken.updateMany({
          where: { id: linkId, studentId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (updated.count === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Parent report link not found or already revoked.');
        }
        await auditBestEffort(prisma, {
          actorUserId,
          action: 'PARENT_REPORT_LINK_REVOKED',
          entityType: 'ParentReportToken',
          entityId: linkId,
          metadata: { studentId },
        });
        res.setHeader('Cache-Control', 'no-store');
        res.json(ok({ revoked: true, id: linkId }));
      } catch (err) {
        next(err);
      }
    },
  );
}

/** Public read-only parent progress endpoint. Strictly strips email, phone, and wallet data. */
export function createPublicParentReportRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get(
    '/parent-reports/:token',
    rateLimit('parent-report-public', { windowSec: 60, max: 30 }),
    async (req, res, next) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Referrer-Policy', 'no-referrer');
        const rawToken = String(req.params['token'] ?? '');
        if (!TOKEN_RE.test(rawToken)) {
          throw new ApiError(404, 'NOT_FOUND', 'Report link is invalid or expired.');
        }
        const now = new Date();
        const tokenHash = hashParentReportToken(rawToken);
        const record = await prisma.parentReportToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            studentId: true,
            label: true,
            expiresAt: true,
            revokedAt: true,
            lastAccessedAt: true,
            student: {
              select: {
                displayName: true,
                disabledAt: true,
                studentProfile: { select: { schoolYear: true } },
              },
            },
          },
        });
        if (
          !record ||
          record.revokedAt !== null ||
          record.expiresAt <= now ||
          Boolean(record.student.disabledAt)
        ) {
          throw new ApiError(404, 'NOT_FOUND', 'Report link is invalid or expired.');
        }

        // Throttle lastAccessedAt writes (at most once per 15 minutes per link)
        if (!record.lastAccessedAt || now.getTime() - record.lastAccessedAt.getTime() >= 15 * 60_000) {
          await prisma.parentReportToken
            .update({ where: { id: record.id }, data: { lastAccessedAt: now } })
            .catch(() => undefined);
        }

        const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
        const [subscriptions, progressRows, viewSessions, passes] = await Promise.all([
          prisma.subscription.findMany({
            where: { studentId: record.studentId, revokedAt: null },
            orderBy: { startsAt: 'desc' },
            take: 200,
            select: {
              courseId: true,
              startsAt: true,
              expiresAt: true,
            },
          }),
          prisma.lessonProgress.findMany({
            where: { studentId: record.studentId, completedAt: { not: null } },
            take: 200,
            select: { lessonId: true, courseId: true, completedAt: true },
          }),
          prisma.m10VideoViewSession.findMany({
            where: { studentId: record.studentId, startedAt: { gte: thirtyDaysAgo } },
            take: 200,
            select: { playedMilliseconds: true, countedAt: true, startedAt: true },
          }),
          prisma.assessmentPass.findMany({
            where: { studentId: record.studentId },
            take: 200,
            select: { assessmentId: true },
          }),
        ]);

        const completedByCourse = new Map<string, number>();
        for (const p of progressRows) {
          completedByCourse.set(p.courseId, (completedByCourse.get(p.courseId) ?? 0) + 1);
        }

        // Deduplicate by courseId picking the best (lifetime or latest-expiring) subscription.
        const courseSubs = new Map<string, (typeof subscriptions)[number]>();
        for (const sub of subscriptions) {
          const prev = courseSubs.get(sub.courseId);
          if (!prev) {
            courseSubs.set(sub.courseId, sub);
            continue;
          }
          if (prev.expiresAt === null) continue;
          if (sub.expiresAt === null || sub.expiresAt > prev.expiresAt) {
            courseSubs.set(sub.courseId, sub);
          }
        }

        const courseIds = [...courseSubs.keys()];
        const courseMap = new Map<
          string,
          { titleAr: string; titleEn: string; grade: string | null; totalLessons: number }
        >();
        for (const idChunk of chunkForIn(courseIds, 2)) {
          const foundCourses = await prisma.course.findMany({
            where: { id: { in: idChunk } },
            select: {
              id: true,
              titleAr: true,
              titleEn: true,
              grade: true,
              sections: { select: { _count: { select: { lessons: true } } } },
            },
          });
          for (const c of foundCourses) {
            courseMap.set(c.id, {
              titleAr: c.titleAr,
              titleEn: c.titleEn,
              grade: c.grade,
              totalLessons: c.sections.reduce((acc, s) => acc + s._count.lessons, 0),
            });
          }
        }

        const courses = [...courseSubs.values()].map((sub) => {
          const meta = courseMap.get(sub.courseId);
          const totalLessons = meta?.totalLessons ?? 0;
          const completedLessons = Math.min(totalLessons, completedByCourse.get(sub.courseId) ?? 0);
          const percent = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
          const active = sub.expiresAt === null || sub.expiresAt > now;
          return {
            courseId: sub.courseId,
            titleAr: meta?.titleAr ?? '',
            titleEn: meta?.titleEn ?? '',
            grade: meta?.grade ?? null,
            active,
            expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
            completedLessons,
            totalLessons,
            completionPercent: percent,
          };
        });

        const totalWatchedMs = viewSessions.reduce((acc, s) => acc + (s.playedMilliseconds || 0), 0);
        const countedViews = viewSessions.filter((s) => s.countedAt !== null).length;

        const gradedSubmissions = await prisma.assessmentSubmission.findMany({
          where: {
            studentId: record.studentId,
            state: { in: ['CORRECT', 'INCORRECT', 'PASSED', 'FAILED'] },
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: {
            id: true,
            state: true,
            result: true,
            createdAt: true,
            assessment: {
              select: {
                kind: true,
                content: true,
                lesson: {
                  select: {
                    titleAr: true,
                    titleEn: true,
                    section: { select: { course: { select: { titleAr: true, titleEn: true } } } },
                  },
                },
              },
            },
          },
        });

        const assessments = gradedSubmissions.map((sub) => {
          const content = (sub.assessment.content ?? {}) as Record<string, unknown>;
          const result = (sub.result ?? {}) as Record<string, unknown>;
          const passed =
            sub.state === 'CORRECT' || sub.state === 'PASSED' || result['passed'] === true;
          return {
            id: sub.id,
            titleAr:
              typeof content['titleAr'] === 'string'
                ? content['titleAr']
                : sub.assessment.lesson.titleAr,
            titleEn:
              typeof content['titleEn'] === 'string'
                ? content['titleEn']
                : sub.assessment.lesson.titleEn,
            courseTitleAr: sub.assessment.lesson.section.course.titleAr,
            courseTitleEn: sub.assessment.lesson.section.course.titleEn,
            kind: sub.assessment.kind,
            passed,
            scorePercent:
              typeof result['scorePercent'] === 'number' ? result['scorePercent'] : null,
            submittedAt: sub.createdAt.toISOString(),
          };
        });

        res.json(
          ok({
            generatedAt: now.toISOString(),
            expiresAt: record.expiresAt.toISOString(),
            label: record.label,
            student: {
              displayName: record.student.displayName,
              schoolYear: record.student.studentProfile?.schoolYear ?? null,
            },
            summary: {
              activeCourses: courses.filter((c) => c.active).length,
              totalCompletedLessons: progressRows.length,
              passedAssessments: passes.length,
              last30DaysSessions: countedViews,
              last30DaysWatchedMinutes: Math.round(totalWatchedMs / 60_000),
            },
            courses,
            assessments,
          }),
        );
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
