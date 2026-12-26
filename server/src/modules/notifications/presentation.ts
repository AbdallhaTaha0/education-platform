import type { NotificationType } from '@prisma/client';

const COPY: Record<
  NotificationType,
  { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }
> = {
  RECHARGE_SUBMITTED: {
    titleAr: 'طلب شحن محفظة جديد',
    titleEn: 'New wallet recharge request',
    bodyAr: 'قدّم طالب طلب شحن جديد وبانتظار مراجعة الإيصال.',
    bodyEn: 'A student submitted a new wallet recharge request for review.',
  },
  RECHARGE_APPROVED: {
    titleAr: 'تمت الموافقة على طلب الشحن',
    titleEn: 'Recharge approved',
    bodyAr: 'تمت إضافة الرصيد إلى محفظتك. يمكنك مراجعة الرصيد.',
    bodyEn: 'Your wallet has been credited. You can review the balance.',
  },
  RECHARGE_REJECTED: {
    titleAr: 'تم رفض طلب الشحن',
    titleEn: 'Recharge request rejected',
    bodyAr: 'راجع القرار في سجل طلبات الشحن.',
    bodyEn: 'Review the decision in your recharge history.',
  },
  COURSE_PUBLISHED: {
    titleAr: 'دورة جديدة متاحة',
    titleEn: 'A new course is available',
    bodyAr: 'تعرّف على الدورة وخيارات الاشتراك.',
    bodyEn: 'Explore the course and its subscription options.',
  },
  SUBSCRIPTION_GRANTED: {
    titleAr: 'تم تفعيل اشتراكك في دورة',
    titleEn: 'Course access granted',
    bodyAr: 'تم تفعيل وصولك للدورة بنجاح. يمكنك بدء المشاهدة الآن.',
    bodyEn: 'Your access to this course is now active. Start learning anytime.',
  },
  SUBSCRIPTION_EXPIRING_SOON: {
    titleAr: 'اشتراكك قرب ينتهي',
    titleEn: 'Subscription expiring soon',
    bodyAr: 'باقي وقت قليل على انتهاء اشتراكك في الدورة. جدّد الآن عشان تكمل مذاكرتك بدون توقف.',
    bodyEn: 'Your course subscription is expiring soon. Renew now to keep learning uninterrupted.',
  },
  SUBSCRIPTION_EXPIRED: {
    titleAr: 'انتهى الاشتراك',
    titleEn: 'Subscription expired',
    bodyAr: 'انتهت مدة وصولك إلى الدورة. راجع خيارات التجديد.',
    bodyEn: 'Your access period has ended. Review renewal options.',
  },
  ASSESSMENT_SUBMITTED: {
    titleAr: 'تم تسليم حل واجب جديد',
    titleEn: 'New assignment submission',
    bodyAr: 'قام طالب برفع حل واجب ويحتاج إلى مراجعة.',
    bodyEn: 'A student submitted an assignment solution for review.',
  },
  ASSESSMENT_RESUBMITTED: {
    titleAr: 'تم إرسال حل جديد لنفس الواجب',
    titleEn: 'New solution submitted for same assignment',
    bodyAr: 'قام نفس الطالب بإرسال حل آخر لنفس الواجب ويحتاج إلى مراجعة.',
    bodyEn: 'The same student submitted another solution for this assignment for review.',
  },
  ASSESSMENT_APPROVED: {
    titleAr: 'تم قبول حل الواجب',
    titleEn: 'Assignment submission approved',
    bodyAr: 'تمت مراجعة حلك واعتماده بنجاح. يمكنك متابعة الدرس التالي.',
    bodyEn: 'Your solution has been reviewed and approved. You can continue to the next lesson.',
  },
  ASSESSMENT_REJECTED: {
    titleAr: 'لم يتم قبول حل الواجب',
    titleEn: 'Assignment solution not approved',
    bodyAr: 'رفض المدرس حلك للواجب وتم إقفال الدروس التالية حتى إعادة التسليم. راجع ملاحظات المدرس وأعد إرسال الحل.',
    bodyEn: 'The instructor did not approve your solution and subsequent lessons are locked until you resubmit. Review the feedback and submit again.',
  },
  ADMIN_ANNOUNCEMENT: {
    titleAr: 'إعلان من منصة FAYQ',
    titleEn: 'Announcement from FAYQ',
    bodyAr: 'لديك رسالة جديدة من إدارة المنصة.',
    bodyEn: 'You have a new message from the platform team.',
  },
  PASSWORD_CHANGED: {
    titleAr: 'تم تغيير كلمة المرور',
    titleEn: 'Password changed',
    bodyAr: 'اتغيّرت كلمة المرور بتاعة حسابك. لو مش إنت اللي غيّرتها، كلّم الدعم فورًا.',
    bodyEn: 'Your account password was changed. If you did not make this change, contact support immediately.',
  },
  SESSION_ANOMALY_DETECTED: {
    titleAr: 'تنبيه أمان: نشاط دخول غير معتاد',
    titleEn: 'Security alert: unusual login activity',
    bodyAr: 'تم رصد عدة أجهزة أو جلسات متكررة لحساب طالب. اضغط لمراجعة السجل.',
    bodyEn: 'Multiple devices or repeated session kicks detected for a student account. Click to inspect timeline.',
  },
};

export interface PresentationRow {
  id: string;
  recipientSequence: bigint;
  createdAt: Date;
  occurredAt: Date;
  expiresAt: Date;
  readAt: Date | null;
  audience: {
    event: {
      eventKey?: string;
      type: NotificationType;
      courseId: string | null;
      schemaVersion: number;
      customTitleAr?: string | null;
      customTitleEn?: string | null;
      customBodyAr?: string | null;
      customBodyEn?: string | null;
    };
  };
}

const SUBMISSION_EVENT_KEY = /^assessment:submission:([0-9a-f-]{36}):(?:submitted|reviewed:\d+)$/i;
const RECHARGE_EVENT_KEY = /^recharge:([0-9a-f-]{36}):submitted$/i;
const ANOMALY_EVENT_KEY = /^session-anomaly:([0-9a-f-]{36}):\d{4}-\d{2}-\d{2}$/i;

export function anomalyStudentIdFromEventKey(eventKey: string | undefined): string | null {
  if (!eventKey) return null;
  const match = ANOMALY_EVENT_KEY.exec(eventKey);
  return match ? match[1]! : null;
}

export function submissionIdFromEventKey(eventKey: string | undefined): string | null {
  if (!eventKey) return null;
  const match = SUBMISSION_EVENT_KEY.exec(eventKey);
  return match ? match[1]! : null;
}

export function rechargeIdFromEventKey(eventKey: string | undefined): string | null {
  if (!eventKey) return null;
  const match = RECHARGE_EVENT_KEY.exec(eventKey);
  return match ? match[1]! : null;
}

export interface SubmissionReviewTarget {
  sectionId: string;
  lessonId: string;
  assessmentId: string;
  required?: boolean;
}

/** Explicit projection: event keys, audience, delivery fields and source IDs never reach the client. */
export function presentNotification(
  row: PresentationRow,
  publicCourses: ReadonlyMap<string, string>,
  submissionStudents?: ReadonlyMap<string, string>,
  submissionTargets?: ReadonlyMap<string, SubmissionReviewTarget>,
) {
  const event = row.audience.event;
  const slug = event.courseId === null ? undefined : publicCourses.get(event.courseId);
  const submissionId = submissionIdFromEventKey(event.eventKey);
  const rechargeRequestId = rechargeIdFromEventKey(event.eventKey);
  const anomalyStudentId = anomalyStudentIdFromEventKey(event.eventKey);
  const reviewTarget = submissionId ? submissionTargets?.get(submissionId) : undefined;
  const target =
    event.type === 'SESSION_ANOMALY_DETECTED'
      ? {
          kind: 'ADMIN_SESSION_ANOMALY' as const,
          ...(anomalyStudentId ? { studentId: anomalyStudentId } : {}),
        }
      : event.type === 'RECHARGE_SUBMITTED'
      ? {
          kind: 'ADMIN_RECHARGE' as const,
          ...(rechargeRequestId ? { requestId: rechargeRequestId } : {}),
        }
      : event.type === 'RECHARGE_APPROVED' || event.type === 'RECHARGE_REJECTED'
        ? { kind: 'WALLET' as const }
        : event.type === 'ASSESSMENT_SUBMITTED' || event.type === 'ASSESSMENT_RESUBMITTED'
          ? event.courseId
            ? {
                kind: 'ADMIN_ASSESSMENTS' as const,
                courseId: event.courseId,
                ...(reviewTarget && submissionId
                  ? {
                      sectionId: reviewTarget.sectionId,
                      lessonId: reviewTarget.lessonId,
                      assessmentId: reviewTarget.assessmentId,
                      submissionId,
                    }
                  : {}),
              }
            : null
          : event.type === 'ASSESSMENT_REJECTED'
            ? reviewTarget?.assessmentId
              ? { kind: 'STUDENT_ASSESSMENT' as const, assessmentId: reviewTarget.assessmentId }
              : slug === undefined
                ? null
                : { kind: 'COURSE_LEARN' as const, slug }
            : event.type === 'ASSESSMENT_APPROVED'
              ? slug === undefined
                ? null
                : {
                    kind: 'COURSE_LEARN' as const,
                    slug,
                    ...(reviewTarget?.lessonId ? { lessonId: reviewTarget.lessonId } : {}),
                  }
              : event.type === 'SUBSCRIPTION_GRANTED' ||
                  event.type === 'SUBSCRIPTION_EXPIRING_SOON' ||
                  (event.type === 'ADMIN_ANNOUNCEMENT' && event.courseId !== null)
                ? slug === undefined
                  ? null
                  : { kind: 'COURSE_LEARN' as const, slug }
                : slug === undefined
                  ? null
                  : { kind: 'COURSE_OFFER' as const, slug };
  const baseCopy = COPY[event.type];
  const studentName = submissionId ? submissionStudents?.get(submissionId) : undefined;
  const copy =
    event.type === 'ADMIN_ANNOUNCEMENT' ||
    event.type === 'RECHARGE_SUBMITTED' ||
    event.type === 'SUBSCRIPTION_GRANTED' ||
    event.type === 'SESSION_ANOMALY_DETECTED'
      ? {
          titleAr: event.customTitleAr || baseCopy.titleAr,
          titleEn: event.customTitleEn || baseCopy.titleEn,
          bodyAr: event.customBodyAr || baseCopy.bodyAr,
          bodyEn: event.customBodyEn || baseCopy.bodyEn,
        }
      : event.type === 'ASSESSMENT_REJECTED' && reviewTarget?.required === false
        ? {
            ...baseCopy,
            bodyAr: 'رفض المدرس حلك للواجب. راجع ملاحظات المدرس وأعد إرسال الحل.',
            bodyEn: 'The instructor did not approve your solution. Review the feedback and submit again.',
          }
        : studentName && event.type === 'ASSESSMENT_SUBMITTED'
      ? {
          ...baseCopy,
          bodyAr: `قام الطالب ${studentName} برفع حل واجب ويحتاج إلى مراجعة.`,
          bodyEn: `${studentName} submitted an assignment solution for review.`,
        }
      : studentName && event.type === 'ASSESSMENT_RESUBMITTED'
        ? {
            ...baseCopy,
            bodyAr: `قام الطالب ${studentName} بإرسال حل جديد لنفس الواجب ويحتاج إلى مراجعة.`,
            bodyEn: `${studentName} submitted another solution for this assignment for review.`,
          }
        : baseCopy;
  return {
    id: row.id,
    type: event.type,
    schemaVersion: event.schemaVersion,
    sequence: row.recipientSequence.toString(),
    ...copy,
    createdAt: row.createdAt.toISOString(),
    occurredAt: row.occurredAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
    target,
  };
}
