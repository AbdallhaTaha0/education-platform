import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { audit } from '../catalog/audit.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { pushLiveSignal } from '../notifications/live-signal.js';
import { recordSubscriptionGranted } from '../notifications/producers.js';
import { actorId, adminWrite } from './shared.js';

export function createEnrollmentRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin quick-grant / manual enrollment or subscription extension. */
  router.post('/admin/ops/students/:studentId/grant-access', ...adminWrite, async (req, res, next) => {
    try {
      const studentId = String(req.params['studentId'] ?? '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const courseId = typeof body['courseId'] === 'string' ? body['courseId'].trim() : '';
      const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
      const days =
        body['days'] === null || body['days'] === undefined || body['days'] === ''
          ? null
          : Number(body['days']);
      if (!courseId || !reason) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'courseId and reason are required.');
      }
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'days must be between 1 and 3650.');
      }
      const [student, course] = await Promise.all([
        prisma.user.findUnique({ where: { id: studentId }, select: { id: true, role: true } }),
        prisma.course.findUnique({
          where: { id: courseId },
          select: { id: true, titleAr: true, status: true, historical: true, deletionRequestedAt: true },
        }),
      ]);
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (!course) throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
      if (course.status !== 'PUBLISHED' || course.historical || course.deletionRequestedAt !== null) {
        throw new ApiError(409, 'COURSE_NOT_GRANTABLE', 'Access can only be granted to active published courses.');
      }

      const { sub, existing, grantedAt } = await withEntityLocks([`wallet:${studentId}`, `course:${courseId}`], async () => {
        const now = new Date();
        const lifetime = await prisma.subscription.findFirst({
          where: {
            studentId,
            courseId,
            startsAt: { lte: now },
            expiresAt: null,
          },
        });
        const found =
          lifetime ??
          (await prisma.subscription.findFirst({
            where: {
              studentId,
              courseId,
              startsAt: { lte: now },
              expiresAt: { gt: now },
            },
            orderBy: { expiresAt: 'desc' },
          }));

        const base =
          found?.expiresAt && found.expiresAt > now ? found.expiresAt : now;
        const newExpiry =
          found && found.expiresAt === null
            ? null
            : days === null
              ? null
              : new Date(base.getTime() + days * 86_400_000);

        const written = found
          ? await prisma.subscription.update({
              where: { id: found.id },
              data: { expiresAt: newExpiry },
            })
          : await prisma.subscription.create({
              data: { studentId, courseId, startsAt: now, expiresAt: newExpiry },
            });
        return { sub: written, existing: found, grantedAt: now };
      });

      await audit(prisma, {
        actorUserId: actorId(req),
        action: existing ? 'ADMIN_SUBSCRIPTION_EXTENDED' : 'ADMIN_SUBSCRIPTION_GRANTED',
        entityType: 'Subscription',
        entityId: sub.id,
        metadata: { studentId, courseId, days, reason: reason.slice(0, 240) },
      });
      await recordSubscriptionGranted(prisma, studentId, courseId, grantedAt).catch(() =>
        pushLiveSignal(studentId),
      );
      res.status(201).json(
        ok({
          id: sub.id,
          courseId: sub.courseId,
          startsAt: sub.startsAt.toISOString(),
          expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
          extended: Boolean(existing),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
