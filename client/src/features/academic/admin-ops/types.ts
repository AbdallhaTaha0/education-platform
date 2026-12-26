export type OpsSection = 'analytics' | 'coupons' | 'announcements' | 'audit';

export interface AnalyticsPayload {
  range?: { from: string; to: string };
  totalRevenue6MonthsPiastres: number;
  totalRevenueRangePiastres?: number;
  totalApprovedCount?: number;
  pendingRechargesCount?: number;
  currentMonthPiastres?: number;
  previousMonthPiastres?: number;
  totalActiveSubscriptions?: number;
  weeklyActiveLearners: number;
  totalStudents?: number;
  newStudentsInRange?: number;
  lessonCompletionRate?: number | null;
  assessmentPassRate?: number | null;
  channelTotals?: {
    instapayPiastres: number;
    instapayCount: number;
    mobileWalletPiastres: number;
    mobileWalletCount: number;
    bankPiastres: number;
    bankCount: number;
  };
  monthlyRevenue: Array<{
    month: string;
    totalPiastres: number;
    instapayPiastres: number;
    mobileWalletPiastres: number;
    bankPiastres: number;
    count: number;
  }>;
  topCourses: Array<{
    courseId: string;
    titleAr: string;
    titleEn: string;
    slug: string;
    activeStudents: number;
  }>;
}

export function compactEgp(piastres: number, ar: boolean): string {
  const egp = piastres / 100;
  if (egp === 0) return '0';
  if (egp >= 1000) {
    const thousands = (egp / 1000).toFixed(1).replace(/\.0$/, '');
    return ar ? `${thousands} ألف` : `${thousands}k`;
  }
  return `${Math.round(egp)}`;
}

export function formatMonthLabel(ym: string, ar: boolean): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return ym;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(date);
}

export interface CouponRow {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  maxRedemptions: number | null;
  redeemedCount: number;
  expiresAt: string | null;
  active: boolean;
  courseId: string | null;
}

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor: { id: string; displayName: string; email: string; role: string };
}

export interface CourseOption {
  id: string;
  titleAr: string;
  titleEn: string;
}

export const SECTION_META: Record<OpsSection, { titleAr: string; titleEn: string; descAr: string; descEn: string }> = {
  analytics: {
    titleAr: 'التحليلات والرادارات',
    titleEn: 'Analytics & radars',
    descAr: 'الإيرادات والمالية، رادار الأمان ومشاركة الحسابات، ومتابعة الطلاب المعرّضين للانقطاع في مكان واحد.',
    descEn: 'Revenue & finance, account-sharing security radar, and at-risk student follow-up in one place.',
  },
  coupons: {
    titleAr: 'كوبونات الخصم',
    titleEn: 'Promo coupons',
    descAr: 'أنشئ وأدر أكواد الخصم (نسبة مئوية أو مبلغ ثابت بالجنيه) للعروض والحملات.',
    descEn: 'Create and manage percentage or fixed EGP discount codes for campaigns.',
  },
  announcements: {
    titleAr: 'إعلان جماعي للطلاب',
    titleEn: 'Bulk student announcements',
    descAr: 'أرسل إشعارًا فوريًا داخل المنصة إلى كل الطلاب أو لصف دراسي أو لمشتركي كورس محدد.',
    descEn: 'Send an instant in-app notification to all students, a grade, or a specific course.',
  },
  audit: {
    titleAr: 'سجل العمليات الإدارية',
    titleEn: 'Admin audit log',
    descAr: 'راجع كل التعديلات والقرارات الإدارية (الشحن، الأسعار، الكوبونات، التصحيح) بالتوقيت.',
    descEn: 'Review timestamped administrative actions across payments, pricing, coupons, and grading.',
  },
};
