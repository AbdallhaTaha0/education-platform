import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { IconWallet } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { localizeCode, useLang } from '../../../i18n';
import { Money } from '../../wallet/components/Money';

interface PurchaseInsufficientFundsProps {
  pendingCount: number;
  pendingTotal: number;
  shortfall: number | null;
  pendingCoversShortfall: boolean;
  go: (hash: string) => void;
}

export function PurchaseInsufficientFunds({
  pendingCount,
  pendingTotal,
  shortfall,
  pendingCoversShortfall,
  go,
}: PurchaseInsufficientFundsProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  return (
    <div className="mt-5 space-y-3">
      {pendingCount > 0 ? (
        <div
          role="status"
          data-testid="purchase-pending-recharge-notice"
          className="rounded-control border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-ink"
        >
          <p className="font-bold text-primary-strong">
            {ar
              ? 'يوجد طلب شحن قيد المراجعة بالفعل'
              : 'You already have a pending recharge request'}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
            {ar ? (
              <>
                يوجد طلب شحن بمبلغ{' '}
                <strong className="text-ink">
                  <Money piastres={pendingTotal} />
                </strong>{' '}
                قيد المراجعة حاليًا — لا حاجة لإجراء تحويل جديد. فور اعتماده سيصلك إشعار ويمكنك إتمام الاشتراك مباشرة.
              </>
            ) : (
              <>
                A recharge of{' '}
                <strong className="text-ink">
                  <Money piastres={pendingTotal} />
                </strong>{' '}
                is already under admin review — no need to transfer again. Once approved, enrollment unlocks right away.
              </>
            )}
          </p>
        </div>
      ) : null}
      {shortfall !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-pending-fg/50 bg-pending-bg px-4 py-3 text-sm font-bold text-pending-fg">
          <span className="inline-flex items-center gap-2">
            <IconWallet size={17} />
            <span>
              {ar
                ? 'رصيدك غير كافٍ — المبلغ المطلوب لإتمام الاشتراك'
                : 'Insufficient balance — amount needed to enroll'}
            </span>
          </span>
          <Money piastres={shortfall} className="text-base font-extrabold" />
        </div>
      ) : (
        <Notice kind="info" inline>
          {localizeCode(t, 'INSUFFICIENT_FUNDS')}
        </Notice>
      )}
      <FormActions className="mt-3">
        {pendingCoversShortfall ? (
          <Button data-testid="purchase-view-recharge-status" onClick={() => go('#/wallet')}>
            <IconWallet size={16} />
            <span>{ar ? 'متابعة حالة طلب الشحن' : 'View recharge status'}</span>
          </Button>
        ) : (
          <Button
            data-testid="purchase-go-recharge"
            onClick={() => {
              try {
                window.sessionStorage.setItem('fayq_return_purchase_hash', window.location.hash);
              } catch {
                /* ignore */
              }
              go(
                shortfall !== null && shortfall > 0
                  ? `#/wallet/recharge?amount=${Math.ceil(shortfall / 100)}`
                  : '#/wallet/recharge',
              );
            }}
          >
            <IconWallet size={16} />
            <span>{t.goRecharge}</span>
          </Button>
        )}
        <Button variant="secondary" onClick={() => go('#/courses')}>
          {t.cancel}
        </Button>
      </FormActions>
    </div>
  );
}
