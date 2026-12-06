import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, ApiError } from '../../auth';
import { useLang } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Field, textInputClassName } from '../../components/ui/Field';
import { Loading, Notice } from '../../components/ui/Notice';
import { formatEgp } from '../catalog/types/models';

type OpsTab = 'analytics' | 'coupons' | 'announcements' | 'audit';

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

export function AdminOpsPanels(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [tab, setTab] = useState<OpsTab>('analytics');

  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [auditFilter, setAuditFilter] = useState('');
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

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

  const loadTab = useCallback(async (target: OpsTab) => {
    setLoading(true);
    setMsg(null);
    try {
      if (target === 'analytics') {
        const res = await apiFetch<{ data: AnalyticsPayload }>('/admin/ops/analytics', { retryOnAuth: true });
        setAnalytics(res.data);
      } else if (target === 'coupons') {
        const res = await apiFetch<{ data: { coupons: CouponRow[] } }>('/admin/ops/coupons', { retryOnAuth: true });
        setCoupons(res.data.coupons);
      } else if (target === 'audit') {
        const q = auditFilter.trim() ? `?action=${encodeURIComponent(auditFilter.trim())}` : '';
        const res = await apiFetch<{ data: { events: AuditRow[] } }>(`/admin/ops/audit-logs${q}`, { retryOnAuth: true });
        setAuditEvents(res.data.events);
      } else if (target === 'announcements' && courses.length === 0) {
        const res = await apiFetch<{ data: { courses: CourseOption[] } }>('/admin/catalog/courses?page=1&pageSize=100', { retryOnAuth: true });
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
  }, [ar, auditFilter, courses.length]);

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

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

  const tabs: Array<{ id: OpsTab; ar: string; en: string }> = [
    { id: 'analytics', ar: 'تحليلات الإيرادات', en: 'Revenue & Analytics' },
    { id: 'coupons', ar: 'كوبونات الخصم', en: 'Promo Coupons' },
    { id: 'announcements', ar: 'إعلان جماعي للطلاب', en: 'Bulk Announcements' },
    { id: 'audit', ar: 'سجل العمليات', en: 'Audit Log' },
  ];

  return (
    <section
      data-testid="admin-ops-panels"
      className="mt-8 space-y-4 border-t border-border/70 pt-6 text-start"
    >
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={ar ? 'أدوات الإدارة المتقدمة' : 'Admin operations'}>
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={active ? 'admin' : 'secondary'}
              data-testid={`admin-ops-tab-${item.id}`}
              aria-pressed={active}
              onClick={() => setTab(item.id)}
            >
              {ar ? item.ar : item.en}
            </Button>
          );
        })}
      </div>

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
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-base font-extrabold text-ink">
              {ar ? 'سجل العمليات الإدارية' : 'Admin audit log'}
            </h2>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <input
                type="search"
                aria-label={ar ? 'تصفية سجل العمليات' : 'Filter audit log'}
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder={ar ? 'تصفية بالعملية (مثل RECHARGE)...' : 'Filter action (e.g. RECHARGE)…'}
                className={`${textInputClassName(false)} min-w-0 flex-1 sm:w-[240px]`}
              />
              <Button type="button" size="sm" variant="secondary" onClick={() => void loadTab('audit')}>
                {ar ? 'بحث' : 'Search'}
              </Button>
            </div>
          </div>
          {auditEvents.length === 0 ? (
            <p className="text-sm text-muted">{ar ? 'مفيش عمليات مطابقة.' : 'No matching audit events.'}</p>
          ) : (
            <div className="-mx-2 overflow-x-auto px-2">
              <table className="w-full min-w-[540px] text-start text-xs sm:text-sm">
                <thead className="bg-field text-muted">
                  <tr>
                    <th className="whitespace-nowrap p-2.5 text-start">{ar ? 'العملية' : 'Action'}</th>
                    <th className="whitespace-nowrap p-2.5 text-start">{ar ? 'المسؤول' : 'Actor'}</th>
                    <th className="whitespace-nowrap p-2.5 text-start">{ar ? 'العنصر' : 'Entity'}</th>
                    <th className="whitespace-nowrap p-2.5 text-start">{ar ? 'التوقيت' : 'Time'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="whitespace-nowrap p-2.5 font-mono font-bold text-ink" dir="ltr">{ev.action}</td>
                      <td className="p-2.5 text-ink">{ev.actor.displayName}</td>
                      <td className="whitespace-nowrap p-2.5 font-mono text-muted" dir="ltr">{ev.entityType}</td>
                      <td className="whitespace-nowrap p-2.5 tabular-nums text-muted">
                        {new Date(ev.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-GB')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </section>
  );
}
