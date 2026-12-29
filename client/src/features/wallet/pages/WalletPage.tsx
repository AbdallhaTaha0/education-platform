import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch, ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { fetchMyPurchases } from '../../purchase/api/client';
import { Notice } from '../../../components/ui/Notice';
import { WalletSkeleton } from '../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { useWallet } from '../hooks/useWallet';
import { ReferralCard } from '../components/ReferralCard';
import { WalletBalanceCard } from '../components/WalletBalanceCard';
import { WalletPaymentMethods } from '../components/WalletPaymentMethods';
import { WalletHistorySection } from '../components/WalletHistorySection';
import { readReturnPurchaseHash } from '../components/rechargeHelpers';

export function WalletPage({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const returnPurchaseHash = readReturnPurchaseHash();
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
  const [txAttempt, setTxAttempt] = useState(0);

  useEffect(() => {
    if (walletTab !== 'transactions' || (txRows !== null && txAttempt === 0)) return;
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
  }, [walletTab, txAttempt]);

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
      const egp = (res.data.creditedPiastres / 100).toFixed(
        res.data.creditedPiastres % 100 === 0 ? 0 : 2,
      );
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

  const pendingTotal = requests
    .filter((r) => r.status === 'PENDING')
    .reduce((sum, r) => sum + r.amountPiastres, 0);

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
            <WalletBalanceCard
              wallet={wallet}
              pendingTotal={pendingTotal}
              totalRequests={pagination.total}
              instructions={instructions}
              instructionsError={instructionsError}
              returnPurchaseHash={returnPurchaseHash}
              isStudent={user?.role === 'STUDENT'}
              voucherCode={voucherCode}
              voucherBusy={voucherBusy}
              voucherMsg={voucherMsg}
              onVoucherCodeChange={setVoucherCode}
              onRedeemVoucher={(e) => void redeemVoucher(e)}
              go={go}
            />
          ) : null}

          <WalletPaymentMethods
            instructions={instructions}
            instructionsError={instructionsError}
          />

          <WalletHistorySection
            walletTab={walletTab}
            onTabChange={setWalletTab}
            requests={requests}
            loading={loading}
            instructions={instructions}
            pagination={pagination}
            onPage={setPage}
            onPageSize={setPageSize}
            txRows={txRows}
            txLoading={txLoading}
            txError={txError}
            onRetryTx={() => setTxAttempt((n) => n + 1)}
            go={go}
          />

          <ReferralCard />
        </Container>
      </section>
    </main>
  );
}
