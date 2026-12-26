import { Prisma, type PrismaClient, type NotificationType } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { chunkForCreateMany, chunkForIn } from '../../infra/d1-chunk.js';
import type { Clock } from '../identity/tokens.js';
import { lockCourseRowShared } from '../catalog/locks.js';
import { toStudentSchoolYear } from '../wallet/purchase/grade-match.js';
import {
  NOTIFICATION_RETENTION_MS,
  materializeNotification,
  materializeNotificationsBatch,
  type NotificationTx,
} from './store.js';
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
  const delivered = await pushLiveSignal(recipientId);
  if (!delivered) return;
  await prisma.$executeRaw`
    UPDATE "NotificationInboxState"
    SET "deliveredRevision" = "revision"
    WHERE "userId" = ${recipientId} AND "deliveredRevision" < "revision"
  `.catch(() => undefined);
}

async function pushAndMarkDeliveredBatch(prisma: PrismaClient, recipientIds: readonly string[]): Promise<void> {
  const results = await Promise.all(
    recipientIds.map(async (id) => ({ id, delivered: await pushLiveSignal(id) })),
  );
  const deliveredIds = results.filter((r) => r.delivered).map((r) => r.id);
  for (const idChunk of chunkForIn(deliveredIds, 2)) {
    await prisma
      .$executeRaw(
        Prisma.sql`UPDATE "NotificationInboxState"
          SET "deliveredRevision" = "revision"
          WHERE "userId" IN (${Prisma.join(idChunk)}) AND "deliveredRevision" < "revision"`,
      )
      .catch(() => undefined);
  }
}

async function fanoutAdminEvent(
  prisma: PrismaClient,
  eventId: string,
  adminIds: readonly string[],
  now: Date,
): Promise<void> {
  const existingSet = new Set<string>();
  for (const idChunk of chunkForIn(adminIds, 2)) {
    const existing = await prisma.notificationAudience.findMany({
      where: { eventId, recipientId: { in: idChunk } },
      select: { recipientId: true },
    });
    for (const r of existing) existingSet.add(r.recipientId);
  }
  const missing = adminIds
    .filter((id) => !existingSet.has(id))
    .map((recipientId) => ({ eventId, recipientId }));
  for (const chunk of chunkForCreateMany(missing, 2)) {
    await prisma.notificationAudience.createMany({ data: chunk }).catch(() => undefined);
  }
  await materializeNotificationsBatch(prisma, eventId, adminIds, () => now.getTime());
  await prisma.notificationEvent.update({
    where: { id: eventId },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await pushAndMarkDeliveredBatch(prisma, adminIds);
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
    const schoolYear = toStudentSchoolYear(course.grade) ?? course.grade;
    await tx.$executeRaw`INSERT OR IGNORE INTO "NotificationAudience" ("eventId", "recipientId")
      SELECT ${event.id}, u.id FROM "User" u
      LEFT JOIN "StudentProfile" sp ON sp."userId" = u.id
      WHERE u.role = 'STUDENT' AND (sp."schoolYear" IS NULL OR sp."schoolYear" = ${schoolYear} OR sp."schoolYear" = ${course.grade})`;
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
  await fanoutAdminEvent(
    prisma,
    event.id,
    admins.map((a) => a.id),
    now,
  );
}

/** Notify active ADMIN accounts when high-risk sequential account sharing is detected. */
export async function recordSessionAnomalyDetected(
  prisma: PrismaClient,
  input: {
    studentId: string;
    studentName: string;
    score: number;
    distinctDevices: number;
    forcedKicks24h: number;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', disabledAt: null },
    select: { id: true },
  });
  if (admins.length === 0) return;
  const dayBucket = now.toISOString().slice(0, 10);
  const eventKey = `session-anomaly:${input.studentId}:${dayBucket}`;
  const event = await prisma.notificationEvent.upsert({
    where: { eventKey },
    create: {
      eventKey,
      type: 'SESSION_ANOMALY_DETECTED',
      customTitleAr: `تنبيه أمان: نشاط دخول غير معتاد للطالب ${input.studentName}`,
      customTitleEn: `Security alert: unusual login activity for ${input.studentName}`,
      customBodyAr: `تم رصد ${input.distinctDevices} أجهزة و${input.forcedKicks24h} عمليات إخراج جلسة خلال 24 ساعة (درجة الخطورة: ${input.score}/100). اضغط لمراجعة السجل.`,
      customBodyEn: `${input.distinctDevices} devices and ${input.forcedKicks24h} session kicks in 24h (risk score: ${input.score}/100). Click to inspect timeline.`,
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
    },
    update: {},
    select: { id: true },
  });
  await fanoutAdminEvent(
    prisma,
    event.id,
    admins.map((a) => a.id),
    now,
  );
}

/** Notify a single student with a polite bilingual account-sharing warning using RISK-07 locking and live push. */
export async function recordSessionAnomalyWarning(
  prisma: PrismaClient,
  studentId: string,
  now: Date = new Date(),
): Promise<{ eventId: string }> {
  const eventKey = `session-anomaly-warn:${studentId}:${crypto.randomUUID()}`;
  const event = await prisma.notificationEvent.create({
    data: {
      eventKey,
      type: 'ADMIN_ANNOUNCEMENT',
      customTitleAr: 'تنبيه مهم حول استخدام الحساب',
      customTitleEn: 'Important notice about your account',
      customBodyAr:
        'لاحظنا نشاط دخول غير معتاد من عدة أجهزة متكررة على حسابك. يُرجى العلم أن الحساب شخصي ومخصص لطالب واحد فقط، ومشاركة بيانات الدخول قد تؤدي إلى تجميد الحساب.',
      customBodyEn:
        'We noticed unusual login activity from multiple devices on your account. Please remember that your account is personal to one student, and sharing credentials may result in account suspension.',
      recordedAt: now,
      occurredAt: now,
      expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
      nextAttemptAt: now,
      audience: { create: { recipientId: studentId } },
    },
    select: { id: true },
  });
  // materializeNotification already acquires withEntityLocks(['inbox:<studentId>']) internally.
  await materializeNotification(prisma, event.id, studentId, () => now.getTime());
  await prisma.notificationEvent.update({
    where: { id: event.id },
    data: { deliveryStatus: 'COMPLETED' },
  });
  await pushAndMarkDelivered(prisma, studentId);
  return { eventId: event.id };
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
  await fanoutAdminEvent(
    prisma,
    event.id,
    admins.map((a) => a.id),
    now,
  );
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
  rolloutInstalledAt?: Date,
) {
  return withEntityLocks([`course:${courseId}`, `wallet:${studentId}`], () =>
    prisma.$transaction(async (tx) => {
      await lockCourseRowShared(tx, courseId);
      const now = new Date(clock());
      const user = await tx.user.findUnique({ where: { id: studentId }, select: { role: true } });
      if (user?.role !== 'STUDENT') return false;
      const installedAt =
        rolloutInstalledAt ??
        (typeof tx.notificationRollout.findUnique === 'function'
          ? (await tx.notificationRollout.findUnique({ where: { id: 1 }, select: { installedAt: true } }))?.installedAt
          : (await tx.notificationRollout.findUniqueOrThrow({ where: { id: 1 } }).catch(() => null))?.installedAt);
      if (!installedAt) return false;
      if (
        await tx.subscription.count({
          where: { studentId, courseId, revokedAt: null, startsAt: { lte: now }, expiresAt: null },
        })
      )
        return false;
      const group = await tx.subscription.aggregate({
        where: { studentId, courseId, revokedAt: null, startsAt: { lte: now } },
        _max: { expiresAt: true },
      });
      const expiry = group._max.expiresAt;
      if (!expiry || expiry > now || expiry <= installedAt) return false;
      const marker = await tx.notificationExpiryMarker.findUnique({
        where: { studentId_courseId: { studentId, courseId } },
      });
      if (marker && marker.recordedExpiry >= expiry) return false;
      const eventKey = `expiry:${studentId}:${courseId}:${expiry.toISOString()}`;
      if (typeof tx.notificationEvent.upsert === 'function') {
        await tx.notificationEvent.upsert({
          where: { eventKey },
          create: {
            eventKey,
            type: 'SUBSCRIPTION_EXPIRED',
            courseId,
            recordedAt: now,
            occurredAt: expiry,
            expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
            nextAttemptAt: now,
            audience: { create: { recipientId: studentId } },
          },
          update: {},
        });
      } else {
        await intent(
          tx,
          eventKey,
          'SUBSCRIPTION_EXPIRED',
          now,
          studentId,
          courseId,
          expiry,
        );
      }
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
  const rollout = await prisma.notificationRollout.findUnique({
    where: { id: 1 },
    select: { installedAt: true },
  });
  if (!rollout) return 0;
  const now = new Date(clock());
  const candidates = await prisma.$queryRaw<Array<{ studentId: string; courseId: string }>>`
    SELECT s."studentId", s."courseId" FROM "Subscription" s
    JOIN "User" u ON u.id = s."studentId" AND u.role = 'STUDENT'
    LEFT JOIN "NotificationExpiryMarker" m ON m."studentId" = s."studentId" AND m."courseId" = s."courseId"
    WHERE s."startsAt" <= ${now} AND s."revokedAt" IS NULL GROUP BY s."studentId", s."courseId", m."recordedExpiry"
    HAVING COUNT(*) = COUNT(s."expiresAt") AND MAX(s."expiresAt") <= ${now} AND MAX(s."expiresAt") > ${rollout.installedAt}
      AND (m."recordedExpiry" IS NULL OR MAX(s."expiresAt") > m."recordedExpiry")
    ORDER BY s."studentId", s."courseId" LIMIT ${limit}`;
  let recorded = 0;
  for (const candidate of candidates)
    if (await recordExpiry(prisma, candidate.studentId, candidate.courseId, clock, rollout.installedAt)) recorded++;
  return recorded;
}

const EXPIRING_72H_MS = 72 * 60 * 60 * 1000;
const EXPIRING_24H_MS = 24 * 60 * 60 * 1000;

/**
 * Create idempotent pre-expiry renewal reminders (72h and 24h windows) for active
 * student subscriptions that do not have a lifetime or later-expiring renewal.
 */
export async function scanExpiringSoon(
  prisma: PrismaClient,
  clock: Clock = Date.now,
  limit = 100,
): Promise<number> {
  const nowMs = clock();
  const now = new Date(nowMs);
  const horizon = new Date(nowMs + EXPIRING_72H_MS);
  const expiring = await prisma.subscription.findMany({
    where: {
      revokedAt: null,
      startsAt: { lte: now },
      expiresAt: { gt: now, lte: horizon },
      student: { role: 'STUDENT', disabledAt: null },
    },
    select: { studentId: true, courseId: true, expiresAt: true },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
  let created = 0;
  for (const sub of expiring) {
    if (!sub.expiresAt) continue;
    const hasLaterOrLifetime = await prisma.subscription.count({
      where: {
        studentId: sub.studentId,
        courseId: sub.courseId,
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: sub.expiresAt } }],
      },
    });
    if (hasLaterOrLifetime > 0) continue;
    const remainingMs = sub.expiresAt.getTime() - nowMs;
    const windowTag = remainingMs <= EXPIRING_24H_MS ? '24h' : '72h';
    const eventKey = `expiring-${windowTag}:${sub.studentId}:${sub.courseId}:${sub.expiresAt.toISOString()}`;
    const existing = await prisma.notificationEvent.findUnique({
      where: { eventKey },
      select: { id: true },
    });
    if (existing) continue;
    try {
      await prisma.notificationEvent.create({
        data: {
          eventKey,
          type: 'SUBSCRIPTION_EXPIRING_SOON',
          courseId: sub.courseId,
          recordedAt: now,
          occurredAt: now,
          expiresAt: new Date(nowMs + NOTIFICATION_RETENTION_MS),
          nextAttemptAt: now,
          audience: { create: { recipientId: sub.studentId } },
        },
      });
      created++;
    } catch {
      // Unique eventKey race across concurrent workers is safe to ignore.
    }
  }
  return created;
}
