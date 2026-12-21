import { useEffect, useState } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import {
  IconArrowEnd,
  IconBook,
  IconClock,
  IconPackage,
  IconReceipt,
  IconUser,
} from '../../../components/ui/Icons';
import { EmptyState, Loading, Notice } from '../../../components/ui/Notice';
import { Money } from '../../wallet/components/Money';
import { fetchMyPurchases, fetchPurchasePage } from '../api/client';
import { fetchMyPaymobPayments, type StudentPaymobPaymentRow } from '../api/paymob';
import { formatEgp } from '../../catalog/types/models';
import { packageHistoryPage, type PackageReceipt } from '../../academic/api';
import { Pagination, type PageInfo } from '../../../components/ui/Pagination';
import { displayDeadline } from '../../academic/model';
import { PackageReceiptItems } from '../../academic/PackageReceiptItems';
import { learningApi } from '../../learning/api/client';
import { loginHashWithReturn } from '../../identity/loginReturn';

function accessModeChip(
  accessMode: 'DURATION' | 'TERM_END' | 'YEAR_END' | 'UNTIL_REMOVAL' | undefined,
  durationDays: number | null,
  ar: boolean,
): string {
  if (accessMode === 'UNTIL_REMOVAL') return ar ? 'بدون تاريخ انتهاء' : 'No expiry';
  if (accessMode === 'TERM_END') return ar ? 'نهاية الترم' : 'Term end';
  if (accessMode === 'YEAR_END') return ar ? 'نهاية السنة' : 'Year end';
  if (durationDays !== null) return ar ? 'مدة محددة' : 'Fixed duration';
  return ar ? 'اشتراك بمدة محددة' : 'Timed access';
}

export function PurchaseHistoryPage(): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const [coursePage, setCoursePage] = useState(1);
  const [packagePage, setPackagePage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [coursePaging, setCoursePaging] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [packagePaging, setPackagePaging] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });

  function changeSize(value: number): void {
    setPageSize(value);
    setCoursePage(1);
    setPackagePage(1);
  }

  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [rows, setRows] = useState<Awaited<ReturnType<typeof fetchMyPurchases>>>([]);
  const [packages, setPackages] = useState<PackageReceipt[]>([]);
  const [onlinePayments, setOnlinePayments] = useState<StudentPaymobPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [courseNames, setCourseNames] = useState<
    Record<string, { titleAr: string; titleEn: string }>
  >({});

  useEffect(() => {
    if (status !== 'authenticated' || !user) {
      setLoading(status === 'loading');
      return;
    }
    let live = true;
    setLoading(true);
    setFailed(false);
    void learningApi
      .dashboard()
      .then((d) => {
        if (live) {
          setCourseNames(Object.fromEntries([...d.active, ...d.expired].map((c) => [c.courseId, c])));
        }
      })
      .catch(() => undefined);
    if (user.role === 'STUDENT') {
      void fetchMyPaymobPayments()
        .then((list) => {
          if (live) setOnlinePayments(list);
        })
        .catch(() => undefined);
    }
    Promise.all([fetchPurchasePage(coursePage, pageSize), packageHistoryPage(packagePage, pageSize)])
      .then(([c, p]) => {
        if (live) {
          setRows(c.purchases);
          setCoursePaging(c.pagination);
          setCoursePage(c.pagination.page);
          setPackages(p.purchases);
          setPackagePaging(p.pagination);
          setPackagePage(p.pagination.page);
        }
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
  }, [status, user, retry, coursePage, packagePage, pageSize]);

  if (status === 'anonymous' || (status !== 'loading' && !user)) {
    return (
      <main id="main">
        <section className="py-10">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start">
              <h1 className="section-title text-ink">{t.purchaseHistory}</h1>
              <div className="mt-4">
                <Notice kind="info">{t.needLogin}</Notice>
                <FormActions className="mt-3">
                  <Button
                    variant="primary"
                    onClick={() => {
                      window.location.hash = loginHashWithReturn(
                        '#/purchases',
                        lastAuthCode === 'SESSION_EXPIRED',
                      );
                    }}
                  >
                    {t.navLogin}
                  </Button>
                </FormActions>
              </div>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <h1 className="page-title text-ink">{t.purchaseHistory}</h1>
          <p className="mt-1.5 max-w-[65ch] text-sm text-muted sm:text-base">
            {ar
              ? 'إيصالات اشتراكاتك المحفوظة؛ يظهر اسم الدورة الحالي بينما يُحفظ السعر وشروط الوصول كما كانت وقت الشراء.'
              : 'Your saved order receipts; current course titles are shown while price and access terms are preserved from purchase.'}
          </p>

          {loading ? (
            <div className="mt-5">
              <Loading text={t.loading} />
            </div>
          ) : failed ? (
            <div className="mt-5">
              <Notice kind="error">
                {ar ? 'تعذّر تحميل سجل المشتريات حاليًا.' : 'Could not load purchases.'}
              </Notice>
              <FormActions>
                <Button variant="secondary" onClick={() => setRetry((v) => v + 1)}>
                  {t.retryLabel}
                </Button>
              </FormActions>
            </div>
          ) : (
            <>
              {!rows.length && !packages.length ? (
                <div className="mt-5">
                  <EmptyState
                    text={t.purchaseEmpty}
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-3">
                        <Button
                          variant="primary"
                          onClick={() => {
                            window.location.hash = '#/courses';
                          }}
                        >
                          <IconBook size={16} />
                          <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            window.location.hash = '#/wallet';
                          }}
                        >
                          <span>{t.navWallet}</span>
                        </Button>
                      </div>
                    }
                  />
                </div>
              ) : null}

              {packages.length > 0 || packagePaging.total > 0 ? (
                <>
                  <h2 className="mt-7 flex items-center gap-2 text-lg font-extrabold text-ink">
                    <IconPackage size={18} className="text-primary-strong" />
                    <span>{ar ? 'إيصالات الباقات' : 'Package receipts'}</span>
                  </h2>
                  <ul className="mt-3 space-y-4">
                    {packages.map((p) => (
                      <li key={`package-${p.id}`}>
                        <Card className="rounded-2xl !p-5 tabular-nums">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-field px-3 py-1 text-xs font-bold text-ink">
                                <IconPackage size={13} className="text-primary-strong" />
                                <span>
                                  {ar ? 'عملية شراء واحدة للباقة' : 'Single package payment'}
                                </span>
                              </span>
                              <h3 className="mt-2.5 text-lg font-extrabold text-ink">
                                {ar ? p.titleAr : p.titleEn}
                              </h3>
                            </div>
                            <p className="text-xl font-extrabold text-primary-strong">
                              <Money piastres={p.pricePiastres} />
                            </p>
                          </div>
                          <p className="mt-2 text-xs text-muted">
                            {ar
                              ? 'عملية شراء واحدة للباقة بأكملها، وليست ثلاث رسوم منفصلة.'
                              : 'One package payment, not three separate charges.'}
                          </p>
                          <PackageReceiptItems items={p.items} endsAt={p.endsAt} lang={lang} />
                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5 text-xs text-muted sm:text-sm">
                            <div className="space-y-1">
                              <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                                <IconClock size={14} className="text-muted" />
                                <span>{ar ? 'صالح حتى:' : `${t.validUntil}:`}</span>
                                <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                                  {displayDeadline(p.endsAt, lang)} ({ar ? 'القاهرة' : 'Cairo'})
                                </span>
                              </p>
                              <p className="text-xs text-muted">
                                <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                                  {displayDeadline(p.createdAt, lang)}
                                </span>
                              </p>
                            </div>
                            <a
                              href="#/dashboard"
                              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                            >
                              <span>{ar ? 'عرض دورات الباقة' : 'Open package courses'}</span>
                              <IconArrowEnd size={16} />
                            </a>
                          </div>
                        </Card>
                      </li>
                    ))}
                  </ul>
                  {packagePaging.total > packagePaging.pageSize || packagePaging.page > 1 ? (
                    <Pagination
                      {...packagePaging}
                      id="package-receipts"
                      onPage={setPackagePage}
                      onSize={changeSize}
                      disabled={loading}
                    />
                  ) : null}
                </>
              ) : null}

              {rows.length > 0 || coursePaging.total > 0 ? (
                <>
                  <h2 className="mt-8 flex items-center gap-2 text-lg font-extrabold text-ink">
                    <IconReceipt size={18} className="text-primary-strong" />
                    <span>{ar ? 'إيصالات الدورات' : 'Course receipts'}</span>
                  </h2>
                  <ul className="mt-3 space-y-4">
                    {rows.map((row) => {
                      const subjectName = ar ? row.subjectNameAr : row.subjectNameEn;
                      const teacherName = ar ? row.teacherNameAr : row.teacherNameEn;
                      return (
                        <li key={`course-${row.id}`}>
                          <Card className="rounded-2xl !p-5 tabular-nums">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                              <div className="min-w-0 flex-1">
                                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                                  {subjectName ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary-strong">
                                      <IconBook size={12} />
                                      <span>{subjectName}</span>
                                    </span>
                                  ) : null}
                                  {teacherName ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs font-semibold text-ink">
                                      <IconUser size={12} />
                                      <span>{teacherName}</span>
                                    </span>
                                  ) : null}
                                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-semibold text-muted">
                                    <IconClock size={12} />
                                    <span>
                                      {accessModeChip(row.accessMode, row.durationDays, ar)}
                                    </span>
                                  </span>
                                </div>
                                <h3 className="text-lg font-extrabold text-ink">
                                  {courseNames[row.courseId]
                                    ? ar
                                      ? courseNames[row.courseId].titleAr
                                      : courseNames[row.courseId].titleEn
                                    : ar
                                      ? 'دورة غير متاحة حاليًا'
                                      : 'Course currently unavailable'}
                                </h3>
                                <p className="mt-1.5 break-all text-start text-xs text-muted">
                                  {ar ? 'رقم الإيصال' : 'Receipt reference'}:{' '}
                                  <bdi dir="ltr" className="font-mono">{row.id}</bdi>
                                </p>
                              </div>
                              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border/50 pt-2 sm:block sm:shrink-0 sm:border-t-0 sm:pt-0 sm:text-end">
                                <p className="text-xl font-extrabold text-primary-strong">
                                  <Money piastres={row.pricePiastres} />
                                </p>
                                <p className="text-xs text-muted sm:mt-1">
                                  <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                                    {displayDeadline(row.createdAt, lang)}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
                              <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                                <IconClock size={15} className="text-muted" />
                                <span>
                                  {row.accessMode === 'UNTIL_REMOVAL'
                                    ? ar
                                      ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
                                      : 'No expiry, until permanent course removal'
                                    : row.durationDays !== null
                                      ? `${row.durationDays} ${t.daysUnit}`
                                      : row.accessEndsAt
                                        ? (
                                          <>
                                            {ar ? 'صالح حتى:' : `${t.validUntil}:`}{' '}
                                            <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                                              {displayDeadline(row.accessEndsAt, lang)}
                                            </span>
                                          </>
                                        )
                                        : t.planUnavailable}
                                </span>
                              </p>
                              {courseNames[row.courseId] ? (
                                <a
                                  href={`#/learn/${row.courseId}`}
                                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                                >
                                  <span>{ar ? 'فتح مساحة التعلّم' : 'Open learning space'}</span>
                                  <IconArrowEnd size={16} />
                                </a>
                              ) : null}
                            </div>
                          </Card>
                        </li>
                      );
                    })}
                  </ul>
                  {coursePaging.total > coursePaging.pageSize || coursePaging.page > 1 ? (
                    <Pagination
                      {...coursePaging}
                      id="course-receipts"
                      onPage={setCoursePage}
                      onSize={changeSize}
                      disabled={loading}
                    />
                  ) : null}
                </>
              ) : null}
            </>
          )}
          {status === 'authenticated' && onlinePayments.length > 0 ? (
            <section className="mt-8 space-y-3" aria-label={ar ? 'مدفوعات Paymob الإلكترونية' : 'Online payments (Paymob)'}>
              <h2 className="text-lg font-extrabold text-ink">
                {ar ? 'مدفوعات Paymob الإلكترونية' : 'Online payments (Paymob)'}
              </h2>
              <ul className="space-y-2.5">
                {onlinePayments.map((op) => {
                  const isDup =
                    op.status === 'PAID' && op.failureReason === 'DUPLICATE_PAYMENT_NEEDS_REFUND';
                  const statusText = isDup
                    ? ar
                      ? 'دفعة مكررة — قيد الاسترجاع'
                      : 'Duplicate — flagged for refund'
                    : op.status === 'PAID'
                      ? ar
                        ? 'مدفوع'
                        : 'Paid'
                      : op.status === 'REFUNDED'
                        ? ar
                          ? 'تم الاسترجاع'
                          : 'Refunded'
                        : op.status === 'VOIDED'
                          ? ar
                            ? 'ملغي (Void)'
                            : 'Voided'
                          : op.status === 'PENDING'
                            ? ar
                              ? 'قيد الانتظار'
                              : 'Pending'
                            : op.status === 'EXPIRED'
                              ? ar
                                ? 'منتهي'
                                : 'Expired'
                              : ar
                                ? 'فشل'
                                : 'Failed';
                  return (
                    <li key={op.merchantOrderId}>
                      <Card className="flex flex-wrap items-center justify-between gap-3 rounded-xl !p-4">
                        <div className="min-w-0 space-y-1 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                                isDup
                                  ? 'border-pending-fg/50 bg-pending-bg text-pending-fg'
                                  : op.status === 'PAID'
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600'
                                    : op.status === 'REFUNDED' || op.status === 'VOIDED'
                                      ? 'border-pending-fg/40 bg-pending-bg text-pending-fg'
                                      : 'border-border bg-field text-muted'
                              }`}
                            >
                              {statusText}
                            </span>
                            <span className="text-xs font-semibold text-muted">
                              {op.targetType === 'PACKAGE'
                                ? ar
                                  ? 'باقة 3 دورات'
                                  : '3-Course Package'
                                : ar
                                  ? 'دورة'
                                  : 'Course'}
                            </span>
                          </div>
                          <p dir="ltr" className="break-all font-mono text-xs text-muted">
                            {op.merchantOrderId}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="font-extrabold tabular-nums text-ink">
                            {formatEgp(op.amountPiastres, lang)}
                          </span>
                          {op.status === 'PENDING' ? (
                            <a
                              href={`#/checkout/result?merchant_order_id=${encodeURIComponent(op.merchantOrderId)}`}
                              className="inline-flex min-h-[36px] items-center rounded-control border border-border px-3 py-1 text-xs font-bold text-ink no-underline hover:border-primary-strong"
                            >
                              {ar ? 'متابعة الحالة' : 'Check status'}
                            </a>
                          ) : null}
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </Container>
      </section>
    </main>
  );
}
