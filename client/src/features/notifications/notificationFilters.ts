import type { Lang, Strings } from '../../i18n';
import type { NotificationItem } from './types';

export type NotificationCategory = 'all' | 'recharges' | 'essays' | 'wallet' | 'other';
export type AdminNotificationCategory = 'recharges' | 'essays' | 'other';

export interface NotificationCounts {
  rechargeCount: number;
  essayCount: number;
  otherAdminCount: number;
}

export function adminCategoryOf(type: string): AdminNotificationCategory {
  if (type === 'RECHARGE_SUBMITTED') return 'recharges';
  if (type === 'ASSESSMENT_SUBMITTED' || type === 'ASSESSMENT_RESUBMITTED') return 'essays';
  return 'other';
}

export function getNotificationCounts(
  items: readonly NotificationItem[],
  isAdmin: boolean,
): NotificationCounts {
  const rechargeCount = isAdmin
    ? items.filter((item) => adminCategoryOf(item.type) === 'recharges').length
    : 0;
  const essayCount = items.filter(
    (item) =>
      item.type === 'ASSESSMENT_SUBMITTED' ||
      item.type === 'ASSESSMENT_RESUBMITTED' ||
      (!isAdmin && (item.type === 'ASSESSMENT_APPROVED' || item.type === 'ASSESSMENT_REJECTED')),
  ).length;
  const otherAdminCount = isAdmin
    ? items.filter((item) => adminCategoryOf(item.type) === 'other').length
    : 0;
  return { rechargeCount, essayCount, otherAdminCount };
}

export function filterNotifications(
  items: readonly NotificationItem[],
  category: NotificationCategory,
  isAdmin: boolean,
): NotificationItem[] {
  return items.filter((item) => {
    if (category === 'recharges') {
      return adminCategoryOf(item.type) === 'recharges';
    }
    if (category === 'essays') {
      return isAdmin
        ? adminCategoryOf(item.type) === 'essays'
        : item.type === 'ASSESSMENT_APPROVED' || item.type === 'ASSESSMENT_REJECTED';
    }
    if (category === 'other') {
      return adminCategoryOf(item.type) === 'other';
    }
    if (category === 'wallet') {
      return (
        item.type === 'RECHARGE_SUBMITTED' ||
        item.type === 'RECHARGE_APPROVED' ||
        item.type === 'RECHARGE_REJECTED'
      );
    }
    return true;
  });
}

export function getAdminCategoryLabel(
  category: AdminNotificationCategory,
  lang: Lang,
): string {
  if (category === 'recharges') {
    return lang === 'ar' ? 'طلب شحن' : 'Recharge request';
  }
  if (category === 'essays') {
    return lang === 'ar' ? 'تقييم واجب' : 'Assignment review';
  }
  return lang === 'ar' ? 'تنبيه عام' : 'General';
}

export function getNotificationCtaLabel(
  item: NotificationItem,
  lang: Lang,
  t: Strings,
): string {
  if (item.target?.kind === 'WALLET') {
    return t.notificationsOpenWallet;
  }
  if (item.target?.kind === 'ADMIN_RECHARGE') {
    return item.target.requestId
      ? lang === 'ar'
        ? 'فتح طلب الشحن'
        : 'Open recharge request'
      : lang === 'ar'
        ? 'مراجعة طلبات الشحن'
        : 'Review recharges';
  }
  if (item.target?.kind === 'ADMIN_SESSION_ANOMALY') {
    return lang === 'ar' ? 'مراجعة سجل الدخول' : 'Inspect session timeline';
  }
  if (item.target?.kind === 'ADMIN_ASSESSMENTS') {
    return lang === 'ar' ? 'مراجعة الحلول' : 'Review submissions';
  }
  if (item.target?.kind === 'STUDENT_ASSESSMENT') {
    return item.type === 'ASSESSMENT_APPROVED'
      ? lang === 'ar'
        ? 'عرض نتيجة التقييم'
        : 'View assessment result'
      : lang === 'ar'
        ? 'مراجعة الملاحظة وإعادة الحل'
        : 'Review feedback & resubmit';
  }
  if (item.target?.kind === 'COURSE_LEARN') {
    return lang === 'ar' ? 'العودة إلى الدورة' : 'Open course';
  }
  return t.notificationsOpenCourse;
}
