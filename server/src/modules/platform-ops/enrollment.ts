import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { audit } from '../catalog/audit.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { pushLiveSignal } from '../notifications/live-signal.js';
import { recordSubscriptionGranted } from '../notifications/producers.js';
import { actorId, adminReadFor, adminWriteFor } from './shared.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeSubState(
  sub: { startsAt: Date; expiresAt: Date | null; revokedAt: Date | null },
  now: Date,
): 'REVOKED' | 'EXPIRED' | 'SCHEDULED' | 'ACTIVE' {
  if (sub.revokedAt !== null) return 'REVOKED';
  if (sub.startsAt > now) return 'SCHEDULED';
  if (sub.expiresAt !== null && sub.expiresAt <= now) return 'EXPIRED';
  return 'ACTIVE';
}

async function terminateNoDrmIfNoActiveAccess(
  prisma: PrismaClient,
  studentId: string,
  courseId: string,
  now: Date,
): Promise<number> {
  const remaining = await prisma.subscription.findFirst({
    where: {
      studentId,
      courseId,
      revokedAt: null,
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
  });
  if (remaining) return 0;
  if (!prisma.playbackReference?.updateMany) return 0;
  const terminated = await prisma.playbackReference
    .updateMany({
      where: { studentId, courseId, provider: 'NO_DRM', status: 'ACTIVE' },
      data: {
        status: 'TERMINATED',
        terminationStatus: 'COMPLETED',
        pendingEndReason: null,
        nextTerminationAt: null,
        endedAt: now,
      },
    })
    .catch(() => ({ count: 0 }));
  return terminated.count;
}

export function createEnrollmentRouter(prisma: PrismaClient): Router {
  const router = Router();
  const adminRead = adminReadFor('students.enrollments', 'students.view');
  const adminWrite = adminWriteFor('students.enrollments');

  /** Admin list of all subscriptions (including revoked for history) for one student. */
  router.get('/admin/ops/students/:studentId/subscriptions', ...adminRead, async (req, res, next) => {
    try {
      const studentId = String(req.params['studentId'] ?? '');
      if (!UUID_RE.test(studentId)) {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      const student = await prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true },
      });
      if (!student || student.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      const rows = await prisma.subscription.findMany({
        where: { studentId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      const courseIds = [...new Set(rows.map((r) => r.courseId))];
      const courseMap = new Map<string, { id: string; slug: string; titleAr: string; titleEn: string }>();
      for (const idChunk of chunkForIn(courseIds, 1)) {
        const courses = await prisma.course.findMany({
          where: { id: { in: idChunk } },
          select: { id: true, slug: true, titleAr: true, titleEn: true },
        });
        for (const c of courses) courseMap.set(c.id, c);
      }
      const now = new Date();
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          subscriptions: rows.map((s) => {
            const c = courseMap.get(s.courseId);
            return {
              id: s.id,
              studentId: s.studentId,
              courseId: s.courseId,
              courseSlug: c?.slug ?? null,
              courseTitleAr: c?.titleAr ?? null,
              courseTitleEn: c?.titleEn ?? null,
              purchaseId: s.purchaseId,
              packagePurchaseId: s.packagePurchaseId,
              packageDerived: s.packagePurchaseId !== null,
              startsAt: s.startsAt.toISOString(),
              expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
              revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
              revokedByUserId: s.revokedByUserId,
              revokedReason: s.revokedReason,
              createdAt: s.createdAt.toISOString(),
              state: computeSubState(s, now),
            };
          }),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Admin quick-grant / manual enrollment or subscription extension. */
  router.post('/admin/ops/students/:studentId/grant-access', ...adminWrite, async (req, res, next) => {
    try {
      const studentId = String(req.params['studentId'] ?? '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const courseId = typeof body['courseId'] === 'string' ? body['courseId'].trim() : '';
      const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
      const rawDays = body['days'];
      let days: number | null;
      if (rawDays === null || rawDays === undefined || rawDays === '') {
        days = null;
      } else if (
        typeof rawDays !== 'number' &&
        !(typeof rawDays === 'string' && /^[1-9]\d*$/.test(rawDays.trim()))
      ) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'days must be between 1 and 3650.');
      } else {
        days = Number(rawDays);
      }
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

      const rawMode = body['mode'];
      const mode =
        rawMode === undefined || rawMode === null || rawMode === ''
          ? undefined
          : rawMode === 'GRANT' || rawMode === 'EXTEND'
            ? rawMode
            : null;
      if (mode === null) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'mode must be GRANT or EXTEND.');
      }
      const hasExpectedExpiresAt = Object.prototype.hasOwnProperty.call(body, 'expectedExpiresAt');
      const expectedExpiresAt = hasExpectedExpiresAt ? body['expectedExpiresAt'] : undefined;
      if (
        hasExpectedExpiresAt &&
        expectedExpiresAt !== null &&
        (typeof expectedExpiresAt !== 'string' || Number.isNaN(Date.parse(expectedExpiresAt)))
      ) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'expectedExpiresAt must be an ISO date string or null.');
      }

      const { sub, existing, grantedAt } = await withEntityLocks(
        [`user:${studentId}`, `wallet:${studentId}`, `course:${courseId}`, `sub:${studentId}:${courseId}`],
        async () => {
        const freshStudent = await prisma.user.findUnique({
          where: { id: studentId },
          select: { id: true, role: true, disabledReason: true },
        });
        if (!freshStudent || freshStudent.role !== 'STUDENT') {
          throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
        }
        if (freshStudent.disabledReason === 'anonymized') {
          throw new ApiError(409, 'STUDENT_ALREADY_ANONYMIZED', 'Cannot grant access to an anonymized student.');
        }
        const freshCourse = await prisma.course.findUnique({
          where: { id: courseId },
          select: { id: true, titleAr: true, status: true, historical: true, deletionRequestedAt: true },
        });
        if (!freshCourse || freshCourse.status !== 'PUBLISHED' || freshCourse.historical || freshCourse.deletionRequestedAt !== null) {
          throw new ApiError(409, 'COURSE_NOT_GRANTABLE', 'Access can only be granted to active published courses.');
        }
        const now = new Date();
        const lifetime = await prisma.subscription.findFirst({
          where: {
            studentId,
            courseId,
            revokedAt: null,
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
              revokedAt: null,
              startsAt: { lte: now },
              expiresAt: { gt: now },
            },
            orderBy: { expiresAt: 'desc' },
          }));

        if (mode === 'GRANT' && found) {
          throw new ApiError(
            409,
            'SUBSCRIPTION_ALREADY_ACTIVE',
            'Student already has an active subscription for this course.',
          );
        }
        if (hasExpectedExpiresAt) {
          const currentExpiryIso = found?.expiresAt ? found.expiresAt.toISOString() : null;
          const expectedIso = expectedExpiresAt === null ? null : new Date(expectedExpiresAt as string).toISOString();
          if (currentExpiryIso !== expectedIso) {
            throw new ApiError(
              409,
              'SUBSCRIPTION_CHANGED',
              'Subscription changed since it was loaded. Reload and try again.',
            );
          }
        }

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

  /** Admin shorten/update expiry on any subscription row (OD-12=A). */
  router.patch('/admin/ops/subscriptions/:subscriptionId', ...adminWrite, async (req, res, next) => {
    try {
      const subscriptionId = String(req.params['subscriptionId'] ?? '');
      if (!UUID_RE.test(subscriptionId)) {
        throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
      if (!reason) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'reason is required.', { field: 'reason' });
      }
      if (!('expiresAt' in body)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'expiresAt is required.', { field: 'expiresAt' });
      }
      let nextExpiry: Date | null;
      if (body['expiresAt'] === null || body['expiresAt'] === '') {
        nextExpiry = null;
      } else if (typeof body['expiresAt'] === 'string') {
        const parsed = new Date(body['expiresAt']);
        if (Number.isNaN(parsed.getTime())) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiresAt date.', { field: 'expiresAt' });
        }
        nextExpiry = parsed;
      } else {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiresAt date.', { field: 'expiresAt' });
      }

      const lookup = await prisma.subscription.findUnique({
        where: { id: subscriptionId },
        select: { id: true, studentId: true, courseId: true },
      });
      if (!lookup) {
        throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
      }

      const now = new Date();
      const { target, updated, packageDerived, terminatedPlayback } = await withEntityLocks(
        [`user:${lookup.studentId}`, `wallet:${lookup.studentId}`, `course:${lookup.courseId}`, `sub:${lookup.studentId}:${lookup.courseId}`],
        async () => {
          const current = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
          if (!current) {
            throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
          }
          if (current.revokedAt !== null) {
            throw new ApiError(409, 'SUBSCRIPTION_REVOKED', 'Cannot modify a revoked subscription.');
          }
          const row = await prisma.subscription.update({
            where: { id: subscriptionId },
            data: { expiresAt: nextExpiry },
          });
          const terminated =
            nextExpiry !== null && nextExpiry <= now
              ? await terminateNoDrmIfNoActiveAccess(prisma, current.studentId, current.courseId, now)
              : 0;
          return {
            target: current,
            updated: row,
            packageDerived: current.packagePurchaseId !== null,
            terminatedPlayback: terminated,
          };
        },
      );

      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'ADMIN_SUBSCRIPTION_UPDATED',
        entityType: 'Subscription',
        entityId: updated.id,
        metadata: {
          studentId: updated.studentId,
          courseId: updated.courseId,
          previousExpiresAt: target.expiresAt ? target.expiresAt.toISOString() : null,
          newExpiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
          packageDerived,
          packagePurchaseId: updated.packagePurchaseId,
          reason: reason.slice(0, 240),
        },
      });
      await pushLiveSignal(updated.studentId).catch(() => undefined);

      res.json(
        ok({
          id: updated.id,
          studentId: updated.studentId,
          courseId: updated.courseId,
          startsAt: updated.startsAt.toISOString(),
          expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
          revokedAt: updated.revokedAt ? updated.revokedAt.toISOString() : null,
          packageDerived,
          terminatedPlayback,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  /** Admin soft-revoke/remove access on any subscription row (OD-12=A + owner removal rule). */
  router.post('/admin/ops/subscriptions/:subscriptionId/revoke', ...adminWrite, async (req, res, next) => {
    try {
      const subscriptionId = String(req.params['subscriptionId'] ?? '');
      if (!UUID_RE.test(subscriptionId)) {
        throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
      if (!reason) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'reason is required.', { field: 'reason' });
      }
      const lookup = await prisma.subscription.findUnique({
        where: { id: subscriptionId },
        select: { id: true, studentId: true, courseId: true },
      });
      if (!lookup) {
        throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
      }

      const now = new Date();
      const adminUserId = actorId(req);
      const safeReason = reason.slice(0, 240);
      const { updated, packageDerived, terminatedPlayback, alreadyRevoked } = await withEntityLocks(
        [`user:${lookup.studentId}`, `wallet:${lookup.studentId}`, `course:${lookup.courseId}`, `sub:${lookup.studentId}:${lookup.courseId}`],
        async () => {
          const current = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
          if (!current) {
            throw new ApiError(404, 'NOT_FOUND', 'Subscription not found.');
          }
          const isPackageDerived = current.packagePurchaseId !== null;
          if (current.revokedAt !== null) {
            return {
              updated: current,
              packageDerived: isPackageDerived,
              terminatedPlayback: 0,
              alreadyRevoked: true,
            };
          }
          const row = await prisma.subscription.update({
            where: { id: subscriptionId },
            data: {
              revokedAt: now,
              revokedByUserId: adminUserId,
              revokedReason: safeReason,
            },
          });
          const terminated = await terminateNoDrmIfNoActiveAccess(
            prisma,
            current.studentId,
            current.courseId,
            now,
          );
          return {
            updated: row,
            packageDerived: isPackageDerived,
            terminatedPlayback: terminated,
            alreadyRevoked: false,
          };
        },
      );

      if (alreadyRevoked) {
        res.json(
          ok({
            id: updated.id,
            studentId: updated.studentId,
            courseId: updated.courseId,
            revokedAt: updated.revokedAt!.toISOString(),
            revokedByUserId: updated.revokedByUserId,
            revokedReason: updated.revokedReason,
            packageDerived,
            terminatedPlayback: 0,
            alreadyRevoked: true,
          }),
        );
        return;
      }

      await audit(prisma, {
        actorUserId: adminUserId,
        action: 'ADMIN_SUBSCRIPTION_REVOKED',
        entityType: 'Subscription',
        entityId: updated.id,
        metadata: {
          studentId: updated.studentId,
          courseId: updated.courseId,
          packageDerived,
          packagePurchaseId: updated.packagePurchaseId,
          purchaseId: updated.purchaseId,
          reason: safeReason,
          terminatedPlayback,
        },
      });
      await pushLiveSignal(updated.studentId).catch(() => undefined);

      res.json(
        ok({
          id: updated.id,
          studentId: updated.studentId,
          courseId: updated.courseId,
          revokedAt: updated.revokedAt!.toISOString(),
          revokedByUserId: updated.revokedByUserId,
          revokedReason: updated.revokedReason,
          packageDerived,
          terminatedPlayback,
          alreadyRevoked: false,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
