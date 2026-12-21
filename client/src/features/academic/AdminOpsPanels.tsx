import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch, apiResponse, ApiError, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Field, textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import { FayqDatePicker } from '../../components/ui/FayqDatePicker';
import { Loading, Notice } from '../../components/ui/Notice';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Pagination, type PageInfo } from '../../components/ui/Pagination';
import { formatEgp } from '../catalog/types/models';
import { IconArrowEnd, IconArrowStart, IconInfo } from '../../components/ui/Icons';
import { AtRiskRadarPanel } from './AtRiskRadarPanel';

export type OpsSection = 'analytics' | 'coupons' | 'announcements' | 'audit';

type AuditTone = 'success' | 'danger' | 'info' | 'neutral';

const AUDIT_ACTION_META: Record<string, { ar: string; en: string; tone: AuditTone }> = {
  RECHARGE_SUBMITTED: { ar: 'إرسال طلب شحن', en: 'Recharge submitted', tone: 'info' },
  RECHARGE_APPROVED: { ar: 'اعتماد طلب شحن', en: 'Recharge approved', tone: 'success' },
  RECHARGE_REJECTED: { ar: 'رفض طلب شحن', en: 'Recharge rejected', tone: 'danger' },
  ASSESSMENT_SAVE: { ar: 'حفظ واجب / اختبار', en: 'Assessment saved', tone: 'info' },
  ASSESSMENT_PUBLISH: { ar: 'نشر واجب / اختبار', en: 'Assessment published', tone: 'success' },
  ASSESSMENT_CLONED: { ar: 'نسخ واجب / اختبار', en: 'Assessment cloned', tone: 'info' },
  ASSESSMENT_SUBMISSION_REVIEWED: { ar: 'تصحيح حل طالب', en: 'Submission graded', tone: 'success' },
  ASSESSMENT_SUBMITTED: { ar: 'تسليم حل واجب', en: 'Submission received', tone: 'info' },
  STUDENT_PROFILE_VIEWED: { ar: 'عرض ملف طالب', en: 'Student profile viewed', tone: 'neutral' },
  MEDIA_INTENT_CREATED: { ar: 'بدء رفع فيديو', en: 'Video upload started', tone: 'info' },
  MEDIA_COMPLETED: { ar: 'اكتمال رفع فيديو', en: 'Video upload completed', tone: 'success' },
  MEDIA_DELETED: { ar: 'حذف فيديو', en: 'Video deleted', tone: 'danger' },
  LESSON_CREATED: { ar: 'إضافة درس جديد', en: 'Lesson created', tone: 'info' },
  LESSON_UPDATED: { ar: 'تعديل درس', en: 'Lesson updated', tone: 'info' },
  LESSON_DELETED: { ar: 'حذف درس', en: 'Lesson deleted', tone: 'danger' },
  LESSON_PREVIEW_ENABLED: { ar: 'تفعيل معاينة مجانية لدرس', en: 'Lesson preview enabled', tone: 'success' },
  LESSON_PREVIEW_DISABLED: { ar: 'إلغاء معاينة مجانية لدرس', en: 'Lesson preview disabled', tone: 'neutral' },
  COURSE_CREATED: { ar: 'إنشاء كورس جديد', en: 'Course created', tone: 'info' },
  COURSE_UPDATED: { ar: 'تعديل بيانات كورس', en: 'Course updated', tone: 'info' },
  COURSE_PUBLISHED: { ar: 'نشر كورس', en: 'Course published', tone: 'success' },
  COURSE_UNPUBLISHED: { ar: 'إلغاء نشر كورس', en: 'Course unpublished', tone: 'neutral' },
  COURSE_DELETED: { ar: 'حذف كورس', en: 'Course deleted', tone: 'danger' },
  SECTION_CREATED: { ar: 'إضافة قسم جديد', en: 'Section created', tone: 'info' },
  SECTION_UPDATED: { ar: 'تعديل قسم', en: 'Section updated', tone: 'info' },
  PLAN_CREATED: { ar: 'إضافة باقة اشتراك', en: 'Plan created', tone: 'info' },
  PLAN_UPDATED: { ar: 'تعديل سعر باقة', en: 'Plan updated', tone: 'info' },
  ADMIN_SUBSCRIPTION_GRANTED: { ar: 'منح اشتراك يدوي', en: 'Subscription granted', tone: 'success' },
  ADMIN_SUBSCRIPTION_EXTENDED: { ar: 'تمديد اشتراك يدوي', en: 'Subscription extended', tone: 'success' },
  COUPON_CREATED: { ar: 'إنشاء كوبون خصم', en: 'Coupon created', tone: 'success' },
  COUPON_UPDATED: { ar: 'تحديث كوبون خصم', en: 'Coupon updated', tone: 'info' },
  COUPON_ENABLED: { ar: 'تفعيل كوبون', en: 'Coupon enabled', tone: 'success' },
  COUPON_DISABLED: { ar: 'تعطيل كوبون', en: 'Coupon disabled', tone: 'neutral' },
  WALLET_VOUCHER_REDEEMED: { ar: 'شحن محفظة بكود فوري', en: 'Wallet voucher redeemed', tone: 'success' },
  ADMIN_ANNOUNCEMENT_SENT: { ar: 'إرسال إعلان جماعي', en: 'Bulk announcement sent', tone: 'info' },
  DEVICE_RELEASE: { ar: 'إلغاء ربط جهاز / جلسة', en: 'Device session released', tone: 'success' },
  DEVICE_RELEASE_REQUESTED: { ar: 'طلب إلغاء ربط جهاز', en: 'Device release requested', tone: 'info' },
  DEVICE_RELEASE_REFUSED: { ar: 'رفض إلغاء ربط جهاز', en: 'Device release refused', tone: 'danger' },
  COURSE_PURCHASED: { ar: 'شراء واشتراك في كورس', en: 'Course purchased', tone: 'success' },
  SUBSCRIPTION_PURCHASED: { ar: 'شراء اشتراك كورس', en: 'Subscription purchased', tone: 'success' },
  RESOURCE_UPLOADED: { ar: 'رفع ملف / مرفق للدرس', en: 'Lesson resource uploaded', tone: 'info' },
  RESOURCE_DELETED: { ar: 'حذف ملف / مرفق للدرس', en: 'Lesson resource deleted', tone: 'danger' },
  DELETION_REQUESTED: { ar: 'طلب حذف محتوى', en: 'Deletion requested', tone: 'danger' },
  DELETION_COMPLETED: { ar: 'اكتمال حذف محتوى', en: 'Deletion completed', tone: 'danger' },
};

const AUDIT_ENTITY_META: Record<string, { ar: string; en: string }> = {
  RECHARGEREQUEST: { ar: 'طلب شحن', en: 'Recharge request' },
  ASSESSMENTSUBMISSION: { ar: 'حل واجب', en: 'Submission' },
  ASSESSMENT: { ar: 'واجب / اختبار', en: 'Assessment' },
  LESSON: { ar: 'درس', en: 'Lesson' },
  COURSE: { ar: 'كورس', en: 'Course' },
  COURSESECTION: { ar: 'قسم كورس', en: 'Course section' },
  SUBSCRIPTIONPLAN: { ar: 'باقة اشتراك', en: 'Plan' },
  SUBSCRIPTION: { ar: 'اشتراك', en: 'Subscription' },
  USER: { ar: 'حساب مستخدم', en: 'User' },
  COUPON: { ar: 'كوبون خصم', en: 'Coupon' },
  NOTIFICATIONEVENT: { ar: 'إعلان جماعي', en: 'Announcement' },
  LESSONRESOURCE: { ar: 'ملف درس', en: 'Lesson resource' },
  PURCHASE: { ar: 'عملية شراء', en: 'Purchase' },
  MEDIAMAPPING: { ar: 'فيديو درس', en: 'Lesson video' },
  CATALOGDELETIONOPERATION: { ar: 'عملية حذف', en: 'Deletion operation' },
};

const AUDIT_QUICK_FILTERS: Array<{ value: string; ar: string; en: string }> = [
  { value: '', ar: 'الكل', en: 'All' },
  { value: 'RECHARGE', ar: 'الشحن', en: 'Recharges' },
  { value: 'ASSESSMENT', ar: 'الواجبات', en: 'Assessments' },
  { value: 'LESSON', ar: 'الدروس', en: 'Lessons' },
  { value: 'MEDIA', ar: 'الفيديوهات', en: 'Videos' },
  { value: 'SUBSCRIPTION', ar: 'الاشتراكات', en: 'Subscriptions' },
  { value: 'DEVICE', ar: 'الأجهزة', en: 'Devices' },
  { value: 'COUPON', ar: 'الكوبونات', en: 'Coupons' },
  { value: 'ANNOUNCEMENT', ar: 'الإعلانات', en: 'Announcements' },
];

const ARABIC_FILTER_ALIASES: Array<[string, string]> = [
  ['شحن', 'RECHARGE'],
  ['واجب', 'ASSESSMENT'],
  ['اختبار', 'ASSESSMENT'],
  ['تصحيح', 'ASSESSMENT_SUBMISSION'],
  ['درس', 'LESSON'],
  ['دروس', 'LESSON'],
  ['كورس', 'COURSE'],
  ['فيديو', 'MEDIA'],
  ['اشتراك', 'SUBSCRIPTION'],
  ['جهاز', 'DEVICE'],
  ['أجهزة', 'DEVICE'],
  ['اجهزة', 'DEVICE'],
  ['كوبون', 'COUPON'],
  ['إعلان', 'ANNOUNCEMENT'],
  ['اعلان', 'ANNOUNCEMENT'],
  ['طالب', 'STUDENT'],
];

function normalizeAuditQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  for (const [arTerm, code] of ARABIC_FILTER_ALIASES) {
    if (trimmed.includes(arTerm)) return code;
  }
  return trimmed.toUpperCase();
}

function formatAuditAction(action: string, ar: boolean): { label: string; tone: AuditTone } {
  const known = AUDIT_ACTION_META[action];
  if (known) return { label: ar ? known.ar : known.en, tone: known.tone };
  const readable = action
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part, i) => (i === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');
  return { label: readable || action, tone: 'neutral' };
}

function formatAuditEntity(entityType: string, ar: boolean): string {
  const key = entityType.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const known = AUDIT_ENTITY_META[key];
  if (known) return ar ? known.ar : known.en;
  return entityType;
}

function auditBadgeClass(tone: AuditTone): string {
  if (tone === 'success') {
    return 'border-success-fg/40 bg-success-bg text-success-fg';
  }
  if (tone === 'danger') {
    return 'border-error-fg/40 bg-error-bg text-error-fg';
  }
  if (tone === 'info') {
    return 'border-admin-border bg-admin-selected text-admin';
  }
  return 'border-border bg-field text-ink';
}

interface AnalyticsPayload {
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

function groupedCount(n: number, ar: boolean): string {
  return new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB').format(n);
}

function compactEgp(piastres: number, ar: boolean): string {
  const egp = piastres / 100;
  if (egp === 0) return '0';
  if (egp >= 1000) {
    const thousands = (egp / 1000).toFixed(1).replace(/\.0$/, '');
    return ar ? `${thousands} ألف` : `${thousands}k`;
  }
  return `${Math.round(egp)}`;
}

function formatAuditTime(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function formatMonthLabel(ym: string, ar: boolean): string {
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

interface CouponRow {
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

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor: { id: string; displayName: string; email: string; role: string };
}

interface CourseOption {
  id: string;
  titleAr: string;
  titleEn: string;
}

const SECTION_META: Record<OpsSection, { titleAr: string; titleEn: string; descAr: string; descEn: string }> = {
  analytics: {
    titleAr: 'تحليلات الإيرادات والنشاط',
    titleEn: 'Revenue & learning analytics',
    descAr: 'تابع الإيرادات المعتمدة شهريًا والطلاب النشطين وأكثر الكورسات اشتراكًا.',
    descEn: 'Track monthly approved revenue, weekly active learners, and top courses.',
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

export function AdminOpsSectionPage({ section }: { section: OpsSection }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const tab = section;
  const meta = SECTION_META[section];

  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [analyticsFrom, setAnalyticsFrom] = useState('');
  const [analyticsTo, setAnalyticsTo] = useState('');
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [couponPage, setCouponPage] = useState(1);
  const [couponPageSize, setCouponPageSize] = useState(10);
  const [couponPagination, setCouponPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [couponSearch, setCouponSearch] = useState('');
  const [couponActiveFilter, setCouponActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [couponTypeFilter, setCouponTypeFilter] = useState<string>('');
  const [editingCoupon, setEditingCoupon] = useState<CouponRow | null>(null);
  const [editMaxUses, setEditMaxUses] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editBusy, setEditBusy] = useState(false);
  const [deletingCoupon, setDeletingCoupon] = useState<CouponRow | null>(null);
  const [redemptionsCoupon, setRedemptionsCoupon] = useState<CouponRow | null>(null);
  const [redemptionsRows, setRedemptionsRows] = useState<
    Array<{ id: string; studentName: string; studentEmail: string; discountPiastres: number; createdAt: string }>
  >([]);
  const [redemptionsLoading, setRedemptionsLoading] = useState(false);

  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [appliedAuditFilter, setAppliedAuditFilter] = useState('');
  const [auditEntityType, setAuditEntityType] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditCursors, setAuditCursors] = useState<Array<string | null>>([null]);
  const [auditNextCursor, setAuditNextCursor] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const auditRequestSeq = useRef(0);

  // Coupon form
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED_PIASTRES' | 'WALLET_CREDIT_PIASTRES'>('PERCENT');
  const [discountInput, setDiscountInput] = useState('20');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);

  // Announcement form
  const [annAudience, setAnnAudience] = useState<'ALL' | 'FIRST_SECONDARY' | 'SECOND_SECONDARY' | 'COURSE'>('ALL');
  const [annCourseId, setAnnCourseId] = useState('');
  const [annTitleAr, setAnnTitleAr] = useState('');
  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annBodyAr, setAnnBodyAr] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');
  const [annBusy, setAnnBusy] = useState(false);
  const [annConfirmOpen, setAnnConfirmOpen] = useState(false);

  const auditCursor = auditCursors[auditCursors.length - 1] ?? null;

  const downloadExport = useCallback(
    async (entity: string, paramsObj: Record<string, string | undefined> = {}) => {
      if (exportBusy) return;
      setExportBusy(entity);
      setMsg(null);
      try {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(paramsObj)) {
          if (v && v.trim()) params.set(k, v.trim());
        }
        const qs = params.toString();
        const res = await apiResponse(`/admin/ops/exports/${entity}${qs ? `?${qs}` : ''}`, {
          retryOnAuth: true,
          headers: { Accept: 'text/csv' },
        });
        if (!res.ok) throw new Error('EXPORT_FAILED');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `fayq-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch {
        setMsg({
          kind: 'error',
          text: ar ? 'تعذّر تصدير ملف CSV حاليًا.' : 'Could not export CSV right now.',
        });
      } finally {
        setExportBusy(null);
      }
    },
    [ar, exportBusy],
  );

  const loadAudit = useCallback(
    async (filterValue: string, cursorValue: string | null = null) => {
      if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
      const reqId = ++auditRequestSeq.current;
      setAuditBusy(true);
      setMsg(null);
      try {
        const params = new URLSearchParams({ limit: '40' });
        const normalized = normalizeAuditQuery(filterValue);
        if (normalized) params.set('action', normalized);
        if (auditEntityType) params.set('entityType', auditEntityType);
        if (auditFrom) params.set('from', auditFrom);
        if (auditTo) params.set('to', auditTo);
        if (cursorValue) params.set('cursor', cursorValue);
        const res = await apiFetch<{ data: { events: AuditRow[]; nextCursor?: string | null } }>(
          `/admin/ops/audit-logs?${params.toString()}`,
          { retryOnAuth: true },
        );
        if (reqId !== auditRequestSeq.current) return;
        setAuditEvents(res.data.events);
        setAuditNextCursor(res.data.nextCursor ?? null);
        setAuditLoaded(true);
      } catch {
        if (reqId !== auditRequestSeq.current) return;
        setMsg({
          kind: 'error',
          text: ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.',
        });
      } finally {
        if (reqId === auditRequestSeq.current) {
          setAuditBusy(false);
        }
      }
    },
    [ar, auditEntityType, auditFrom, auditTo, status, user?.role],
  );

  const loadTab = useCallback(
    async (target: OpsSection) => {
      if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
      if (target === 'audit') {
        await loadAudit(appliedAuditFilter, auditCursor);
        return;
      }
      setLoading(true);
      setMsg(null);
      try {
        if (target === 'analytics') {
          const params = new URLSearchParams();
          if (analyticsFrom) params.set('from', analyticsFrom);
          if (analyticsTo) params.set('to', analyticsTo);
          const qs = params.toString();
          const res = await apiFetch<{ data: AnalyticsPayload }>(
            `/admin/ops/analytics${qs ? `?${qs}` : ''}`,
            { retryOnAuth: true },
          );
          setAnalytics(res.data);
        } else if (target === 'coupons') {
          const params = new URLSearchParams({
            page: String(couponPage),
            pageSize: String(couponPageSize),
          });
          if (couponSearch.trim()) params.set('q', couponSearch.trim());
          if (couponActiveFilter !== 'all') params.set('active', couponActiveFilter);
          if (couponTypeFilter) params.set('discountType', couponTypeFilter);
          const res = await apiFetch<{ data: { coupons: CouponRow[]; pagination?: PageInfo } }>(
            `/admin/ops/coupons?${params.toString()}`,
            { retryOnAuth: true },
          );
          setCoupons(res.data.coupons);
          if (res.data.pagination) {
            setCouponPagination(res.data.pagination);
            setCouponPage(res.data.pagination.page);
          } else {
            setCouponPagination({ page: 1, pageSize: couponPageSize, total: res.data.coupons.length });
          }
        } else if (target === 'announcements' && courses.length === 0) {
          const res = await apiFetch<{ data: { courses: CourseOption[] } }>(
            '/admin/catalog/courses?page=1&pageSize=100',
            { retryOnAuth: true },
          );
          setCourses(res.data.courses ?? []);
        }
      } catch {
        setMsg({
          kind: 'error',
          text: ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.',
        });
      } finally {
        setLoading(false);
      }
    },
    [
      analyticsFrom,
      analyticsTo,
      appliedAuditFilter,
      ar,
      auditCursor,
      couponActiveFilter,
      couponPage,
      couponPageSize,
      couponSearch,
      couponTypeFilter,
      courses.length,
      loadAudit,
      status,
      user?.role,
    ],
  );

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

  function submitAuditSearch(event: FormEvent): void {
    event.preventDefault();
    const trimmed = auditQuery.trim();
    setAuditCursors([null]);
    if (trimmed === appliedAuditFilter) {
      void loadAudit(trimmed, null);
      return;
    }
    setAppliedAuditFilter(trimmed);
  }

  function selectAuditQuickFilter(value: string): void {
    setAuditQuery('');
    setAuditCursors([null]);
    if (value === appliedAuditFilter) {
      void loadAudit(value, null);
      return;
    }
    setAppliedAuditFilter(value);
  }

  async function saveCouponEdit(): Promise<void> {
    if (!editingCoupon || editBusy) return;
    setEditBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${editingCoupon.id}`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: {
          active: editActive,
          maxRedemptions: editMaxUses.trim() ? Number(editMaxUses) : null,
          expiresAt: editExpiresAt ? `${editExpiresAt}T23:59:59Z` : null,
        },
      });
      setEditingCoupon(null);
      setMsg({ kind: 'success', text: ar ? 'تم تحديث بيانات الكوبون.' : 'Coupon updated.' });
      await loadTab('coupons');
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذّر تحديث الكوبون.' : 'Failed to update coupon.',
      });
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDeleteCoupon(): Promise<void> {
    if (!deletingCoupon) return;
    const target = deletingCoupon;
    setDeletingCoupon(null);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${target.id}`, {
        method: 'DELETE',
        retryOnAuth: true,
      });
      setMsg({ kind: 'success', text: ar ? `تم حذف الكوبون ${target.code}.` : `Coupon ${target.code} deleted.` });
      await loadTab('coupons');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'COUPON_HAS_REDEMPTIONS') {
        setMsg({
          kind: 'error',
          text: ar
            ? 'لا يمكن حذف كوبون تم استخدامه سابقًا. يمكنك تعطيله بدلًا من حذفه.'
            : 'Cannot delete a coupon that has already been redeemed. Disable it instead.',
        });
      } else {
        setMsg({
          kind: 'error',
          text: err instanceof ApiError ? err.message : ar ? 'تعذّر حذف الكوبون.' : 'Failed to delete coupon.',
        });
      }
    }
  }

  async function openCouponRedemptions(row: CouponRow): Promise<void> {
    setRedemptionsCoupon(row);
    setRedemptionsRows([]);
    setRedemptionsLoading(true);
    try {
      const res = await apiFetch<{
        data: {
          redemptions: Array<{
            id: string;
            studentName: string;
            studentEmail: string;
            discountPiastres: number;
            createdAt: string;
          }>;
        };
      }>(`/admin/ops/coupons/${row.id}/redemptions?page=1&pageSize=50`, { retryOnAuth: true });
      setRedemptionsRows(res.data.redemptions ?? []);
    } catch {
      setRedemptionsRows([]);
    } finally {
      setRedemptionsLoading(false);
    }
  }

  async function createCoupon(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (couponBusy) return;
    setCouponBusy(true);
    setMsg(null);
    try {
      const numeric = Number(discountInput);
      const discountValue =
        discountType === 'PERCENT' ? Math.round(numeric) : Math.round(numeric * 100);
      await apiFetch('/admin/ops/coupons', {
        method: 'POST',
        retryOnAuth: true,
        body: {
          code: code.trim().toUpperCase(),
          discountType,
          discountValue,
          maxRedemptions: maxUses.trim() ? Number(maxUses) : null,
          expiresAt: expiresAt ? `${expiresAt}T23:59:59Z` : null,
        },
      });
      setCode('');
      setMaxUses('');
      setExpiresAt('');
      setMsg({ kind: 'success', text: ar ? 'تم إنشاء كوبون الخصم بنجاح.' : 'Coupon created.' });
      await loadTab('coupons');
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذر إنشاء الكوبون.' : 'Failed to create coupon.',
      });
    } finally {
      setCouponBusy(false);
    }
  }

  async function toggleCoupon(row: CouponRow): Promise<void> {
    if (togglingCouponId) return;
    setTogglingCouponId(row.id);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${row.id}`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: { active: !row.active },
      });
      setCoupons((prev) => prev.map((c) => (c.id === row.id ? { ...c, active: !row.active } : c)));
      setMsg({
        kind: 'success',
        text: !row.active
          ? ar ? `تم تفعيل الكوبون ${row.code}.` : `Coupon ${row.code} enabled.`
          : ar ? `تم تعطيل الكوبون ${row.code}.` : `Coupon ${row.code} disabled.`,
      });
    } catch {
      setMsg({ kind: 'error', text: ar ? 'تعذر تحديث حالة الكوبون.' : 'Could not update coupon.' });
    } finally {
      setTogglingCouponId(null);
    }
  }

  function requestAnnouncementConfirm(event: FormEvent): void {
    event.preventDefault();
    if (annBusy) return;
    if (!annTitleAr.trim() || !annTitleEn.trim() || !annBodyAr.trim() || !annBodyEn.trim()) {
      setMsg({
        kind: 'error',
        text: ar
          ? 'يرجى إدخال عنوان ونص الإعلان باللغتين العربية والإنجليزية.'
          : 'Please enter the announcement title and message body in both Arabic and English.',
      });
      return;
    }
    setMsg(null);
    setAnnConfirmOpen(true);
  }

  async function sendAnnouncement(): Promise<void> {
    if (annBusy) return;
    setAnnConfirmOpen(false);
    setAnnBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ data: { sentCount: number } }>('/admin/ops/announcements', {
        method: 'POST',
        retryOnAuth: true,
        body: {
          audience: annAudience,
          courseId: annAudience === 'COURSE' ? annCourseId : null,
          titleAr: annTitleAr.trim(),
          titleEn: annTitleEn.trim(),
          bodyAr: annBodyAr.trim(),
          bodyEn: annBodyEn.trim(),
        },
      });
      setAnnTitleAr('');
      setAnnTitleEn('');
      setAnnBodyAr('');
      setAnnBodyEn('');
      setMsg({
        kind: 'success',
        text: ar
          ? `تم إرسال الإعلان لـ ${res.data.sentCount} طالب بنجاح.`
          : `Announcement sent to ${res.data.sentCount} students.`,
      });
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذر إرسال الإعلان.' : 'Failed to send announcement.',
      });
    } finally {
      setAnnBusy(false);
    }
  }

  return (
    <main id="main">
      <Container>
        <section
          data-testid={`admin-ops-page-${section}`}
          className="space-y-5 py-6 text-start md:py-8"
        >
          <header className="border-b border-border/70 pb-4">
            <h1 className="page-title text-ink">{ar ? meta.titleAr : meta.titleEn}</h1>
            <p className="mt-1.5 text-sm text-muted sm:text-base">
              {ar ? meta.descAr : meta.descEn}
            </p>
          </header>

          {user?.role !== 'ADMIN' ? (
            <div className="max-w-2xl">
              <Notice kind="error" inline>
                <span className="block">
                  {ar
                    ? 'هذه الصفحة متاحة لحسابات الإدارة فقط.'
                    : 'This section is available to administrator accounts only.'}
                </span>
                <a
                  href="#/dashboard"
                  className="mt-1 inline-flex font-bold underline underline-offset-2"
                >
                  {ar ? 'العودة إلى لوحة حسابي' : 'Back to my dashboard'}
                </a>
              </Notice>
            </div>
          ) : (
            <>
              {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
              {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}

      {tab === 'analytics' && analytics ? (() => {
        const totalApprovedCount =
          analytics.totalApprovedCount ??
          analytics.monthlyRevenue.reduce((sum, m) => sum + m.count, 0);
        const currentMonth =
          analytics.currentMonthPiastres ??
          analytics.monthlyRevenue[analytics.monthlyRevenue.length - 1]?.totalPiastres ??
          0;
        const previousMonth =
          analytics.previousMonthPiastres ??
          analytics.monthlyRevenue[analytics.monthlyRevenue.length - 2]?.totalPiastres ??
          0;
        const avgTicket =
          totalApprovedCount > 0
            ? Math.round(analytics.totalRevenue6MonthsPiastres / totalApprovedCount)
            : 0;
        const pendingRecharges = analytics.pendingRechargesCount ?? 0;
        const totalSubs =
          analytics.totalActiveSubscriptions ??
          analytics.topCourses.reduce((sum, c) => sum + c.activeStudents, 0);
        const momDeltaPct =
          previousMonth > 0
            ? Math.round(((currentMonth - previousMonth) / previousMonth) * 100)
            : currentMonth > 0
              ? 100
              : 0;
        const channels = analytics.channelTotals ?? {
          instapayPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.instapayPiastres, 0),
          instapayCount: 0,
          mobileWalletPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.mobileWalletPiastres, 0),
          mobileWalletCount: 0,
          bankPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.bankPiastres, 0),
          bankCount: 0,
        };
        const channelRows = [
          {
            key: 'instapay',
            label: ar ? 'إنستاباي (InstaPay)' : 'InstaPay',
            piastres: channels.instapayPiastres,
            count: channels.instapayCount,
            barClass: 'bg-primary',
          },
          {
            key: 'wallet',
            label: ar ? 'فودافون كاش / محافظ إلكترونية' : 'Mobile Wallets',
            piastres: channels.mobileWalletPiastres,
            count: channels.mobileWalletCount,
            barClass: 'bg-emerald-500',
          },
          {
            key: 'bank',
            label: ar ? 'تحويل بنكي' : 'Bank Transfer',
            piastres: channels.bankPiastres,
            count: channels.bankCount,
            barClass: 'bg-amber-500',
          },
        ];
        const maxMonth = Math.max(1, ...analytics.monthlyRevenue.map((m) => m.totalPiastres));
        const maxCourseStudents = Math.max(1, ...analytics.topCourses.map((c) => c.activeStudents));

        return (
          <div className="space-y-4">
            {/* Date range + CSV exports toolbar */}
            <Card className="rounded-2xl border-border bg-surface !p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap items-end gap-3">
                  <Field id="analytics-from" label={ar ? 'من تاريخ' : 'From'} className="!mb-0">
                    <FayqDatePicker id="analytics-from" value={analyticsFrom} onChange={setAnalyticsFrom} />
                  </Field>
                  <Field id="analytics-to" label={ar ? 'إلى تاريخ' : 'To'} className="!mb-0">
                    <FayqDatePicker id="analytics-to" value={analyticsTo} onChange={setAnalyticsTo} />
                  </Field>
                  {(analyticsFrom || analyticsTo) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setAnalyticsFrom('');
                        setAnalyticsTo('');
                      }}
                    >
                      {ar ? 'إعادة ضبط' : 'Reset'}
                    </Button>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={exportBusy !== null}
                    onClick={() => void downloadExport('purchases', { from: analyticsFrom, to: analyticsTo })}
                  >
                    {ar ? 'تصدير المشتريات CSV' : 'Purchases CSV'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={exportBusy !== null}
                    onClick={() => void downloadExport('subscriptions', { from: analyticsFrom, to: analyticsTo })}
                  >
                    {ar ? 'تصدير الاشتراكات CSV' : 'Subscriptions CSV'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={exportBusy !== null}
                    onClick={() => void downloadExport('course-rosters')}
                  >
                    {ar ? 'تصدير كشوف الكورسات CSV' : 'Course rosters CSV'}
                  </Button>
                </div>
              </div>
            </Card>

            {/* KPI Summary Row */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {analytics.range
                    ? ar
                      ? (
                        <>
                          إجمالي الإيرادات (
                          <bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>
                          )
                        </>
                      )
                      : (
                        <>
                          Revenue (
                          <bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>
                          )
                        </>
                      )
                    : ar ? 'إجمالي الإيرادات (6 شهور)' : '6-month revenue'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-primary-strong">
                  {formatEgp(analytics.totalRevenue6MonthsPiastres, lang)}
                </p>
                <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
                  {ar ? `${groupedCount(totalApprovedCount, ar)} عملية شحن معتمدة` : `${groupedCount(totalApprovedCount, ar)} approved recharges`}
                </p>
              </Card>

              <Card className="rounded-2xl border-border bg-surface !p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-muted">
                    {ar ? 'إيرادات الشهر الحالي' : 'This month'}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      momDeltaPct > 0
                        ? 'bg-success-bg text-success-fg'
                        : momDeltaPct < 0
                          ? 'bg-error-bg text-error-fg'
                          : 'bg-field text-muted'
                    }`}
                  >
                    {momDeltaPct > 0 ? `+${momDeltaPct}%` : momDeltaPct < 0 ? `${momDeltaPct}%` : '0%'}
                  </span>
                </div>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {formatEgp(currentMonth, lang)}
                </p>
                <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
                  {ar
                    ? `الشهر السابق: ${formatEgp(previousMonth, lang)}`
                    : `Last month: ${formatEgp(previousMonth, lang)}`}
                </p>
              </Card>

              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {ar ? 'متوسط قيمة الشحن' : 'Average recharge'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {formatEgp(avgTicket, lang)}
                </p>
                <div className="mt-1 text-xs">
                  {pendingRecharges > 0 ? (
                    <a
                      href="#/admin/recharge"
                      className="inline-flex items-center gap-1.5 whitespace-nowrap font-bold text-primary-strong underline-offset-2 hover:underline"
                    >
                      <span>
                        {ar
                          ? `مراجعة ${groupedCount(pendingRecharges, ar)} طلب شحن معلق`
                          : `Review ${groupedCount(pendingRecharges, ar)} pending recharges`}
                      </span>
                      <IconArrowEnd size={13} />
                    </a>
                  ) : (
                    <span className="font-semibold tabular-nums text-muted">
                      {ar ? 'قيد المراجعة: ' : 'Pending review: '}
                      <span dir="ltr" className="inline-block">{groupedCount(0, ar)}</span>
                    </span>
                  )}
                </div>
              </Card>

              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {ar ? 'الطلاب النشطون (7 أيام)' : 'Weekly active learners'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {groupedCount(analytics.weeklyActiveLearners, ar)}
                </p>
                <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
                  {ar ? 'إجمالي الاشتراكات النشطة: ' : 'Active subscriptions: '}
                  <span dir="ltr" className="inline-block">{groupedCount(totalSubs, ar)}</span>
                </p>
              </Card>
            </div>

            {/* Extra KPIs: Students, Completion & Pass Rates */}
            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {ar ? 'إجمالي الطلاب المسجلين' : 'Total students'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {groupedCount(analytics.totalStudents ?? 0, ar)}
                </p>
                <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
                  {ar
                    ? `جدد خلال الفترة: ${groupedCount(analytics.newStudentsInRange ?? 0, ar)}`
                    : `New in range: ${groupedCount(analytics.newStudentsInRange ?? 0, ar)}`}
                </p>
              </Card>
              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {ar ? 'معدل إكمال الدروس' : 'Lesson completion rate'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {analytics.lessonCompletionRate === null || analytics.lessonCompletionRate === undefined
                    ? '—'
                    : `${analytics.lessonCompletionRate}%`}
                </p>
              </Card>
              <Card className="rounded-2xl border-border bg-surface !p-4">
                <p className="text-xs font-bold text-muted">
                  {ar ? 'نسبة النجاح في التقييمات' : 'Assessment pass rate'}
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
                  {analytics.assessmentPassRate === null || analytics.assessmentPassRate === undefined
                    ? '—'
                    : `${analytics.assessmentPassRate}%`}
                </p>
              </Card>
            </div>

            {/* 6-Month Vertical Revenue Bar Chart */}
            <Card className="rounded-2xl border-border bg-surface !p-5">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-ink">
                    {ar ? 'تطور الإيرادات الشهرية' : 'Monthly revenue trend'}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    {ar ? 'مقارنة آخر 6 شهور بالجنيه المصري وعدد عمليات الشحن المعتمدة' : 'Last 6 months approved EGP revenue and recharge count'}
                  </p>
                  {totalApprovedCount === 0 ? (
                    <p className="mt-1.5 text-xs font-semibold text-muted">
                      {ar ? 'لا توجد عمليات شحن معتمدة خلال آخر 6 شهور.' : 'No approved recharges in the last 6 months.'}
                    </p>
                  ) : null}
                </div>
              </div>
              <ul className="space-y-2.5 sm:hidden">
                {analytics.monthlyRevenue.map((m, idx) => {
                  const isCurrent = idx === analytics.monthlyRevenue.length - 1;
                  const pct = m.totalPiastres > 0 ? Math.max(4, Math.round((m.totalPiastres / maxMonth) * 100)) : 0;
                  return (
                    <li key={m.month} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className={`font-bold ${isCurrent ? 'text-primary-strong' : 'text-ink'}`}>
                          {formatMonthLabel(m.month, ar)}
                        </span>
                        <span className="tabular-nums text-muted">
                          <span className="font-bold text-ink">
                            {m.totalPiastres > 0 ? formatEgp(m.totalPiastres, lang) : '0'}
                          </span>
                          {' · '}
                          {ar ? `${groupedCount(m.count, ar)} عملية` : `${groupedCount(m.count, ar)} tx`}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-field">
                        <div
                          className={`h-full rounded-full ${isCurrent ? 'bg-primary-strong' : 'bg-primary/70'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden grid-cols-6 items-end gap-2 pt-2 sm:grid sm:gap-4" style={{ minHeight: 200 }}>
                {analytics.monthlyRevenue.map((m, idx) => {
                  const isCurrent = idx === analytics.monthlyRevenue.length - 1;
                  const pct = m.totalPiastres > 0 ? Math.max(8, Math.round((m.totalPiastres / maxMonth) * 100)) : 2;
                  return (
                    <div key={m.month} className="flex flex-col items-center gap-2 text-center">
                      <span className="whitespace-nowrap text-[11px] font-bold tabular-nums text-ink sm:text-xs">
                        <span className="sm:hidden">{m.totalPiastres > 0 ? compactEgp(m.totalPiastres, ar) : '0'}</span>
                        <span className="hidden sm:inline">{m.totalPiastres > 0 ? formatEgp(m.totalPiastres, lang) : '0'}</span>
                      </span>
                      <div className="flex h-36 w-full max-w-[56px] items-end justify-center rounded-xl bg-field/80 p-1">
                        <div
                          className={`w-full rounded-lg transition-all ${
                            isCurrent ? 'bg-primary-strong' : 'bg-primary/70'
                          }`}
                          style={{ height: `${pct}%` }}
                          title={`${formatMonthLabel(m.month, ar)}: ${formatEgp(m.totalPiastres, lang)} (${m.count})`}
                        />
                      </div>
                      <div className="h-9 w-full space-y-0.5 overflow-hidden">
                        <p className={`truncate text-xs font-bold ${isCurrent ? 'text-primary-strong' : 'text-ink'}`}>
                          {formatMonthLabel(m.month, ar)}
                        </p>
                        <p className="truncate text-[11px] tabular-nums text-muted">
                          {ar ? `${groupedCount(m.count, ar)} عملية` : `${groupedCount(m.count, ar)} tx`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Bottom 2-Column Breakdown: Channels + Top Courses */}
            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
              <Card className="min-w-0 rounded-2xl border-border bg-surface !p-5">
                <h2 className="text-base font-extrabold text-ink">
                  {ar ? 'توزيع الإيرادات حسب وسيلة الدفع' : 'Revenue by payment channel'}
                </h2>
                <div className="mt-4 space-y-3.5">
                  {channelRows.map((ch) => {
                    const share =
                      analytics.totalRevenue6MonthsPiastres > 0
                        ? Math.round((ch.piastres / analytics.totalRevenue6MonthsPiastres) * 100)
                        : 0;
                    return (
                      <div key={ch.key} className="min-w-0 space-y-1.5">
                        <div className="flex min-w-0 flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:text-sm">
                          <span className="min-w-0 font-bold text-ink">{ch.label}</span>
                          <span className="shrink-0 font-extrabold tabular-nums text-ink">
                            {formatEgp(ch.piastres, lang)}{' '}
                            <span className="font-semibold text-muted">({share}%)</span>
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-field">
                          <div
                            className={`h-full rounded-full ${ch.barClass}`}
                            style={{ width: `${share}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card className="min-w-0 rounded-2xl border-border bg-surface !p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-ink">
                    {ar ? 'أكثر الكورسات اشتراكًا' : 'Top courses by active students'}
                  </h2>
                  <a
                    href="#/admin/catalog"
                    className="text-xs font-bold text-primary-strong hover:underline"
                  >
                    {ar ? 'إدارة الكورسات' : 'Manage courses'}
                  </a>
                </div>
                {analytics.topCourses.length === 0 ? (
                  <p className="mt-4 text-sm text-muted">
                    {ar ? 'لا توجد اشتراكات نشطة حاليًا.' : 'No active enrollments yet.'}
                  </p>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {analytics.topCourses.map((c, idx) => {
                      const pct = Math.round((c.activeStudents / maxCourseStudents) * 100);
                      return (
                        <li key={c.courseId} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-field text-xs font-extrabold tabular-nums text-muted">
                                {idx + 1}
                              </span>
                              <span className="line-clamp-2 font-bold text-ink sm:truncate">
                                {ar ? c.titleAr : c.titleEn}
                              </span>
                            </div>
                            <span className="shrink-0 rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-admin">
                              {groupedCount(c.activeStudents, ar)} {ar ? 'طالب' : 'students'}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-field">
                            <div
                              className="h-full rounded-full bg-primary/80"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </div>
            <div className="mt-8">
              <AtRiskRadarPanel />
            </div>
          </div>
        );
      })() : null}

      {tab === 'coupons' ? (
        <div className="space-y-4">
          <Card className="rounded-2xl border-border bg-surface !p-5">
            <h2 className="mb-3 text-base font-extrabold text-ink">
              {ar ? 'إنشاء كوبون خصم جديد' : 'Create new promo coupon'}
            </h2>
            <form onSubmit={(e) => void createCoupon(e)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field id="coupon-code" label={ar ? 'كود الخصم' : 'Code'} className="!mb-0">
                <input
                  id="coupon-code"
                  required
                  dir="ltr"
                  placeholder="FAYQ20"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className={textInputClassName(false, 'font-mono uppercase')}
                />
              </Field>
              <Field id="coupon-type" label={ar ? 'نوع الكود' : 'Type'} className="!mb-0">
                <FayqSelect
                  id="coupon-type"
                  value={discountType}
                  onChange={(val) =>
                    setDiscountType(val as 'PERCENT' | 'FIXED_PIASTRES' | 'WALLET_CREDIT_PIASTRES')
                  }
                  options={[
                    { value: 'PERCENT', label: ar ? 'نسبة مئوية (%)' : 'Percentage (%)' },
                    { value: 'FIXED_PIASTRES', label: ar ? 'مبلغ ثابت (ج.م)' : 'Fixed amount (EGP)' },
                    {
                      value: 'WALLET_CREDIT_PIASTRES',
                      label: ar ? 'شحن محفظة (ج.م)' : 'Wallet credit (EGP)',
                    },
                  ]}
                />
              </Field>
              <Field
                id="coupon-value"
                label={discountType === 'PERCENT' ? (ar ? 'النسبة (%)' : 'Percent (%)') : (ar ? 'القيمة (ج.م)' : 'Amount (EGP)')}
                className="!mb-0"
              >
                <input
                  id="coupon-value"
                  type="number"
                  min={1}
                  max={discountType === 'PERCENT' ? 100 : 10000}
                  required
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className={textInputClassName(false, 'tabular-nums')}
                />
              </Field>
              <Field id="coupon-max" label={ar ? 'حد الاستخدام (اختياري)' : 'Max uses (optional)'} className="!mb-0">
                <input
                  id="coupon-max"
                  type="number"
                  min={1}
                  placeholder={ar ? 'غير محدود' : 'Unlimited'}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  className={textInputClassName(false, 'tabular-nums')}
                />
              </Field>
              <Field id="coupon-exp" label={ar ? 'تاريخ الانتهاء (اختياري)' : 'Expires (optional)'} className="!mb-0">
                <FayqDatePicker
                  id="coupon-exp"
                  value={expiresAt}
                  onChange={setExpiresAt}
                />
              </Field>
              <div className="sm:col-span-2 lg:col-span-3">
                <Button type="submit" variant="admin" size="sm" disabled={couponBusy}>
                  {couponBusy ? (ar ? 'جاري الحفظ…' : 'Saving…') : ar ? 'إنشاء الكوبون' : 'Create coupon'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="rounded-2xl border-border bg-surface !p-5">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <h3 className="text-base font-extrabold text-ink">
                {ar ? 'الكوبونات الحالية' : 'Existing coupons'}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label={ar ? 'بحث بالكود' : 'Search code'}
                  placeholder={ar ? 'ابحث بالكود…' : 'Search code…'}
                  value={couponSearch}
                  onChange={(e) => {
                    setCouponSearch(e.target.value.toUpperCase());
                    setCouponPage(1);
                  }}
                  className={`${textInputClassName(false, 'font-mono uppercase')} w-40`}
                />
                <FayqSelect
                  ariaLabel={ar ? 'الحالة' : 'Status'}
                  value={couponActiveFilter}
                  onChange={(val) => {
                    setCouponActiveFilter(val as 'all' | 'true' | 'false');
                    setCouponPage(1);
                  }}
                  options={[
                    { value: 'all', label: ar ? 'الكل' : 'All' },
                    { value: 'true', label: ar ? 'نشط' : 'Active' },
                    { value: 'false', label: ar ? 'معطّل' : 'Disabled' },
                  ]}
                />
                <FayqSelect
                  ariaLabel={ar ? 'النوع' : 'Type'}
                  value={couponTypeFilter}
                  onChange={(val) => {
                    setCouponTypeFilter(val);
                    setCouponPage(1);
                  }}
                  options={[
                    { value: '', label: ar ? 'كل الأنواع' : 'All types' },
                    { value: 'PERCENT', label: ar ? 'نسبة' : 'Percent' },
                    { value: 'FIXED_PIASTRES', label: ar ? 'مبلغ ثابت' : 'Fixed' },
                    { value: 'WALLET_CREDIT_PIASTRES', label: ar ? 'شحن محفظة' : 'Wallet credit' },
                  ]}
                />
              </div>
            </div>
            {coupons.length === 0 ? (
              <p className="text-sm text-muted">{ar ? 'لا توجد كوبونات مطابقة.' : 'No matching coupons.'}</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {coupons.map((c) => {
                  const exhausted = c.maxRedemptions !== null && c.redeemedCount >= c.maxRedemptions;
                  const status = exhausted
                    ? {
                        label: ar ? 'انتهى الحد' : 'Limit reached',
                        cls: 'border-pending-fg/40 bg-pending-bg text-pending-fg',
                      }
                    : c.active
                      ? {
                          label: ar ? 'نشط' : 'Active',
                          cls: 'border-success-fg/40 bg-success-bg text-success-fg',
                        }
                      : {
                          label: ar ? 'معطّل' : 'Disabled',
                          cls: 'border-border bg-field text-muted',
                        };
                  return (
                    <li
                      key={c.id}
                      className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-mono text-base font-extrabold text-ink">
                            <span dir="ltr" className="inline-block">{c.code}</span>
                          </p>
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${status.cls}`}>
                            {status.label}
                          </span>
                        </div>
                        <p className="text-xs text-muted tabular-nums">
                          {c.discountType === 'PERCENT'
                            ? `${c.discountValue}%`
                            : c.discountType === 'WALLET_CREDIT_PIASTRES'
                              ? `${ar ? 'شحن محفظة:' : 'Wallet credit:'} ${formatEgp(c.discountValue, lang)}`
                              : formatEgp(c.discountValue, lang)}{' '}
                          · {ar ? 'مستخدم:' : 'Used:'} {groupedCount(c.redeemedCount, ar)}
                          {c.maxRedemptions ? `/${groupedCount(c.maxRedemptions, ar)}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void openCouponRedemptions(c)}
                        >
                          {ar ? 'الاستخدامات' : 'Redemptions'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditingCoupon(c);
                            setEditActive(c.active);
                            setEditMaxUses(c.maxRedemptions !== null ? String(c.maxRedemptions) : '');
                            setEditExpiresAt(c.expiresAt ? c.expiresAt.slice(0, 10) : '');
                          }}
                        >
                          {ar ? 'تعديل' : 'Edit'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={togglingCouponId === c.id}
                          onClick={() => void toggleCoupon(c)}
                        >
                          {togglingCouponId === c.id
                            ? ar ? 'جاري التحديث…' : 'Updating…'
                            : c.active ? (ar ? 'تعطيل' : 'Disable') : ar ? 'تفعيل' : 'Enable'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setDeletingCoupon(c)}
                        >
                          {ar ? 'حذف' : 'Delete'}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {couponPagination.total > couponPagination.pageSize ? (
              <div className="mt-4">
                <Pagination
                  {...couponPagination}
                  id="admin-coupons"
                  disabled={loading}
                  onPage={setCouponPage}
                  onSize={(size) => {
                    setCouponPageSize(size);
                    setCouponPage(1);
                  }}
                />
              </div>
            ) : null}
          </Card>

          <Dialog
            open={editingCoupon !== null}
            title={ar ? `تعديل الكوبون ${editingCoupon?.code ?? ''}` : `Edit coupon ${editingCoupon?.code ?? ''}`}
            onClose={() => setEditingCoupon(null)}
          >
            <div className="space-y-3 text-start">
              <Field id="edit-coupon-max" label={ar ? 'الحد الأقصى للاستخدام (فارغ = غير محدود)' : 'Max redemptions (blank = unlimited)'}>
                <input
                  id="edit-coupon-max"
                  type="number"
                  min={editingCoupon ? Math.max(1, editingCoupon.redeemedCount) : 1}
                  value={editMaxUses}
                  onChange={(e) => setEditMaxUses(e.target.value)}
                  className={textInputClassName(false, 'tabular-nums')}
                />
              </Field>
              <Field id="edit-coupon-exp" label={ar ? 'تاريخ الانتهاء' : 'Expiry date'}>
                <FayqDatePicker id="edit-coupon-exp" value={editExpiresAt} onChange={setEditExpiresAt} />
              </Field>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                <span>{ar ? 'الكوبون نشط' : 'Active'}</span>
              </label>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="button" size="sm" variant="admin" disabled={editBusy} onClick={() => void saveCouponEdit()}>
                  {editBusy ? (ar ? 'جاري الحفظ…' : 'Saving…') : ar ? 'حفظ التعديلات' : 'Save changes'}
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => setEditingCoupon(null)}>
                  {ar ? 'إلغاء' : 'Cancel'}
                </Button>
              </div>
            </div>
          </Dialog>

          <Dialog
            open={redemptionsCoupon !== null}
            title={ar ? `استخدامات الكوبون ${redemptionsCoupon?.code ?? ''}` : `Redemptions for ${redemptionsCoupon?.code ?? ''}`}
            onClose={() => setRedemptionsCoupon(null)}
          >
            <div className="space-y-3 text-start">
              {redemptionsLoading ? (
                <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
              ) : redemptionsRows.length === 0 ? (
                <p className="text-sm text-muted">{ar ? 'لا توجد استخدامات مسجّلة.' : 'No redemptions yet.'}</p>
              ) : (
                <ul className="max-h-72 divide-y divide-border/70 overflow-y-auto text-sm">
                  {redemptionsRows.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-ink">{r.studentName}</p>
                        <p dir="ltr" className="truncate font-mono text-xs text-muted">{r.studentEmail}</p>
                      </div>
                      <div className="shrink-0 text-end tabular-nums">
                        <p className="font-bold text-primary-strong">{formatEgp(r.discountPiastres, lang)}</p>
                        <p className="text-[11px] text-muted">{formatAuditTime(r.createdAt, ar)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" size="sm" variant="secondary" onClick={() => setRedemptionsCoupon(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </Button>
            </div>
          </Dialog>

          <ConfirmDialog
            open={deletingCoupon !== null}
            title={ar ? 'حذف الكوبون' : 'Delete coupon'}
            body={
              ar
                ? `هل تريد حذف الكوبون ${deletingCoupon?.code ?? ''} نهائيًا؟ (الكوبونات المستخدمة لا يمكن حذفها)`
                : `Permanently delete coupon ${deletingCoupon?.code ?? ''}? (Redeemed coupons cannot be deleted.)`
            }
            confirmLabel={ar ? 'حذف' : 'Delete'}
            cancelLabel={ar ? 'إلغاء' : 'Cancel'}
            onConfirm={() => void confirmDeleteCoupon()}
            onCancel={() => setDeletingCoupon(null)}
          />
        </div>
      ) : null}

      {tab === 'announcements' ? (
        <Card className="mx-auto max-w-3xl rounded-2xl border-border bg-surface !p-5">
          <h2 className="mb-3 text-base font-extrabold text-ink">
            {ar ? 'تفاصيل الإعلان' : 'Announcement details'}
          </h2>
          <form onSubmit={requestAnnouncementConfirm} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="ann-audience" label={ar ? 'الجمهور المستهدف' : 'Target audience'} className="!mb-0">
                <FayqSelect
                  id="ann-audience"
                  value={annAudience}
                  onChange={(val) =>
                    setAnnAudience(
                      val as 'ALL' | 'FIRST_SECONDARY' | 'SECOND_SECONDARY' | 'COURSE',
                    )
                  }
                  options={[
                    { value: 'ALL', label: ar ? 'كل الطلاب' : 'All students' },
                    { value: 'FIRST_SECONDARY', label: ar ? 'الصف الأول الثانوي فقط' : '1st Secondary only' },
                    { value: 'SECOND_SECONDARY', label: ar ? 'الصف الثاني الثانوي فقط' : '2nd Secondary only' },
                    { value: 'COURSE', label: ar ? 'المشتركون في كورس محدد' : 'Enrolled in a specific course' },
                  ]}
                />
              </Field>
              {annAudience === 'COURSE' ? (
                <Field id="ann-course" label={ar ? 'الكورس *' : 'Course *'} className="!mb-0">
                  <FayqSelect
                    id="ann-course"
                    required
                    value={annCourseId}
                    onChange={setAnnCourseId}
                    options={[
                      { value: '', label: ar ? 'اختر…' : 'Choose…' },
                      ...courses.map((c) => ({
                        value: c.id,
                        label: ar ? c.titleAr : c.titleEn,
                      })),
                    ]}
                  />
                </Field>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="ann-title-ar" label={ar ? 'عنوان الإعلان (عربي) *' : 'Title (Arabic) *'} className="!mb-0">
                <input
                  id="ann-title-ar"
                  dir="rtl"
                  required
                  value={annTitleAr}
                  onChange={(e) => setAnnTitleAr(e.target.value)}
                  placeholder="مثال: فتح باب حجز مراجعة ديسمبر"
                  className={textInputClassName(false, 'text-right')}
                />
              </Field>
              <Field id="ann-title-en" label={ar ? 'عنوان الإعلان (إنجليزي) *' : 'Title (English) *'} className="!mb-0">
                <input
                  id="ann-title-en"
                  dir="ltr"
                  required
                  value={annTitleEn}
                  onChange={(e) => setAnnTitleEn(e.target.value)}
                  placeholder="e.g. December revision booking is open"
                  className={textInputClassName(false, 'text-left')}
                />
              </Field>
            </div>
            <Field id="ann-body-ar" label={ar ? 'نص الرسالة (عربي) *' : 'Message body (Arabic) *'} className="!mb-0">
              <textarea
                id="ann-body-ar"
                dir="rtl"
                required
                rows={3}
                value={annBodyAr}
                onChange={(e) => setAnnBodyAr(e.target.value)}
                placeholder="اكتب نص الإعلان بالعربية…"
                className={`${textInputClassName(false, 'text-right')} py-2`}
              />
            </Field>
            <Field id="ann-body-en" label={ar ? 'نص الرسالة (إنجليزي) *' : 'Message body (English) *'} className="!mb-0">
              <textarea
                id="ann-body-en"
                dir="ltr"
                required
                rows={3}
                value={annBodyEn}
                onChange={(e) => setAnnBodyEn(e.target.value)}
                placeholder="Write the English message students will receive…"
                className={`${textInputClassName(false, 'text-left')} py-2`}
              />
            </Field>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <Button type="submit" variant="admin" size="sm" className="w-full sm:w-auto" disabled={annBusy}>
                {annBusy ? (ar ? 'جاري الإرسال…' : 'Sending…') : ar ? 'إرسال الإعلان الآن' : 'Send announcement now'}
              </Button>
              <p className="flex items-start gap-1.5 text-xs font-semibold text-pending-fg sm:items-center">
                <IconInfo size={14} className="mt-0.5 shrink-0 sm:mt-0" />
                {ar
                  ? 'يُرسل الإعلان فورًا بعد التأكيد، ولا توجد مسودة أو إمكانية تراجع.'
                  : 'The announcement is sent immediately after confirmation, with no draft or undo.'}
              </p>
            </div>
          </form>
          <ConfirmDialog
            open={annConfirmOpen}
            title={ar ? 'تأكيد إرسال الإعلان الجماعي' : 'Confirm bulk announcement'}
            body={
              ar
                ? `سيتم إرسال إشعار فوري بعنوان «${annTitleAr.trim()}» إلى ${
                    annAudience === 'ALL'
                      ? 'كل الطلاب المسجلين في المنصة'
                      : annAudience === 'FIRST_SECONDARY'
                        ? 'طلاب الصف الأول الثانوي'
                        : annAudience === 'SECOND_SECONDARY'
                          ? 'طلاب الصف الثاني الثانوي'
                          : 'المشتركين في الكورس المحدد'
                  }. هل تريد المتابعة؟`
                : `This will immediately send "${annTitleEn.trim()}" to ${
                    annAudience === 'ALL'
                      ? 'all registered students'
                      : annAudience === 'FIRST_SECONDARY'
                        ? '1st Secondary students'
                        : annAudience === 'SECOND_SECONDARY'
                          ? '2nd Secondary students'
                          : 'students enrolled in the selected course'
                  }. Continue?`
            }
            confirmLabel={ar ? 'نعم، أرسل الإعلان' : 'Send announcement'}
            cancelLabel={ar ? 'إلغاء' : 'Cancel'}
            onConfirm={() => void sendAnnouncement()}
            onCancel={() => setAnnConfirmOpen(false)}
          />
        </Card>
      ) : null}

      {tab === 'audit' ? (
        <Card className="rounded-2xl border-border bg-surface !p-5">
          <div className="mb-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-ink">
                  {ar ? 'العمليات المسجلة' : 'Recorded events'}
                </h2>
                {auditLoaded ? (
                  <span className="rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
                    {groupedCount(auditEvents.length, ar)}
                  </span>
                ) : null}
              </div>
              <form
                onSubmit={submitAuditSearch}
                className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
              >
                <input
                  type="search"
                  aria-label={ar ? 'تصفية سجل العمليات' : 'Filter audit log'}
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder={ar ? 'ابحث في السجل…' : 'Search the log…'}
                  className={`${textInputClassName(false)} min-w-0 flex-1 sm:w-[200px]`}
                />
                <Button type="submit" size="sm" variant="admin" disabled={auditBusy}>
                  {auditBusy ? (ar ? 'جاري البحث…' : 'Searching…') : ar ? 'بحث' : 'Search'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={exportBusy !== null}
                  onClick={() =>
                    void downloadExport('audit-logs', {
                      action: normalizeAuditQuery(appliedAuditFilter),
                      entityType: auditEntityType,
                      from: auditFrom,
                      to: auditTo,
                    })
                  }
                >
                  {ar ? 'تصدير CSV' : 'Export CSV'}
                </Button>
              </form>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <FayqSelect
                ariaLabel={ar ? 'نوع العنصر' : 'Entity type'}
                value={auditEntityType}
                onChange={(val) => {
                  setAuditEntityType(val);
                  setAuditCursors([null]);
                }}
                options={[
                  { value: '', label: ar ? 'كل العناصر' : 'All entities' },
                  { value: 'User', label: ar ? 'حساب مستخدم' : 'User' },
                  { value: 'AuthSession', label: ar ? 'جلسة' : 'Session' },
                  { value: 'Subscription', label: ar ? 'اشتراك' : 'Subscription' },
                  { value: 'Coupon', label: ar ? 'كوبون' : 'Coupon' },
                  { value: 'RechargeRequest', label: ar ? 'طلب شحن' : 'Recharge' },
                  { value: 'Course', label: ar ? 'كورس' : 'Course' },
                ]}
              />
              <FayqDatePicker
                id="audit-from"
                value={auditFrom}
                onChange={(val) => {
                  setAuditFrom(val);
                  setAuditCursors([null]);
                }}
              />
              <FayqDatePicker
                id="audit-to"
                value={auditTo}
                onChange={(val) => {
                  setAuditTo(val);
                  setAuditCursors([null]);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'تصفية سريعة' : 'Quick filters'}>
              {AUDIT_QUICK_FILTERS.map((item) => {
                const active = normalizeAuditQuery(appliedAuditFilter) === item.value;
                return (
                  <button
                    key={item.value || 'all'}
                    type="button"
                    onClick={() => selectAuditQuickFilter(item.value)}
                    className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-primary-strong bg-primary text-primary-ink'
                        : 'border-border bg-field text-ink hover:border-primary/50 hover:bg-surface'
                    }`}
                  >
                    {ar ? item.ar : item.en}
                  </button>
                );
              })}
            </div>
          </div>

          {!auditLoaded && auditBusy ? (
            <Loading text={ar ? 'جاري تحميل السجل…' : 'Loading audit log…'} />
          ) : auditEvents.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              {ar ? 'لا توجد عمليات مطابقة للتصفية المحددة.' : 'No matching audit events.'}
            </p>
          ) : (
            <>
              <ul className="space-y-2 sm:hidden">
                {auditEvents.map((ev) => {
                  const actionInfo = formatAuditAction(ev.action, ar);
                  const role = ev.actor.role;
                  const roleLabel =
                    role === 'ADMIN'
                      ? ar ? 'إدارة' : 'Admin'
                      : role === 'STUDENT'
                        ? ar ? 'طالب' : 'Student'
                        : role === 'SYSTEM'
                          ? ar ? 'النظام' : 'System'
                          : ar ? 'غير معروف' : 'Unknown';
                  const roleCls =
                    role === 'ADMIN'
                      ? 'bg-admin-selected text-admin'
                      : role === 'SYSTEM'
                        ? 'bg-primary/10 text-primary-strong'
                        : 'bg-field text-muted';
                  return (
                    <li key={ev.id} className="rounded-xl border border-border bg-field/40 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <span
                          title={ev.action}
                          className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${auditBadgeClass(actionInfo.tone)}`}
                        >
                          {actionInfo.label}
                        </span>
                        <span className="text-[11px] tabular-nums text-muted">
                          {formatAuditTime(ev.createdAt, ar)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-semibold text-ink">{ev.actor.displayName}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${roleCls}`}>
                          {roleLabel}
                        </span>
                        <span className="text-muted">· {formatAuditEntity(ev.entityType, ar)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="-mx-2 hidden overflow-x-auto px-2 sm:block">
              <table className="w-full min-w-[600px] text-start text-xs sm:text-sm">
                <thead className="border-b border-border bg-field text-muted">
                  <tr>
                    <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">
                      {ar ? 'العملية' : 'Action'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">
                      {ar ? 'المسؤول' : 'Actor'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">
                      {ar ? 'العنصر' : 'Entity'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">
                      {ar ? 'التوقيت' : 'Time'}
                    </th>
                  </tr>
                </thead>
                <tbody
                  className={`divide-y divide-border/70 transition-opacity ${
                    auditBusy ? 'opacity-60' : 'opacity-100'
                  }`}
                >
                  {auditEvents.map((ev) => {
                    const actionInfo = formatAuditAction(ev.action, ar);
                    const role = ev.actor.role;
                    const roleLabel =
                      role === 'ADMIN'
                        ? ar ? 'إدارة' : 'Admin'
                        : role === 'STUDENT'
                          ? ar ? 'طالب' : 'Student'
                          : role === 'SYSTEM'
                            ? ar ? 'النظام' : 'System'
                            : ar ? 'غير معروف' : 'Unknown';
                    const roleCls =
                      role === 'ADMIN'
                        ? 'bg-admin-selected text-admin'
                        : role === 'SYSTEM'
                          ? 'bg-primary/10 text-primary-strong'
                          : 'bg-field text-muted';
                    return (
                      <tr key={ev.id} className="hover:bg-field/40">
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span
                            title={ev.action}
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${auditBadgeClass(
                              actionInfo.tone,
                            )}`}
                          >
                            {actionInfo.label}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-ink">{ev.actor.displayName}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${roleCls}`}>
                              {roleLabel}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-medium text-muted">
                          {formatAuditEntity(ev.entityType, ar)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted">
                          {formatAuditTime(ev.createdAt, ar)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              {auditCursors.length > 1 || auditNextCursor ? (
                <nav
                  aria-label={ar ? 'صفحات سجل العمليات' : 'Audit log pages'}
                  className="mt-4 flex flex-wrap items-center gap-3 tabular-nums"
                >
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={auditCursors.length <= 1 || auditBusy}
                    onClick={() => setAuditCursors((prev) => prev.slice(0, -1))}
                  >
                    <IconArrowStart size={16} />
                    <span>{ar ? 'الأحدث' : 'Newer'}</span>
                  </Button>
                  <span className="text-xs font-semibold text-muted">
                    {ar ? `صفحة ${groupedCount(auditCursors.length, ar)}` : `Page ${groupedCount(auditCursors.length, ar)}`}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!auditNextCursor || auditBusy}
                    onClick={() => {
                      if (!auditNextCursor) return;
                      setAuditCursors((prev) => [...prev, auditNextCursor]);
                    }}
                  >
                    <span>{ar ? 'الأقدم' : 'Older'}</span>
                    <IconArrowEnd size={16} />
                  </Button>
                </nav>
              ) : null}
            </>
          )}
        </Card>
      ) : null}
            </>
          )}
        </section>
      </Container>
    </main>
  );
}
