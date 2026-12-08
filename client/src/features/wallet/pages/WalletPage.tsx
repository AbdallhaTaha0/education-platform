import { useState, type FormEvent } from 'react';
import { apiFetch, ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconBook,
  IconClock,
  IconPlus,
  IconReceipt,
  IconShield,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice, EmptyState } from '../../../components/ui/Notice';
import { useWallet } from '../hooks/useWallet';
import { Money } from '../components/Money';
import { RequestStatus } from '../components/RequestStatus';
import { PaymentDetails } from '../components/PaymentDetails';
import { Pagination } from '../../../components/ui/Pagination';
import { displayDeadline } from '../../academic/model';

export function WalletPage({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, user } = useAuth();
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
              ? 'ده كوبون خصم للكورسات — استخدمه في صفحة شراء الكورس أو الباقة.'
              : 'This is a discount coupon. Apply it at course or package checkout.'
            : code === 'COUPON_ALREADY_USED'
              ? ar
                ? 'استخدمت كود الشحن ده قبل كده.'
                : 'You have already redeemed this voucher.'
              : code === 'COUPON_EXHAUSTED'
                ? ar
                  ? 'كود الشحن وصل للحد الأقصى للاستخدام.'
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
                <Notice kind="info">{t.needLogin}</Notice>
                <FormActions className="mt-3">
                  <Button variant="primary" onClick={() => go('#/login')}>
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
      ar ? '١' : '1',
      ar ? 'حوّل المبلغ' : 'Transfer funds',
      ar
        ? 'اختار طريقة التحويل المناسبة من تحت وحوّل المبلغ اللي عايزه.'
        : 'Pick a configured transfer method below and send the amount.',
    ],
    [
      ar ? '٢' : '2',
      ar ? 'ارفع صورة الإيصال' : 'Upload receipt proof',
      ar
        ? 'قدّم طلب الشحن واكتب رقم العملية وارفع صورة واضحة للإيصال.'
        : 'Submit the recharge form with the reference and receipt screenshot.',
    ],
    [
      ar ? '٣' : '3',
      ar ? 'مراجعة وإضافة الرصيد' : 'Admin verifies & credits',
      ar
        ? 'الإدارة بتراجع الإيصال وتنزّل الرصيد في محفظتك، وبعدها تقدر تشترك في الكورس اللي تختاره.'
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
              <Loading text={t.loading} />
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
              className="mt-5 rounded-2xl border-primary/45 !p-6"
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
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-bold text-muted">
                  <IconShield size={14} className="text-primary-strong" />
                  <span>
                    {ar
                      ? 'بنراجع الطلبات يدويًا قبل ما الرصيد ينزل'
                      : 'Requests verified manually before credit'}
                  </span>
                </span>
              </div>
              <FormActions className="mt-6">
                <Button
                  disabled={!instructions?.length}
                  disabledReason={
                    instructionsError
                      ? {
                          ar: 'ما قدرناش نحمّل طرق التحويل. جرّب تاني.',
                          en: 'Transfer methods could not load. Please retry.',
                        }
                      : instructions === null
                        ? { ar: 'جاري التحميل…', en: 'Loading…' }
                        : {
                            ar: 'الشحن متوقف مؤقتًا دلوقتي.',
                            en: 'Recharge is temporarily unavailable.',
                          }
                  }
                  onClick={() => go('#/wallet/recharge')}
                >
                  <IconPlus size={17} />
                  <span>{t.rechargeNew}</span>
                </Button>
                <Button variant="secondary" onClick={() => go('#/courses')}>
                  <IconBook size={16} />
                  <span>{ar ? 'اختار كورسك بعد الشحن' : 'Choose your course after recharge'}</span>
                </Button>
                {returnPurchaseHash ? (
                  <Button
                    variant="primary"
                    data-testid="wallet-return-to-purchase"
                    onClick={() => go(returnPurchaseHash)}
                  >
                    <IconArrowEnd size={16} />
                    <span>{ar ? 'ارجع اشتري الكورس دلوقتي' : 'Return to buy course now'}</span>
                  </Button>
                ) : null}
                <Button variant="secondary" onClick={() => go('#/purchases')}>
                  <IconReceipt size={16} />
                  <span>{t.purchaseHistory}</span>
                </Button>
              </FormActions>

              {user?.role === 'STUDENT' ? (
                <form
                  onSubmit={(e) => void redeemVoucher(e)}
                  className="mt-5 rounded-control border border-border bg-field/60 p-4"
                  data-testid="wallet-voucher-form"
                >
                  <label htmlFor="wallet-voucher-input" className="block text-xs font-extrabold text-ink">
                    {ar ? 'عندك كود شحن رصيد فوري؟' : 'Have a wallet top-up voucher?'}
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      id="wallet-voucher-input"
                      type="text"
                      dir="ltr"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                      placeholder={ar ? 'مثال: GIFT100' : 'e.g. GIFT100'}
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
                      {voucherBusy
                        ? ar
                          ? 'جاري الشحن…'
                          : 'Redeeming…'
                        : ar
                          ? 'شحن بالكود'
                          : 'Redeem voucher'}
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

          <h2 className="mt-8 section-title text-ink">{t.instructionsTitle}</h2>
          {instructions?.length === 0 ? (
            <div className="mt-3">
              <Notice kind="info">
                {ar
                  ? 'الشحن متوقف مؤقتًا دلوقتي. تواصل مع فريق الدعم.'
                  : 'Recharge is temporarily unavailable. Contact support.'}
              </Notice>
            </div>
          ) : null}
          {instructionsError !== null ? (
            <div className="mt-3">
              <Notice kind="error">{localizeCode(t, instructionsError)}</Notice>
            </div>
          ) : null}
          {instructions !== null && instructions.length > 0 ? (
            <div className="mt-3 grid gap-4 lg:grid-cols-2" data-testid="payment-methods">
              {instructions.map((channel) => (
                <PaymentDetails key={channel.channel} receiving={channel} stacked />
              ))}
            </div>
          ) : null}

          <h2 className="mt-8 section-title text-ink">{t.rechargeHistory}</h2>
          {requests.length === 0 && !loading ? (
            <div className="mt-3">
              <EmptyState text={t.rechargeEmpty} />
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
                    <p className="mt-0.5 truncate text-xs text-muted sm:text-sm">
                      {request.proofFilename}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted tabular-nums">
                      <IconClock size={13} />
                      <span>{displayDeadline(request.createdAt, lang)}</span>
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
                            {ar ? 'ابعت طلب جديد' : 'Submit new request'}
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
          <Pagination
            {...pagination}
            id="wallet-requests"
            onPage={setPage}
            onSize={setPageSize}
            disabled={loading}
          />
        </Container>
      </section>
    </main>
  );
}
