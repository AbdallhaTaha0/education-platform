import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { Money } from '../../wallet/components/Money';
import type { AppliedCoupon } from './PurchaseSummaryList';

interface PurchaseCouponBoxProps {
  couponInput: string;
  appliedCoupon: AppliedCoupon | null;
  couponError: string;
  couponBusy: boolean;
  ar: boolean;
  onInputChange: (value: string) => void;
  onApply: () => void;
  onRemove: () => void;
}

export function PurchaseCouponBox({
  couponInput,
  appliedCoupon,
  couponError,
  couponBusy,
  ar,
  onInputChange,
  onApply,
  onRemove,
}: PurchaseCouponBoxProps): JSX.Element {
  return (
    <div className="mt-3 rounded-control border border-border bg-field/60 p-3 sm:mt-4 sm:p-3.5">
      <label htmlFor="purchase-coupon-input" className="block text-xs font-bold text-ink">
        {ar ? 'هل لديك كود خصم؟' : 'Have a promo coupon?'}
      </label>
      {appliedCoupon ? (
        <div
          role="status"
          data-testid="purchase-coupon-applied"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-success-fg/30 bg-success-bg px-3 py-2 text-xs font-bold text-success-fg"
        >
          <span>
            {ar ? (
              <>
                ✓ تم تطبيق <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — وفّرت{' '}
                <Money piastres={appliedCoupon.discountPiastres} />
              </>
            ) : (
              <>
                ✓ Applied <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — saved{' '}
                <Money piastres={appliedCoupon.discountPiastres} />
              </>
            )}
          </span>
          <button
            type="button"
            data-testid="purchase-coupon-remove"
            onClick={onRemove}
            className="min-h-[44px] rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-extrabold text-error-fg transition-colors hover:border-error-fg/50"
          >
            {ar ? 'إزالة ×' : 'Remove ×'}
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!couponBusy && couponInput.trim()) onApply();
          }}
          className="mt-2 flex flex-wrap gap-2"
        >
          <input
            id="purchase-coupon-input"
            type="text"
            dir={couponInput ? 'ltr' : undefined}
            value={couponInput}
            onChange={(e) => onInputChange(e.target.value.toUpperCase())}
            placeholder={ar ? 'أدخل كود الخصم' : 'Enter promo code'}
            data-testid="purchase-coupon-input"
            className={`${textInputClassName(false, couponInput ? 'font-mono uppercase' : '')} min-w-[160px] flex-1`}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            data-testid="purchase-coupon-apply"
            disabled={couponBusy || !couponInput.trim()}
          >
            {couponBusy ? (ar ? 'جاري التحقق…' : 'Checking…') : ar ? 'تطبيق الكود' : 'Apply'}
          </Button>
        </form>
      )}
      {couponError ? (
        <p role="alert" className="mt-2 text-xs font-bold text-error-fg">
          {couponError}
        </p>
      ) : null}
    </div>
  );
}
