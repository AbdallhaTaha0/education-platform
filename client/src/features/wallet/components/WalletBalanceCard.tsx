import type { FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import {
  IconArrowEnd,
  IconPlus,
  IconReceipt,
  IconShield,
  IconWallet,
} from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { formatNumber } from '../../../utils/format';
import { displayDeadline } from '../../academic/model';
import type { PaymentInstruction, WalletView } from '../types/models';
import { Money } from './Money';

interface WalletBalanceCardProps {
  wallet: WalletView;
  pendingTotal: number;
  totalRequests: number;
  instructions: PaymentInstruction[] | null;
  instructionsError: string | null;
  returnPurchaseHash: string | null;
  isStudent: boolean;
  voucherCode: string;
  voucherBusy: boolean;
  voucherMsg: { kind: 'success' | 'error'; text: string } | null;
  onVoucherCodeChange: (value: string) => void;
  onRedeemVoucher: (event: FormEvent) => void;
  go: (hash: string) => void;
}

export function WalletBalanceCard({
  wallet,
  pendingTotal,
  totalRequests,
  instructions,
  instructionsError,
  returnPurchaseHash,
  isStudent,
  voucherCode,
  voucherBusy,
  voucherMsg,
  onVoucherCodeChange,
  onRedeemVoucher,
  go,
}: WalletBalanceCardProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  return (
    <Card tone="elevated" elevated className="fayq-fade-in mt-5 rounded-2xl border-primary/45 !p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
            <IconWallet size={16} className="text-primary-strong" />
            <span>{t.walletBalance}</span>
          </p>
          <p className="mt-2 select-none text-4xl font-extrabold text-primary-strong sm:text-5xl">
            <Money piastres={wallet.balancePiastres} />
          </p>
          {pendingTotal > 0 ? (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-pending-fg/45 bg-pending-bg px-3 py-1 text-xs font-bold tabular-nums text-pending-fg">
              <span>{ar ? 'قيد المراجعة:' : 'Pending review:'}</span>
              <Money piastres={pendingTotal} />
            </p>
          ) : null}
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
            {formatNumber(totalRequests, ar)}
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
                ? ar ? 'العودة لشراء الباقة الآن' : 'Return to buy package now'
                : ar ? 'العودة لشراء الكورس الآن' : 'Return to buy course now'}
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

      {isStudent ? (
        <form
          onSubmit={onRedeemVoucher}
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
              onChange={(e) => onVoucherCodeChange(e.target.value.toUpperCase())}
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
                  ? ar ? 'جاري الشحن…' : 'Redeeming…'
                  : ar ? 'شحن بالكود' : 'Redeem voucher'}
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
  );
}
