import type { FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { Field, textInputClassName } from '../../../components/ui/Field';

export type CouponDiscountType = 'PERCENT' | 'FIXED_PIASTRES' | 'WALLET_CREDIT_PIASTRES';

interface CouponCreateFormProps {
  ar: boolean;
  code: string;
  setCode: (val: string) => void;
  discountType: CouponDiscountType;
  setDiscountType: (val: CouponDiscountType) => void;
  discountInput: string;
  setDiscountInput: (val: string) => void;
  maxUses: string;
  setMaxUses: (val: string) => void;
  expiresAt: string;
  setExpiresAt: (val: string) => void;
  couponBusy: boolean;
  onSubmit: (event: FormEvent) => Promise<void>;
}

export function CouponCreateForm(props: CouponCreateFormProps): JSX.Element {
  const {
    ar, code, setCode, discountType, setDiscountType, discountInput, setDiscountInput,
    maxUses, setMaxUses, expiresAt, setExpiresAt, couponBusy, onSubmit,
  } = props;

  return (
    <Card className="rounded-2xl border-border bg-surface !p-5">
      <h2 className="mb-3 text-base font-extrabold text-ink">
        {ar ? 'إنشاء كوبون خصم جديد' : 'Create new promo coupon'}
      </h2>
      <form onSubmit={(e) => void onSubmit(e)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
        <Field id="coupon-type" label={ar ? 'نوع الكود' : 'Type'} className="!mb-0">
          <FayqSelect
            id="coupon-type"
            value={discountType}
            onChange={(val) => setDiscountType(val as CouponDiscountType)}
            options={[
              { value: 'PERCENT', label: ar ? 'نسبة مئوية (%)' : 'Percentage (%)' },
              { value: 'FIXED_PIASTRES', label: ar ? 'مبلغ ثابت (ج.م)' : 'Fixed amount (EGP)' },
              { value: 'WALLET_CREDIT_PIASTRES', label: ar ? 'شحن محفظة (ج.م)' : 'Wallet credit (EGP)' },
            ]}
          />
        </Field>
        <Field
          id="coupon-value"
          label={
            discountType === 'PERCENT'
              ? ar ? 'النسبة (%)' : 'Percent (%)'
              : ar ? 'القيمة (ج.م)' : 'Amount (EGP)'
          }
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
          <FayqDatePicker id="coupon-exp" value={expiresAt} onChange={setExpiresAt} />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <Button type="submit" variant="admin" size="sm" disabled={couponBusy}>
            {couponBusy ? (ar ? 'جاري الحفظ…' : 'Saving…') : ar ? 'إنشاء الكوبون' : 'Create coupon'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
