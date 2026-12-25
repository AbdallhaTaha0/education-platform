import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch, ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconBook,
  IconChevronDown,
  IconClock,
  IconPlus,
  IconReceipt,
  IconShield,
  IconWallet,
} from '../../../components/ui/Icons';
import { fetchMyPurchases } from '../../purchase/api/client';
import { Notice, EmptyState } from '../../../components/ui/Notice';
import { WalletRowsSkeleton, WalletSkeleton } from '../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { useWallet } from '../hooks/useWallet';
import { Money } from '../components/Money';
import { ReferralCard } from '../components/ReferralCard';
import { RequestStatus } from '../components/RequestStatus';
import { PaymentDetails } from '../components/PaymentDetails';
import { Pagination } from '../../../components/ui/Pagination';
import { displayDeadline } from '../../academic/model';

export function WalletPage({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const returnPurchaseHash = (() => {
    try {
      const saved = window.sessionStorage.getItem('fayq_return_purchase_hash');
      return saved && (saved.startsWith('#/purchase/') || saved.startsWith('#/package/')) ? saved : null;
    } catch {
      return null;
    }
  })();
  const {
    loading,
    wallet,
    requests,
    instructions,
    instructionsError,
    error,
    reload,
    pagination,
    setPage,
    setPageSize,
  } = useWallet();
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [voucherMsg, setVoucherMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [walletTab, setWalletTab] = useState<'requests' | 'transactions'>('requests');
  const [txRows, setTxRows] = useState<Awaited<ReturnType<typeof fetchMyPurchases>> | null>(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState(false);

  useEffect(() => {
    if (walletTab !== 'transactions' || (txRows !== null && !txError)) return;
    let active = true;
    setTxLoading(true);
    setTxError(false);
    void fetchMyPurchases()
      .then((rows) => {
        if (active) setTxRows(rows);
      })
      .catch(() => {
        if (active) setTxError(true);
      })
      .finally(() => {
        if (active) setTxLoading(false);
      });
    return () => {
      active = false;
    };
  }, [walletTab, txRows, txError]);

  async function redeemVoucher(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = voucherCode.trim().toUpperCase();
    if (!trimmed || voucherBusy) return;
    setVoucherBusy(true);
    setVoucherMsg(null);
    try {
      const res = await apiFetch<{
        data: { code: string; creditedPiastres: number; balancePiastres: number };
      }>('/coupons/redeem-wallet', {
        method: 'POST',
        retryOnAuth: false,
        body: { code: trimmed },
      });
      setVoucherCode('');
      const egp = (res.data.creditedPiastres / 100).toFixed(res.data.creditedPiastres % 100 === 0 ? 0 : 2);
      setVoucherMsg({
        kind: 'success',
        text: ar
          ? `تم شحن محفظتك بمبلغ ${egp} ج.م بنجاح باستخدام الكود ${res.data.code}!`
          : `Added ${egp} EGP to your wallet with voucher ${res.data.code}!`,
      });
      void reload();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'COUPON_INVALID';
      setVoucherMsg({
        kind: 'error',
        text:
          code === 'COUPON_CHECKOUT_ONLY'
            ? ar
              ? 'هذا كوبون خصم للدورات — استخدمه في صفحة شراء الدورة أو الباقة.'
              : 'This is a discount coupon. Apply it at course or package checkout.'
            : code === 'COUPON_ALREADY_USED'
              ? ar
                ? 'لقد استخدمت كود الشحن هذا مسبقًا.'
                : 'You have already redeemed this voucher.'
              : code === 'COUPON_EXHAUSTED'
                ? ar
                  ? 'بلغ كود الشحن الحد الأقصى للاستخدام.'
                  : 'This voucher has reached its usage limit.'
                : ar
                  ? 'كود الشحن غير صحيح أو منتهي الصلاحية.'
                  : 'Voucher code is invalid or expired.',
      });
    } finally {
      setVoucherBusy(false);
    }
  }

  if (status === 'anonymous' || (status !== 'loading' && !user)) {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start">
              <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{t.walletTitle}</h1>
              <div className="mt-4">
                <Notice kind="info">
                  {lastAuthCode === 'SESSION_EXPIRED' ? t.sessionExpiredNotice : t.needLogin}
                </Notice>
                <FormActions className="mt-3">
                  <Button
                    variant="primary"
                    onClick={() =>
                      go(loginHashWithReturn('#/wallet', lastAuthCode === 'SESSION_EXPIRED'))
                    }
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

  const rechargeSteps = [
    [
      '1',
      ar ? 'حوّل المبلغ' : 'Transfer funds',
      ar
        ? 'اختر إحدى طرق التحويل المتاحة أدناه وحوّل المبلغ المطلوب.'
        : 'Pick a configured transfer method below and send the amount.',
    ],
    [
      '2',
      ar ? 'أرفق صورة الإيصال' : 'Upload receipt proof',
      ar
        ? 'قدّم طلب الشحن وأدخل رقم العملية وأرفق صورة واضحة للإيصال.'
        : 'Submit the recharge form with the reference and receipt screenshot.',
    ],
    [
      '3',
      ar ? 'مراجعة وإضافة الرصيد' : 'Admin verifies & credits',
      ar
        ? 'تراجع الإدارة الإيصال وتضيف الرصيد إلى محفظتك، ثم يمكنك الاشتراك في الدورة التي تختارها.'
        : 'An admin verifies your receipt and credits your wallet so you can enroll.',
    ],
  ] as const;

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <h1 className="page-title text-ink">{t.walletTitle}</h1>
          <p className="mt-2 max-w-[65ch] text-sm text-muted sm:text-base">{t.walletBody}</p>

          {loading && wallet === null ? (
            <div className="mt-5">
              <WalletSkeleton label={t.loading} />
            </div>
          ) : null}

          {error !== null ? (
            <div className="mt-5">
              <Notice kind="error">{localizeCode(t, error)}</Notice>
              <FormActions className="mt-3">
                <Button variant="secondary" onClick={() => void reload()}>
                  {t.retry}
                </Button>
              </FormActions>
            </div>
          ) : null}

          {wallet !== null ? (
            <Card
              tone="elevated"
              elevated
              className="fayq-fade-in mt-5 rounded-2xl border-primary/45 !p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
                    <IconWallet size={16} className="text-primary-strong" />
                    <span>{t.walletBalance}</span>
                  </p>
                  <p className="mt-2 select-none text-4xl font-extrabold text-primary-strong sm:text-5xl">
                    <Money piastres={wallet.balancePiastres} />
                  </p>
                  {(() => {
                    const pendingTotal = requests
                      .filter((r) => r.status === 'PENDING')
                      .reduce((sum, r) => sum + r.amountPiastres, 0);
                    return pendingTotal > 0 ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-pending-fg/45 bg-pending-bg px-3 py-1 text-xs font-bold tabular-nums text-pending-fg">
                        <span>{ar ? 'قيد المراجعة:' : 'Pending review:'}</span>
                        <Money piastres={pendingTotal} />
                      </p>
                    ) : null;
                  })()}
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-bold text-muted">
                  <IconShield size={14} className="text-primary-strong" />
                  <span>
                    {ar
                      ? 'تُراجع الطلبات يدويًا قبل إضافة الرصيد'
                      : 'Requests verified manually before credit'}
                  </span>
                </span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 tabular-nums md:hidden">
                <div className="rounded-control border border-border bg-field/60 px-3 py-2.5">
                  <dt className="text-xs font-bold text-muted">{t.rechargeHistory}</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink">
                    {pagination.total.toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}
                  </dd>
                </div>
                <div className="rounded-control border border-border bg-field/60 px-3 py-2.5">
                  <dt className="text-xs font-bold text-muted">{ar ? 'آخر تحديث' : 'Last update'}</dt>
                  <dd className="mt-0.5 text-sm font-extrabold text-ink">
                    <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                      {displayDeadline(wallet.updatedAt, lang)}
                    </span>
                  </dd>
                </div>
              </dl>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <Button
                  disabled={!instructions?.length}
                  disabledReason={
                    instructionsError
                      ? {
                          ar: 'تعذّر تحميل طرق التحويل. يرجى المحاولة مرة أخرى.',
                          en: 'Transfer methods could not load. Please retry.',
                        }
                      : instructions === null
                        ? { ar: 'جاري التحميل…', en: 'Loading…' }
                        : {
                            ar: 'الشحن متوقف مؤقتًا حاليًا.',
                            en: 'Recharge is temporarily unavailable.',
                          }
                  }
                  onClick={() => go('#/wallet/recharge')}
                >
                  <IconPlus size={17} />
                  <span>{t.rechargeNew}</span>
                </Button>
                {returnPurchaseHash ? (
                  <Button
                    variant="secondary"
                    data-testid="wallet-return-to-purchase"
                    onClick={() => go(returnPurchaseHash)}
                  >
                    <IconArrowEnd size={16} />
                    <span>
                      {returnPurchaseHash.startsWith('#/package/')
                        ? ar
                          ? 'العودة لشراء الباقة الآن'
                          : 'Return to buy package now'
                        : ar
                          ? 'العودة لشراء الكورس الآن'
                          : 'Return to buy course now'}
                    </span>
                  </Button>
                ) : null}
                <a
                  href="#/purchases"
                  onClick={(e) => {
                    e.preventDefault();
                    go('#/purchases');
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-primary-strong no-underline hover:underline"
                >
                  <IconReceipt size={16} />
                  <span>{t.purchaseHistory}</span>
                </a>
              </div>

              {user?.role === 'STUDENT' ? (
                <form
                  onSubmit={(e) => void redeemVoucher(e)}
                  className="mt-5 rounded-control border border-border bg-field/60 p-4"
                  data-testid="wallet-voucher-form"
                >
                  <label htmlFor="wallet-voucher-input" className="block text-xs font-extrabold text-ink">
                    {ar ? 'هل لديك كود شحن رصيد فوري؟' : 'Have a wallet top-up voucher?'}
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      id="wallet-voucher-input"
                      type="text"
                      dir="ltr"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                      placeholder="GIFT100"
                      data-testid="wallet-voucher-input"
                      className={`${textInputClassName(false, 'font-mono uppercase')} min-w-[180px] flex-1`}
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      data-testid="wallet-voucher-submit"
                      disabled={voucherBusy || !voucherCode.trim()}
                    >
                      <span key={voucherBusy ? 'busy' : 'idle'} className="fayq-label-swap">
                        {voucherBusy
                          ? ar
                            ? 'جاري الشحن…'
                            : 'Redeeming…'
                          : ar
                            ? 'شحن بالكود'
                            : 'Redeem voucher'}
                      </span>
                    </Button>
                  </div>
                  {voucherMsg ? (
                    <p
                      role={voucherMsg.kind === 'error' ? 'alert' : 'status'}
                      data-testid="wallet-voucher-message"
                      className={`mt-2 text-xs font-bold ${
                        voucherMsg.kind === 'success' ? 'text-success-fg' : 'text-error-fg'
                      }`}
                    >
                      {voucherMsg.text}
                    </p>
                  ) : null}
                </form>
              ) : null}
            </Card>
          ) : null}

          {/* Visual 3-step explanation strip with step connectors */}
          <ol
            className="mt-6 grid gap-4 md:grid-cols-3"
            aria-label={ar ? 'خطوات شحن المحفظة' : 'How manual recharge works'}
          >
            {rechargeSteps.map(([num, title, desc], idx) => (
              <li
                key={num}
                className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-primary text-sm font-extrabold tabular-nums text-primary-ink"
                  >
                    {num}
                  </span>
                  {idx < rechargeSteps.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className="hidden items-center gap-1.5 text-muted md:inline-flex"
                    >
                      <span className="h-px w-8 bg-border-strong" />
                      <IconArrowEnd size={15} />
                    </span>
                  ) : null}
                </div>
                <div>
                  <p className="text-sm font-extrabold text-ink sm:text-base">{title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">{desc}</p>
                </div>
              </li>
            ))}
          </ol>

          {/* Desktop: always visible configured transfer methods directly below the 3-step guide */}
          <section className="mt-8 hidden md:block" data-testid="wallet-payment-methods-desktop">
            <h2 className="section-title text-ink">{t.instructionsTitle}</h2>
            {instructions?.length === 0 ? (
              <div className="mt-3">
                <Notice kind="info">
                  {ar
                    ? 'الشحن متوقف مؤقتًا حاليًا. يرجى التواصل مع فريق الدعم.'
                    : 'Recharge is temporarily unavailable. Contact support.'}
                </Notice>
              </div>
            ) : null}
            {instructionsError !== null ? (
              <div className="mt-3">
                <Notice kind="error" inline>{localizeCode(t, instructionsError)}</Notice>
              </div>
            ) : null}
            {instructions !== null && instructions.length > 0 ? (
              <div className="mt-3 grid gap-4 lg:grid-cols-2" data-testid="payment-methods">
                {instructions.map((channel) => (
                  <PaymentDetails key={channel.channel} receiving={channel} stacked />
                ))}
              </div>
            ) : null}
          </section>

          {/* Mobile: collapsible transfer methods to keep request list reachable */}
          <details className="wallet-collapsible group mt-8 rounded-2xl border border-border bg-surface px-4 py-2 md:hidden" data-testid="wallet-payment-methods">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-base font-extrabold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
              <span>{ar ? 'طرق التحويل المتاحة' : 'Available transfer methods'}</span>
              <IconChevronDown size={18} className="shrink-0 text-muted transition-transform duration-150 ease-[var(--ease-out)] group-open:rotate-180" />
            </summary>
            <div className="wallet-collapsible__body pb-3">
              {instructions?.length === 0 ? (
                <div className="mt-3">
                  <Notice kind="info">
                    {ar
                      ? 'الشحن متوقف مؤقتًا حاليًا. يرجى التواصل مع فريق الدعم.'
                      : 'Recharge is temporarily unavailable. Contact support.'}
                  </Notice>
                </div>
              ) : null}
              {instructionsError !== null ? (
                <div className="mt-3">
                  <Notice kind="error" inline>{localizeCode(t, instructionsError)}</Notice>
                </div>
              ) : null}
              {instructions !== null && instructions.length > 0 ? (
                <div className="mt-3 grid gap-4">
                  {instructions.map((channel) => (
                    <PaymentDetails key={channel.channel} receiving={channel} stacked />
                  ))}
                </div>
              ) : null}
            </div>
          </details>

          <div
            role="tablist"
            aria-label={ar ? 'أقسام المحفظة' : 'Wallet sections'}
            className="mt-8 flex gap-1 rounded-xl border border-border bg-field p-1 md:hidden"
          >
            {(
              [
                ['requests', ar ? 'طلبات الشحن' : 'Recharge requests'],
                ['transactions', ar ? 'سجل المعاملات' : 'Transactions'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`wallet-tab-${id}`}
                aria-selected={walletTab === id}
                aria-controls={`wallet-panel-${id}`}
                onClick={() => setWalletTab(id)}
                className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 text-sm font-bold transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                  walletTab === id ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id="wallet-panel-requests"
            aria-labelledby="wallet-tab-requests"
            className={walletTab === 'requests' ? undefined : 'max-md:hidden'}
          >
          <h2 className="mt-8 section-title text-ink max-md:hidden">{t.rechargeHistory}</h2>
          {requests.length === 0 && !loading ? (
            <div className="mt-3">
              <EmptyState
                text={t.rechargeEmpty}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={instructions !== null && instructions.length === 0}
                    onClick={() => go('#/wallet/recharge')}
                  >
                    <IconPlus size={15} />
                    <span>{ar ? 'اشحن محفظتك' : 'Recharge wallet'}</span>
                  </Button>
                }
              />
            </div>
          ) : null}
          <ul className="mt-3 space-y-3">
            {requests.map((request) => (
              <li key={request.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3 rounded-2xl !p-4 sm:!p-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-extrabold text-ink">
                      <Money piastres={request.amountPiastres} />
                    </p>
                    <p className="mt-0.5 truncate text-sm text-ink/80">
                      <span dir="ltr" className="inline-block">{request.proofFilename}</span>
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-ink/70 tabular-nums">
                      <IconClock size={13} />
                      <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                        {displayDeadline(request.createdAt, lang)}
                      </span>
                    </p>
                    {request.status === 'REJECTED' ? (
                      <div className="mt-2 space-y-2">
                        {request.rejectReason ? (
                          <p className="text-xs font-semibold text-error-fg">
                            {request.rejectReason}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              go(
                                `#/wallet/recharge?amount=${Math.ceil(request.amountPiastres / 100)}`,
                              )
                            }
                          >
                            {ar ? 'إرسال طلب جديد' : 'Submit new request'}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            data-testid="wallet-rejected-support"
                            onClick={() => go('#/support')}
                          >
                            {ar ? 'تواصل مع الدعم' : 'Contact support'}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <RequestStatus status={request.status} />
                </Card>
              </li>
            ))}
          </ul>
          {pagination.total > pagination.pageSize || pagination.page > 1 ? (
            <Pagination
              {...pagination}
              id="wallet-requests"
              onPage={setPage}
              onSize={setPageSize}
              disabled={loading}
            />
          ) : null}
          </div>

          <div
            role="tabpanel"
            id="wallet-panel-transactions"
            aria-labelledby="wallet-tab-transactions"
            className={`md:hidden ${walletTab === 'transactions' ? '' : 'hidden'}`}
          >
            {txLoading ? (
              <div className="mt-4">
                <WalletRowsSkeleton label={t.loading} />
              </div>
            ) : txRows !== null && txRows.length > 0 ? (
              <ul className="fayq-fade-in mt-4 space-y-3">
                {txRows.map((row) => (
                  <li key={row.id}>
                    <Card className="flex items-center justify-between gap-3 rounded-2xl !p-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-base font-extrabold text-ink">
                          {(ar ? row.subjectNameAr : row.subjectNameEn) ||
                            (ar ? row.teacherNameAr : row.teacherNameEn) ||
                            t.purchaseHistory}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted tabular-nums">
                          <IconClock size={13} />
                          <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                            {displayDeadline(row.createdAt, lang)}
                          </span>
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-extrabold text-ink tabular-nums">
                        <Money piastres={row.pricePiastres} />
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            ) : txRows !== null ? (
              <div className="mt-4">
                <EmptyState
                  text={ar ? 'لا توجد معاملات شراء بعد.' : 'No purchase transactions yet.'}
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => go('#/courses')}
                    >
                      <IconBook size={15} />
                      <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
                    </Button>
                  }
                />
              </div>
            ) : null}
          </div>
          <ReferralCard />
        </Container>
      </section>
    </main>
  );
}
