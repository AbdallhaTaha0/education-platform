import { useEffect, useRef, useState } from 'react';
import { apiFetch, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Dialog';
import { Loading, Notice } from '../../components/ui/Notice';
import {
  IconArrowEnd,
  IconCheck,
  IconClock,
  IconCourses,
  IconEdit,
  IconPackage,
  IconReceipt,
  IconShield,
  IconUsers,
  IconWallet,
} from '../../components/ui/Icons';
import { displayDeadline } from './model';
import { useRealtimeTick } from '../notifications/context';

function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

function formatWalletEgp(piastres: number, ar: boolean): string {
  const formatted = (piastres / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return ar ? `${formatted} ج.م` : `${formatted} EGP`;
}

type Summary = {
  asOf: string;
  students: number;
  publishedCourses: number;
  draftCourses: number;
  publishedPackages: number;
  pendingRecharges: number;
  pendingEssayReviews?: number;
  coursePurchases: number;
  packagePurchases: number;
  walletBalancePiastres: number;
  activeCourseAccess: number;
};

type MetricKey = keyof Omit<Summary, 'asOf'>;

function MetricIcon({ metric }: { metric: MetricKey }): JSX.Element {
  switch (metric) {
    case 'students':
      return <IconUsers size={16} />;
    case 'publishedCourses':
      return <IconCourses size={16} />;
    case 'draftCourses':
      return <IconEdit size={16} />;
    case 'publishedPackages':
    case 'packagePurchases':
      return <IconPackage size={16} />;
    case 'pendingRecharges':
    case 'pendingEssayReviews':
      return <IconClock size={16} />;
    case 'coursePurchases':
      return <IconReceipt size={16} />;
    case 'activeCourseAccess':
      return <IconCheck size={16} />;
    case 'walletBalancePiastres':
      return <IconWallet size={16} />;
  }
}

export function AdminSummaryPage({
  accountOverview = false,
}: { accountOverview?: boolean } = {}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const [data, setData] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
    let live = true;
    apiFetch<{ data: Summary }>('/admin/catalog/summary', { retryOnAuth: true })
      .then((r) => {
        if (live) setData(r.data);
      })
      .catch(() => {
        /* best-effort live refresh */
      });
    return () => {
      live = false;
    };
  }, [realtimeTick, status, user?.role]);

  useEffect(() => {
    if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
    let live = true;
    setLoading(true);
    setFailed(false);
    apiFetch<{ data: Summary }>('/admin/catalog/summary', { retryOnAuth: true })
      .then((r) => {
        if (live) setData(r.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [status, user?.role, retry]);

  const metrics: [MetricKey, string][] = [
    ['students', ar ? 'حسابات الطلاب' : 'Student accounts'],
    ['publishedCourses', ar ? 'الكورسات المنشورة' : 'Published courses'],
    ['draftCourses', ar ? 'مسودات الكورسات' : 'Draft courses'],
    ['publishedPackages', ar ? 'الباقات المنشورة' : 'Published packages'],
    ['pendingRecharges', ar ? 'طلبات شحن بانتظار المراجعة' : 'Pending recharge requests'],
    ['pendingEssayReviews', ar ? 'واجبات مقالية بانتظار التصحيح' : 'Pending essay reviews'],
    ['coursePurchases', ar ? 'عمليات شراء الكورسات (الإجمالي)' : 'All-time course purchases'],
    ['packagePurchases', ar ? 'عمليات شراء الباقات (الإجمالي)' : 'All-time package purchases'],
    [
      'activeCourseAccess',
      ar ? 'اشتراكات الطلاب النشطة (بدون تكرار)' : 'Active student-course access, deduplicated',
    ],
    [
      'walletBalancePiastres',
      ar ? 'إجمالي أرصدة المحافظ الحالية' : 'Total current wallet balances',
    ],
  ];

  return (
    <main id="main">
      <Container>
        <section className="py-6 text-start md:py-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-5">
            <div className="flex items-start gap-3">
              <span
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                aria-hidden="true"
              >
                <IconShield size={20} />
              </span>
              <div>
                <h1 className="section-title text-balance text-ink">
                  {status === 'authenticated' && user?.role !== 'ADMIN'
                    ? ar
                      ? 'غير مسموح'
                      : 'Access denied'
                    : ar
                      ? 'نظرة عامة على المنصة'
                      : 'Platform overview'}
                </h1>
                {accountOverview && status === 'authenticated' && user?.role === 'ADMIN' ? (
                  <p className="mt-1.5 text-sm text-muted">
                    {user.displayName} ·{' '}
                    <a className="font-bold text-admin underline underline-offset-4" href="#/account/profile">
                      {ar ? 'الملف والأمان' : 'Profile & security'}
                    </a>
                  </p>
                ) : null}
              </div>
            </div>
            {status === 'authenticated' && user?.role === 'ADMIN' ? (
              <Button variant="secondary" size="sm" onClick={() => setRetry((v) => v + 1)} disabled={loading}>
                {ar ? 'تحديث الملخص' : 'Refresh overview'}
              </Button>
            ) : null}
          </div>

          {status === 'loading' ? (
            <div className="mt-4">
              <Loading text={t.loading} />
            </div>
          ) : status !== 'authenticated' ? (
            <div className="mt-4">
              <Notice kind="info">{t.needLogin}</Notice>
            </div>
          ) : user?.role !== 'ADMIN' ? (
            <div className="mt-4">
              <Notice kind="error">{t.forbiddenBody}</Notice>
            </div>
          ) : (
            <>
              {loading ? (
                <div className="mt-4">
                  <Loading text={t.loading} />
                </div>
              ) : failed ? (
                <div className="mt-4">
                  <Notice kind="error">
                    {ar
                      ? 'ما قدرناش نحمّل الملخص دلوقتي. جرّب تاني.'
                      : 'Could not load the overview. Please retry.'}
                  </Notice>
                </div>
              ) : data ? (
                <>
                  <p className="my-4 inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-muted">
                    <IconClock size={14} />
                    <span>
                      {ar ? 'آخر تحديث بتوقيت القاهرة:' : 'Last updated, Cairo:'}{' '}
                      {displayDeadline(data.asOf, lang)}
                    </span>
                  </p>
                  <div className="mb-5 grid gap-3 md:grid-cols-2">
                    {data.pendingRecharges > 0 ? (
                      <a
                        href="#/admin/recharge"
                        className="flex items-center justify-between gap-3 rounded-2xl border border-pending-fg/70 bg-pending-bg p-4 font-extrabold text-pending-fg no-underline transition-colors hover:border-pending-fg"
                      >
                        <span className="flex flex-wrap items-center gap-2.5 tabular-nums">
                          <StatusBadge
                            tone="pending"
                            text={ar ? 'بانتظار المراجعة' : 'Pending review'}
                          />
                          <span>
                            {ar
                              ? `${formatCount(data.pendingRecharges)} طلب شحن بانتظار المراجعة — مراجعة الشحن`
                              : `${formatCount(data.pendingRecharges)} recharge requests pending — Review recharges`}
                          </span>
                        </span>
                        <IconArrowEnd size={18} className="shrink-0" />
                      </a>
                    ) : (
                      <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-field/40 p-4 text-sm font-bold text-muted">
                        <IconCheck size={18} className="shrink-0 text-admin" />
                        <span>
                          {ar ? 'لا توجد طلبات شحن بانتظار المراجعة' : 'No pending recharge requests'}
                        </span>
                      </div>
                    )}
                    {(data.pendingEssayReviews ?? 0) > 0 ? (
                      <a
                        href="#/admin/reviews"
                        data-testid="pending-essays-banner"
                        className="flex items-center justify-between gap-3 rounded-2xl border border-pending-fg/70 bg-pending-bg p-4 font-extrabold text-pending-fg no-underline transition-colors hover:border-pending-fg"
                      >
                        <span className="flex flex-wrap items-center gap-2.5 tabular-nums">
                          <StatusBadge
                            tone="pending"
                            text={ar ? 'بانتظار التصحيح' : 'Pending review'}
                          />
                          <span>
                            {ar
                              ? `${formatCount(data.pendingEssayReviews ?? 0)} واجب مقالي بانتظار التصحيح — تصحيح الواجبات`
                              : `${formatCount(data.pendingEssayReviews ?? 0)} essay submissions pending — Review essays`}
                          </span>
                        </span>
                        <IconArrowEnd size={18} className="shrink-0" />
                      </a>
                    ) : (
                      <div
                        data-testid="pending-essays-banner"
                        className="flex items-center gap-2.5 rounded-2xl border border-border bg-field/40 p-4 text-sm font-bold text-muted"
                      >
                        <IconCheck size={18} className="shrink-0 text-admin" />
                        <span>
                          {ar ? 'لا توجد واجبات مقالية بانتظار التصحيح' : 'No pending essay reviews'}
                        </span>
                      </div>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4 tabular-nums">
                    {metrics.map(([key, label]) => {
                      const metricVal = data[key] ?? 0;
                      const hasPendingAlert =
                        (key === 'pendingRecharges' || key === 'pendingEssayReviews') &&
                        metricVal > 0;
                      return (
                        <Card
                          key={key}
                          className={`flex flex-col rounded-2xl !p-5 transition-colors ${
                            hasPendingAlert
                              ? 'border-pending-fg/60 bg-pending-bg/40 hover:border-pending-fg'
                              : 'border-border bg-surface hover:border-admin-border'
                          }`}
                        >
                          <dt className="flex items-center justify-between gap-2 text-xs font-bold text-muted sm:text-sm">
                            <span>{label}</span>
                            <span
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                                hasPendingAlert
                                  ? 'border-pending-fg/50 bg-pending-bg text-pending-fg'
                                  : 'border-border bg-field text-admin'
                              }`}
                              aria-hidden="true"
                            >
                              <MetricIcon metric={key} />
                            </span>
                          </dt>
                          <dd className="mt-2.5 text-2xl font-extrabold text-ink sm:text-3xl">
                            {key === 'walletBalancePiastres'
                              ? formatWalletEgp(metricVal, ar)
                              : formatCount(metricVal)}
                          </dd>
                          {[
                            'students',
                            'publishedCourses',
                            'draftCourses',
                            'publishedPackages',
                            'pendingRecharges',
                            'pendingEssayReviews',
                          ].includes(key) ? (
                            <a
                              className="mt-auto inline-flex min-h-[44px] items-center gap-1.5 pt-2 text-sm font-bold text-admin underline underline-offset-4"
                              href={
                                key === 'students'
                                  ? '#/admin/students'
                                  : key === 'publishedPackages'
                                    ? '#/admin/packages'
                                    : key === 'pendingRecharges'
                                      ? '#/admin/recharge'
                                      : key === 'pendingEssayReviews'
                                        ? '#/admin/reviews'
                                        : '#/admin/catalog'
                              }
                            >
                              <span>{ar ? 'فتح القسم' : 'Open management'}</span>
                              <IconArrowEnd size={14} />
                            </a>
                          ) : null}
                        </Card>
                      );
                    })}
                  </dl>
                  <p className="mt-5 text-xs leading-relaxed text-muted sm:text-sm">
                    {ar
                      ? 'يشمل الاشتراك النشط الكورسات غير المنشورة، لكن المشاهدة تتطلب نشر الكورس. أرصدة المحافظ لا تُعد إيرادات فعلية، وتعكس الأرقام السجلات الحالية للمنصة.'
                      : 'Active access includes unpublished courses; viewing requires publication. Wallet balances are not revenue. Counts reflect current platform records.'}
                  </p>
                </>
              ) : null}
            </>
          )}
        </section>
      </Container>
    </main>
  );
}
