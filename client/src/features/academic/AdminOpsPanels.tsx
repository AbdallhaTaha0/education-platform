import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch, ApiError, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Field, textInputClassName } from '../../components/ui/Field';
import { Loading, Notice } from '../../components/ui/Notice';
import { formatEgp } from '../catalog/types/models';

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
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (tone === 'danger') {
    return 'border-rose-200 bg-rose-50 text-rose-800';
  }
  if (tone === 'info') {
    return 'border-admin-border bg-admin-selected text-admin';
  }
  return 'border-border bg-field text-ink';
}

interface AnalyticsPayload {
  totalRevenue6MonthsPiastres: number;
  weeklyActiveLearners: number;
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
    descAr: 'ابعت إشعار فوري داخل المنصة لكل الطلاب أو لصف دراسي أو لمشتركي كورس محدد.',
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
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [appliedAuditFilter, setAppliedAuditFilter] = useState('');
  const [auditBusy, setAuditBusy] = useState(false);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const auditRequestSeq = useRef(0);

  // Coupon form
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED_PIASTRES'>('PERCENT');
  const [discountInput, setDiscountInput] = useState('20');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);

  // Announcement form
  const [annAudience, setAnnAudience] = useState<'ALL' | 'FIRST_SECONDARY' | 'SECOND_SECONDARY' | 'COURSE'>('ALL');
  const [annCourseId, setAnnCourseId] = useState('');
  const [annTitleAr, setAnnTitleAr] = useState('');
  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annBodyAr, setAnnBodyAr] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');
  const [annBusy, setAnnBusy] = useState(false);

  const loadAudit = useCallback(
    async (filterValue: string) => {
      if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
      const reqId = ++auditRequestSeq.current;
      setAuditBusy(true);
      setMsg(null);
      try {
        const normalized = normalizeAuditQuery(filterValue);
        const q = normalized ? `?action=${encodeURIComponent(normalized)}` : '';
        const res = await apiFetch<{ data: { events: AuditRow[] } }>(`/admin/ops/audit-logs${q}`, {
          retryOnAuth: true,
        });
        if (reqId !== auditRequestSeq.current) return;
        setAuditEvents(res.data.events);
        setAuditLoaded(true);
      } catch {
        if (reqId !== auditRequestSeq.current) return;
        setMsg({
          kind: 'error',
          text: ar ? 'تعذر تحميل البيانات دلوقتي. جرّب تاني.' : 'Could not load data right now. Please retry.',
        });
      } finally {
        if (reqId === auditRequestSeq.current) {
          setAuditBusy(false);
        }
      }
    },
    [ar, status, user?.role],
  );

  const loadTab = useCallback(
    async (target: OpsSection) => {
      if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
      if (target === 'audit') {
        await loadAudit(appliedAuditFilter);
        return;
      }
      setLoading(true);
      setMsg(null);
      try {
        if (target === 'analytics') {
          const res = await apiFetch<{ data: AnalyticsPayload }>('/admin/ops/analytics', { retryOnAuth: true });
          setAnalytics(res.data);
        } else if (target === 'coupons') {
          const res = await apiFetch<{ data: { coupons: CouponRow[] } }>('/admin/ops/coupons', { retryOnAuth: true });
          setCoupons(res.data.coupons);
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
          text: ar ? 'تعذر تحميل البيانات دلوقتي. جرّب تاني.' : 'Could not load data right now. Please retry.',
        });
      } finally {
        setLoading(false);
      }
    },
    [appliedAuditFilter, ar, courses.length, loadAudit, status, user?.role],
  );

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

  function submitAuditSearch(event: FormEvent): void {
    event.preventDefault();
    const trimmed = auditQuery.trim();
    if (trimmed === appliedAuditFilter) {
      void loadAudit(trimmed);
      return;
    }
    setAppliedAuditFilter(trimmed);
  }

  function selectAuditQuickFilter(value: string): void {
    setAuditQuery('');
    if (value === appliedAuditFilter) {
      void loadAudit(value);
      return;
    }
    setAppliedAuditFilter(value);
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
    try {
      await apiFetch(`/admin/ops/coupons/${row.id}`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: { active: !row.active },
      });
      setCoupons((prev) => prev.map((c) => (c.id === row.id ? { ...c, active: !row.active } : c)));
    } catch {
      setMsg({ kind: 'error', text: ar ? 'تعذر تحديث حالة الكوبون.' : 'Could not update coupon.' });
    }
  }

  async function sendAnnouncement(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (annBusy) return;
    setAnnBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ data: { sentCount: number } }>('/admin/ops/announcements', {
        method: 'POST',
        retryOnAuth: true,
        body: {
          audience: annAudience,
          courseId: annAudience === 'COURSE' ? annCourseId : null,
          titleAr: annTitleAr,
          titleEn: annTitleEn || annTitleAr,
          bodyAr: annBodyAr,
          bodyEn: annBodyEn || annBodyAr,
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
            <Notice kind="error">{ar ? 'متاح لحسابات الإدارة فقط' : 'ADMIN only'}</Notice>
          ) : (
            <>
              {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
              {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}

      {tab === 'analytics' && analytics ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="rounded-2xl border-border bg-surface !p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-extrabold text-ink">
                {ar ? 'الإيرادات المعتمدة (آخر ٦ شهور)' : 'Approved revenue (last 6 months)'}
              </h2>
              <strong className="text-xl font-extrabold tabular-nums text-primary-strong">
                {formatEgp(analytics.totalRevenue6MonthsPiastres, lang)}
              </strong>
            </div>
            <p className="mt-1 text-xs font-semibold text-muted">
              {ar
                ? `الطلاب النشطون آخر ٧ أيام: ${analytics.weeklyActiveLearners}`
                : `Active learners (last 7 days): ${analytics.weeklyActiveLearners}`}
            </p>
            <div className="mt-4 space-y-2.5">
              {(() => {
                const max = Math.max(1, ...analytics.monthlyRevenue.map((m) => m.totalPiastres));
                return analytics.monthlyRevenue.map((m) => (
                  <div key={m.month} className="space-y-1 text-xs tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span dir="ltr" className="font-mono font-bold text-ink">{m.month}</span>
                      <span className="font-bold text-ink">
                        {formatEgp(m.totalPiastres, lang)}{' '}
                        <span className="text-muted">({m.count})</span>
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-field">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.round((m.totalPiastres / max) * 100)}%` }}
                      />
                    </div>
                  </div>
                ));
              })()}
            </div>
          </Card>

          <Card className="rounded-2xl border-border bg-surface !p-5">
            <h2 className="text-base font-extrabold text-ink">
              {ar ? 'أكثر الكورسات اشتراكًا' : 'Top courses by active students'}
            </h2>
            {analytics.topCourses.length === 0 ? (
              <p className="mt-3 text-sm text-muted">
                {ar ? 'مفيش اشتراكات نشطة حاليًا.' : 'No active enrollments yet.'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border/70">
                {analytics.topCourses.map((c) => (
                  <li key={c.courseId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate font-bold text-ink">
                      {ar ? c.titleAr : c.titleEn}
                    </span>
                    <span className="shrink-0 rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-admin">
                      {c.activeStudents} {ar ? 'طالب' : 'students'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'coupons' ? (
        <div className="space-y-4">
          <Card className="rounded-2xl border-border bg-surface !p-5">
            <h2 className="mb-3 text-base font-extrabold text-ink">
              {ar ? 'إنشاء كوبون خصم جديد' : 'Create new promo coupon'}
            </h2>
            <form onSubmit={(e) => void createCoupon(e)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
              <Field id="coupon-type" label={ar ? 'نوع الخصم' : 'Type'} className="!mb-0">
                <select
                  id="coupon-type"
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FIXED_PIASTRES')}
                  className={textInputClassName(false)}
                >
                  <option value="PERCENT">{ar ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                  <option value="FIXED_PIASTRES">{ar ? 'مبلغ ثابت (ج.م)' : 'Fixed amount (EGP)'}</option>
                </select>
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
                <input
                  id="coupon-exp"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className={textInputClassName(false, 'tabular-nums')}
                />
              </Field>
              <div className="sm:col-span-2 lg:col-span-5">
                <Button type="submit" variant="admin" size="sm" disabled={couponBusy}>
                  {couponBusy ? (ar ? 'جاري الحفظ…' : 'Saving…') : ar ? 'إنشاء الكوبون' : 'Create coupon'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="rounded-2xl border-border bg-surface !p-5">
            <h3 className="mb-3 text-base font-extrabold text-ink">
              {ar ? 'الكوبونات الحالية' : 'Existing coupons'}
            </h3>
            {coupons.length === 0 ? (
              <p className="text-sm text-muted">{ar ? 'مفيش كوبونات لحد دلوقتي.' : 'No coupons yet.'}</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {coupons.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="space-y-0.5">
                      <p className="font-mono text-base font-extrabold text-ink" dir="ltr">{c.code}</p>
                      <p className="text-xs text-muted tabular-nums">
                        {c.discountType === 'PERCENT'
                          ? `${c.discountValue}%`
                          : formatEgp(c.discountValue, lang)}{' '}
                        · {ar ? 'مستخدم:' : 'Used:'} {c.redeemedCount}
                        {c.maxRedemptions ? `/${c.maxRedemptions}` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={c.active ? 'secondary' : 'admin'}
                      onClick={() => void toggleCoupon(c)}
                    >
                      {c.active ? (ar ? 'تعطيل' : 'Disable') : ar ? 'تفعيل' : 'Enable'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'announcements' ? (
        <Card className="rounded-2xl border-border bg-surface !p-5">
          <h2 className="mb-3 text-base font-extrabold text-ink">
            {ar ? 'إرسال إشعار جماعي للطلاب' : 'Send bulk in-app announcement'}
          </h2>
          <form onSubmit={(e) => void sendAnnouncement(e)} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="ann-audience" label={ar ? 'الجمهور المستهدف' : 'Target audience'} className="!mb-0">
                <select
                  id="ann-audience"
                  value={annAudience}
                  onChange={(e) =>
                    setAnnAudience(
                      e.target.value as 'ALL' | 'FIRST_SECONDARY' | 'SECOND_SECONDARY' | 'COURSE',
                    )
                  }
                  className={textInputClassName(false)}
                >
                  <option value="ALL">{ar ? 'كل الطلاب' : 'All students'}</option>
                  <option value="FIRST_SECONDARY">{ar ? 'أولى ثانوي فقط' : '1st Secondary only'}</option>
                  <option value="SECOND_SECONDARY">{ar ? 'تانية ثانوي فقط' : '2nd Secondary only'}</option>
                  <option value="COURSE">{ar ? 'المشتركين في كورس محدد' : 'Enrolled in a specific course'}</option>
                </select>
              </Field>
              {annAudience === 'COURSE' ? (
                <Field id="ann-course" label={ar ? 'اختار الكورس' : 'Select course'} className="!mb-0">
                  <select
                    id="ann-course"
                    required
                    value={annCourseId}
                    onChange={(e) => setAnnCourseId(e.target.value)}
                    className={textInputClassName(false)}
                  >
                    <option value="">{ar ? 'اختار…' : 'Choose…'}</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {ar ? c.titleAr : c.titleEn}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="ann-title-ar" label={ar ? 'عنوان الإعلان (عربي)' : 'Title (Arabic)'} className="!mb-0">
                <input
                  id="ann-title-ar"
                  required
                  value={annTitleAr}
                  onChange={(e) => setAnnTitleAr(e.target.value)}
                  className={textInputClassName(false)}
                />
              </Field>
              <Field id="ann-title-en" label={ar ? 'عنوان الإعلان (إنجليزي - اختياري)' : 'Title (English - optional)'} className="!mb-0">
                <input
                  id="ann-title-en"
                  value={annTitleEn}
                  onChange={(e) => setAnnTitleEn(e.target.value)}
                  className={textInputClassName(false)}
                />
              </Field>
            </div>
            <Field id="ann-body-ar" label={ar ? 'نص الرسالة (عربي)' : 'Message body (Arabic)'} className="!mb-0">
              <textarea
                id="ann-body-ar"
                required
                rows={3}
                value={annBodyAr}
                onChange={(e) => setAnnBodyAr(e.target.value)}
                className={`${textInputClassName(false)} py-2`}
              />
            </Field>
            <Button type="submit" variant="admin" size="sm" disabled={annBusy}>
              {annBusy ? (ar ? 'جاري الإرسال…' : 'Sending…') : ar ? 'إرسال الإعلان الآن' : 'Send announcement now'}
            </Button>
          </form>
        </Card>
      ) : null}

      {tab === 'audit' ? (
        <Card className="rounded-2xl border-border bg-surface !p-5">
          <div className="mb-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-ink">
                  {ar ? 'سجل العمليات الإدارية' : 'Admin audit log'}
                </h2>
                {auditLoaded ? (
                  <span className="rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
                    {auditEvents.length}
                  </span>
                ) : null}
              </div>
              <form
                onSubmit={submitAuditSearch}
                className="flex w-full items-center gap-2 sm:w-auto"
              >
                <input
                  type="search"
                  aria-label={ar ? 'تصفية سجل العمليات' : 'Filter audit log'}
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder={ar ? 'ابحث (مثل: شحن، واجب، درس)…' : 'Search (e.g. RECHARGE, LESSON)…'}
                  className={`${textInputClassName(false)} min-w-0 flex-1 sm:w-[240px]`}
                />
                <Button type="submit" size="sm" variant="admin" disabled={auditBusy}>
                  {auditBusy ? (ar ? 'جاري البحث…' : 'Searching…') : ar ? 'بحث' : 'Search'}
                </Button>
              </form>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'تصفية سريعة' : 'Quick filters'}>
              {AUDIT_QUICK_FILTERS.map((item) => {
                const active = normalizeAuditQuery(appliedAuditFilter) === item.value;
                return (
                  <button
                    key={item.value || 'all'}
                    type="button"
                    onClick={() => selectAuditQuickFilter(item.value)}
                    className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                      active
                        ? 'border-primary-strong bg-primary-strong text-white'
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
              {ar ? 'مفيش عمليات مطابقة للتصفية دي.' : 'No matching audit events.'}
            </p>
          ) : (
            <div className="-mx-2 overflow-x-auto px-2">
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
                    const isAdminActor = ev.actor.role === 'ADMIN';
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
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                isAdminActor
                                  ? 'bg-admin-selected text-admin'
                                  : 'bg-field text-muted'
                              }`}
                            >
                              {isAdminActor ? (ar ? 'إدارة' : 'Admin') : ar ? 'طالب' : 'Student'}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-medium text-muted">
                          {formatAuditEntity(ev.entityType, ar)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted">
                          {new Date(ev.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-GB', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
