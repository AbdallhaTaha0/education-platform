import type { PrismaClient, NotificationType } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import type { Clock } from '../identity/tokens.js';
import { lockCourseRowShared } from '../catalog/locks.js';
import { NOTIFICATION_RETENTION_MS, materializeNotification, type NotificationTx } from './store.js';
import { pushLiveSignal } from './live-signal.js';

async function intent(
  tx: NotificationTx,
  key: string,
  type: NotificationType,
  now: Date,
  recipientId?: string,
  courseId?: string,
  occurredAt = now,
) {
  return tx.notificationEvent.create({
    data: {
      eventKey: key,
      type,
      courseId,
      recordedAt: now,
      occurredAt,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
      ...(recipientId ? { audience: { create: { recipientId } } } : {}),
    },
  });
}

export interface PendingRechargeNotification {
  eventId: string;
  recipientId: string;
  occurredAt: Date;
}

/** Called inside the authoritative decision/credit transaction, never after it. */
export async function recordRecharge(
  tx: NotificationTx,
  requestId: string,
): Promise<PendingRechargeNotification | null> {
  const request = await tx.rechargeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { student: { select: { role: true } } },
  });
  if (request.notificationRecordedAt !== null || request.status === 'PENDING') return null;
  const now = request.reviewedAt ?? new Date();
  let pending: PendingRechargeNotification | null = null;
  if (request.student.role === 'STUDENT') {
    const event = await intent(
      tx,
      `recharge:${request.id}:decision`,
      request.status === 'APPROVED' ? 'RECHARGE_APPROVED' : 'RECHARGE_REJECTED',
      now,
      request.studentId,
    );
    pending = { eventId: event.id, recipientId: request.studentId, occurredAt: now };
  }
  await tx.rechargeRequest.update({
    where: { id: request.id },
    data: { notificationRecordedAt: now },
  });
  return pending;
}

async function pushAndMarkDelivered(prisma: PrismaClient, recipientId: string): Promise<void> {
  await pushLiveSignal(recipientId);
  await prisma.$executeRaw`
    UPDATE "NotificationInboxState"
    SET "deliveredRevision" = "revision"
    WHERE "userId" = ${recipientId} AND "deliveredRevision" < "revision"
  `.catch(() => undefined);
}

/** Best-effort immediate inbox materialization after the recharge transaction commits.
 * If this fails transiently, the scheduled cron delivery pass still delivers the event. */
export async function deliverRechargeNotification(
  prisma: PrismaClient,
  pending: PendingRechargeNotification | null,
): Promise<void> {
  if (!pending) return;
  try {
    await materializeNotification(
      prisma,
      pending.eventId,
      pending.recipientId,
      () => pending.occurredAt.getTime(),
    );
    await prisma.notificationEvent.update({
      where: { id: pending.eventId },
      data: { deliveryStatus: 'COMPLETED' },
    });
    await pushAndMarkDelivered(prisma, pending.recipientId);
  } catch {
    // Scheduled cron delivery pass remains the durable fallback.
  }
}

/** Caller holds the course lock. Audience is frozen by one INSERT OR IGNORE SELECT. */
export async function recordFirstPublication(tx: NotificationTx, courseId: string, now: Date) {
  const course = await tx.course.findUniqueOrThrow({ where: { id: courseId } });
  if (course.firstPublicationAt !== null) return;
  const event = await intent(
    tx,
    `course:${courseId}:first-publication`,
    'COURSE_PUBLISHED',
    now,
    undefined,
    courseId,
  );
  if (course.grade) {
    await tx.$executeRaw`INSERT OR IGNORE INTO "NotificationAudience" ("eventId", "recipientId")
      SELECT ${event.id}, u.id FROM "User" u
      LEFT JOIN "StudentProfile" sp ON sp."userId" = u.id
      WHERE u.role = 'STUDENT' AND (sp."schoolYear" IS NULL OR sp."schoolYear" = ${course.grade})`;
  } else {
    await tx.$executeRaw`INSERT OR IGNORE INTO "NotificationAudience" ("eventId", "recipientId")
      SELECT ${event.id}, id FROM "User" WHERE role = 'STUDENT'`;
  }
  await tx.course.update({ where: { id: courseId }, data: { firstPublicationAt: now } });
}

/** Notify all ADMIN accounts when a student submits a new manual recharge request. */
export async function recordRechargeSubmitted(
  prisma: PrismaClient,
  requestId: string,
  studentName: string,
  amountPiastres: number,
  now: Date = new Date(),
): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { id: true },
  });
  if (admins.length === 0) return;
  const egp = (amountPiastres / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const event = await prisma.notificationEvent.upsert({
    where: { eventKey: `recharge:${requestId}:submitted` },
    create: {
      eventKey: `recharge:${requestId}:submitted`,
      type: 'RECHARGE_SUBMITTED',
      customTitleAr: 'طلب شحن محفظة جديد',
      customTitleEn: 'New wallet recharge request',
      customBodyAr: `قدّم الطالب ${studentName} طلب شحن بمبلغ ${egp} ج.م وبانتظار مراجعة الإيصال.`,
      customBodyEn: `${studentName} submitted a ${egp} EGP recharge request for review.`,
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
    },
    update: {},
    select: { id: true },
  });
  for (const admin of admins) {
    await prisma.notificationAudience.upsert({
      where: { eventId_recipientId: { eventId: event.id, recipientId: admin.id } },
      create: { eventId: event.id, recipientId: admin.id },
      update: {},
    });
    await materializeNotification(prisma, event.id, admin.id, () => now.getTime());
  }
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await Promise.all(admins.map((admin) => pushAndMarkDelivered(prisma, admin.id)));
}

/** Notify a student immediately when an admin manually grants or extends course access. */
export async function recordSubscriptionGranted(
  prisma: PrismaClient,
  studentId: string,
  courseId: string,
  now: Date = new Date(),
): Promise<void> {
  const event = await prisma.notificationEvent.create({
    data: {
      eventKey: `subscription:grant:${studentId}:${courseId}:${now.getTime()}`,
      type: 'SUBSCRIPTION_GRANTED',
      courseId,
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
      audience: { create: { recipientId: studentId } },
    },
    select: { id: true },
  });
  await materializeNotification(prisma, event.id, studentId, () => now.getTime());
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await pushAndMarkDelivered(prisma, studentId);
}

/** Notify all ADMIN accounts immediately when a student submits (or resubmits) an assignment/solution. */
export async function recordAssessmentSubmitted(
  prisma: PrismaClient,
  submissionId: string,
  courseId: string,
  now: Date = new Date(),
  resubmission = false,
): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { id: true },
  });
  if (admins.length === 0) return;
  const type: NotificationType = resubmission ? 'ASSESSMENT_RESUBMITTED' : 'ASSESSMENT_SUBMITTED';
  const event = await prisma.notificationEvent.upsert({
    where: { eventKey: `assessment:submission:${submissionId}:submitted` },
    create: {
      eventKey: `assessment:submission:${submissionId}:submitted`,
      type,
      courseId,
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
    },
    update: {},
    select: { id: true },
  });
  for (const admin of admins) {
    await prisma.notificationAudience.upsert({
      where: { eventId_recipientId: { eventId: event.id, recipientId: admin.id } },
      create: { eventId: event.id, recipientId: admin.id },
      update: {},
    });
    await materializeNotification(prisma, event.id, admin.id, () => now.getTime());
  }
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await Promise.all(admins.map((admin) => pushAndMarkDelivered(prisma, admin.id)));
}

/** Notify the student immediately when an admin reviews their assignment submission. */
export async function recordAssessmentReviewed(
  prisma: PrismaClient,
  submissionId: string,
  studentId: string,
  courseId: string,
  decision: 'CORRECT' | 'INCORRECT',
  now: Date = new Date(),
): Promise<void> {
  const type: NotificationType =
    decision === 'CORRECT' ? 'ASSESSMENT_APPROVED' : 'ASSESSMENT_REJECTED';
  const eventKey = `assessment:submission:${submissionId}:reviewed:${now.getTime()}`;
  const event = await prisma.notificationEvent.create({
    data: {
      eventKey,
      type,
      courseId,
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
      audience: { create: { recipientId: studentId } },
    },
    select: { id: true },
  });
  await materializeNotification(prisma, event.id, studentId, () => now.getTime());
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await pushAndMarkDelivered(prisma, studentId);
}

export async function recordPasswordChanged(
  prisma: PrismaClient,
  userId: string,
  method: 'ADMIN' | 'EMAIL',
  now: Date = new Date(),
): Promise<void> {
  const eventKey = `auth:password-changed:${userId}:${method}:${now.getTime()}`;
  const event = await prisma.notificationEvent.create({
    data: {
      eventKey,
      type: 'PASSWORD_CHANGED',
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
      audience: { create: { recipientId: userId } },
    },
    select: { id: true },
  });
  await materializeNotification(prisma, event.id, userId, () => now.getTime());
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await pushAndMarkDelivered(prisma, userId);
}

/** Discovery is advisory; entitlement is reread after course/wallet locks. */
export async function recordExpiry(
  prisma: PrismaClient,
  studentId: string,
  courseId: string,
  clock: Clock = Date.now,
) {
  return withEntityLocks([`course:${courseId}`, `wallet:${studentId}`], () =>
    prisma.$transaction(async (tx) => {
      await lockCourseRowShared(tx, courseId);
      const wallet = await tx.wallet.findUnique({
        where: { userId: studentId },
        select: { id: true },
      });
      if (!wallet) return false;
      const now = new Date(clock());
      const user = await tx.user.findUnique({ where: { id: studentId }, select: { role: true } });
      if (user?.role !== 'STUDENT') return false;
      const rollout = await tx.notificationRollout.findUniqueOrThrow({ where: { id: 1 } });
      if (
        await tx.subscription.count({
          where: { studentId, courseId, startsAt: { lte: now }, expiresAt: null },
        })
      )
        return false;
      const group = await tx.subscription.aggregate({
        where: { studentId, courseId, startsAt: { lte: now } },
        _max: { expiresAt: true },
      });
      const expiry = group._max.expiresAt;
      if (!expiry || expiry > now || expiry <= rollout.installedAt) return false;
      const marker = await tx.notificationExpiryMarker.findUnique({
        where: { studentId_courseId: { studentId, courseId } },
      });
      if (marker && marker.recordedExpiry >= expiry) return false;
      await intent(
        tx,
        `expiry:${studentId}:${courseId}:${expiry.toISOString()}`,
        'SUBSCRIPTION_EXPIRED',
        now,
        studentId,
        courseId,
        expiry,
      );
      await tx.notificationExpiryMarker.upsert({
        where: { studentId_courseId: { studentId, courseId } },
        create: { studentId, courseId, recordedExpiry: expiry },
        update: { recordedExpiry: expiry },
      });
      return true;
    }),
  );
}

export async function scanExpiries(prisma: PrismaClient, clock: Clock = Date.now, limit = 100) {
  const now = new Date(clock());
  const candidates = await prisma.$queryRaw<Array<{ studentId: string; courseId: string }>>`
    SELECT s."studentId", s."courseId" FROM "Subscription" s
    JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT'
    LEFT JOIN "NotificationExpiryMarker" m ON m."studentId" = s."studentId" AND m."courseId" = s."courseId"
    CROSS JOIN "NotificationRollout" r
    WHERE r.id = 1 AND s."startsAt" <= ${now} GROUP BY s."studentId", s."courseId", m."recordedExpiry", r."installedAt"
    HAVING COUNT(*) = COUNT(s."expiresAt") AND MAX(s."expiresAt") <= ${now} AND MAX(s."expiresAt") > r."installedAt"
      AND (m."recordedExpiry" IS NULL OR MAX(s."expiresAt") > m."recordedExpiry")
    ORDER BY s."studentId", s."courseId" LIMIT ${limit}`;
  let recorded = 0;
  for (const candidate of candidates)
    if (await recordExpiry(prisma, candidate.studentId, candidate.courseId, clock)) recorded++;
  return recorded;
}
