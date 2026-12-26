export type NotificationType =
  | 'RECHARGE_SUBMITTED'
  | 'RECHARGE_APPROVED'
  | 'RECHARGE_REJECTED'
  | 'COURSE_PUBLISHED'
  | 'SUBSCRIPTION_GRANTED'
  | 'SUBSCRIPTION_EXPIRING_SOON'
  | 'SUBSCRIPTION_EXPIRED'
  | 'ASSESSMENT_SUBMITTED'
  | 'ASSESSMENT_RESUBMITTED'
  | 'ASSESSMENT_APPROVED'
  | 'ASSESSMENT_REJECTED'
  | 'ADMIN_ANNOUNCEMENT'
  | 'PASSWORD_CHANGED'
  | 'SESSION_ANOMALY_DETECTED';
export interface NotificationItem {
  id: string;
  type: NotificationType;
  schemaVersion: 1;
  sequence: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  createdAt: string;
  occurredAt: string;
  expiresAt: string;
  readAt: string | null;
  target:
    | { kind: 'WALLET' }
    | { kind: 'ADMIN_RECHARGE'; requestId?: string }
    | { kind: 'ADMIN_SESSION_ANOMALY'; studentId?: string }
    | { kind: 'COURSE_OFFER'; slug: string }
    | { kind: 'COURSE_LEARN'; slug: string; lessonId?: string }
    | { kind: 'STUDENT_ASSESSMENT'; assessmentId: string }
    | {
        kind: 'ADMIN_ASSESSMENTS';
        courseId: string;
        sectionId?: string;
        lessonId?: string;
        assessmentId?: string;
        submissionId?: string;
      }
    | null;
}
export interface InboxMetadata {
  unreadCount: number;
  revision: string;
  throughSequence: string;
}
export interface InboxPage extends InboxMetadata {
  items: NotificationItem[];
  nextCursor: string | null;
}
export interface ReadResult extends InboxMetadata {
  item: NotificationItem;
}
export interface ReadAllResult extends InboxMetadata {
  changedCount: number;
}
export interface NotificationApi {
  list: (unreadOnly: boolean, cursor?: string) => Promise<InboxPage>;
  count: () => Promise<InboxMetadata>;
  read: (id: string, read: boolean) => Promise<ReadResult>;
  readAll: (throughSequence: string) => Promise<ReadAllResult>;
}
