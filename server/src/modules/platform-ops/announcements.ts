import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { audit } from '../catalog/audit.js';
import { NOTIFICATION_RETENTION_MS } from '../notifications/store.js';
import { chunkForCreateMany } from '../../infra/d1-chunk.js';
import { actorId, adminWriteFor, mapAnnouncementSchoolYear } from './shared.js';

const ANNOUNCEMENT_FETCH_BATCH = 200;

async function fetchAnnouncementRecipientIds(
  prisma: PrismaClient,
  audience: string,
  courseId: string | null,
  now: Date,
): Promise<string[]> {
  const recipientSet = new Set<string>();
  const targetSchoolYear = mapAnnouncementSchoolYear(audience);

  if (audience === 'COURSE' && courseId) {
    let cursor: string | undefined;
    for (;;) {
      const subs = await prisma.subscription.findMany({
        where: {
          courseId,
          revokedAt: null,
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          student: { role: 'STUDENT', disabledAt: null },
        },
        select: { id: true, studentId: true },
        orderBy: { id: 'asc' },
        take: ANNOUNCEMENT_FETCH_BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const s of subs) recipientSet.add(s.studentId);
      if (subs.length < ANNOUNCEMENT_FETCH_BATCH) break;
      const lastId = subs[subs.length - 1]?.id;
      if (!lastId) break;
      cursor = lastId;
    }
  } else if (targetSchoolYear) {
    let cursor: string | undefined;
    for (;;) {
      const profiles = await prisma.studentProfile.findMany({
        where: {
          schoolYear: targetSchoolYear,
          user: { role: 'STUDENT', disabledAt: null },
        },
        select: { userId: true },
        orderBy: { userId: 'asc' },
        take: ANNOUNCEMENT_FETCH_BATCH,
        ...(cursor ? { cursor: { userId: cursor }, skip: 1 } : {}),
      });
      for (const p of profiles) recipientSet.add(p.userId);
      if (profiles.length < ANNOUNCEMENT_FETCH_BATCH) break;
      const lastId = profiles[profiles.length - 1]?.userId;
      if (!lastId) break;
      cursor = lastId;
    }
  } else {
    let cursor: string | undefined;
    for (;;) {
      const students = await prisma.user.findMany({
        where: { role: 'STUDENT', disabledAt: null },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: ANNOUNCEMENT_FETCH_BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const s of students) recipientSet.add(s.id);
      if (students.length < ANNOUNCEMENT_FETCH_BATCH) break;
      const lastId = students[students.length - 1]?.id;
      if (!lastId) break;
      cursor = lastId;
    }
  }

  return [...recipientSet];
}

export function createAnnouncementsRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin bulk announcement to ALL students, a specific grade, or a specific course. */
  router.post('/admin/ops/announcements', ...adminWriteFor('announcements.send'), async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const titleAr = typeof body['titleAr'] === 'string' ? body['titleAr'].trim() : '';
      const titleEn = typeof body['titleEn'] === 'string' ? body['titleEn'].trim() : '';
      const bodyAr = typeof body['bodyAr'] === 'string' ? body['bodyAr'].trim() : '';
      const bodyEn = typeof body['bodyEn'] === 'string' ? body['bodyEn'].trim() : '';
      const rawAudience = body['audience'];
      if (rawAudience !== undefined && typeof rawAudience !== 'string') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid announcement audience.', {
          field: 'audience',
        });
      }
      const audience = rawAudience === undefined ? 'ALL' : rawAudience.trim();
      const courseId =
        typeof body['courseId'] === 'string' && body['courseId'].trim()
          ? body['courseId'].trim()
          : null;

      if (!titleAr || !bodyAr || !titleEn || !bodyEn) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'Arabic and English title and message body are required.',
        );
      }

      const validAudience =
        audience === 'ALL' || audience === 'COURSE' || mapAnnouncementSchoolYear(audience) !== null;
      if (!validAudience) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid announcement audience.', {
          field: 'audience',
        });
      }
      if (audience === 'COURSE') {
        if (!courseId) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'courseId is required for course announcements.', {
            field: 'courseId',
          });
        }
        const targetCourse = await prisma.course.findUnique({
          where: { id: courseId },
          select: { id: true },
        });
        if (!targetCourse) {
          throw new ApiError(404, 'NOT_FOUND', 'Course not found.');
        }
      }

      const now = new Date();
      const recipientIds = await fetchAnnouncementRecipientIds(prisma, audience, courseId, now);

      if (recipientIds.length === 0) {
        res.status(200).json(ok({ sentCount: 0 }));
        return;
      }

      const event = await prisma.notificationEvent.create({
        data: {
          eventKey: `admin:announcement:${randomUUID()}`,
          type: 'ADMIN_ANNOUNCEMENT',
          courseId: audience === 'COURSE' ? courseId : null,
          recordedAt: now,
          occurredAt: now,
          expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
          deliveryStatus: 'PENDING',
          nextAttemptAt: now,
          customTitleAr: titleAr.slice(0, 140),
          customTitleEn: titleEn.slice(0, 140),
          customBodyAr: bodyAr.slice(0, 600),
          customBodyEn: bodyEn.slice(0, 600),
        },
        select: { id: true },
      });

      // Batch audience inserts in D1-safe chunks (<=80 bound params per statement)
      // and leave deliveryStatus = PENDING so the durable cron worker fans out
      // safely for every audience size without in-request materialization.
      const audienceRows = recipientIds.map((recipientId) => ({ eventId: event.id, recipientId }));
      for (const slice of chunkForCreateMany(audienceRows, 2)) {
        await prisma.notificationAudience.createMany({ data: slice });
      }

      await audit(prisma, {
        actorUserId: actorId(req),
        action: 'ADMIN_ANNOUNCEMENT_SENT',
        entityType: 'NotificationEvent',
        entityId: event.id,
        metadata: { audience, courseId, sentCount: recipientIds.length },
      });

      res.status(201).json(ok({ sentCount: recipientIds.length, eventId: event.id, queued: true }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
