import { useLang } from '../../../i18n';
import {
  displayDeadline,
  gradeFullLabel,
  type AccessMode,
  type CanonicalGrade,
} from '../../academic/model';
import { Money } from '../../wallet/components/Money';

export interface AppliedCoupon {
  code: string;
  discountPiastres: number;
  finalPricePiastres: number;
}

interface PurchaseSummaryListProps {
  grade: string | null | undefined;
  mismatchStudentGrade: CanonicalGrade | null;
  price: number;
  finalPrice: number;
  appliedCoupon: AppliedCoupon | null;
  mode: AccessMode;
  duration: number | null;
  deadline: string | null;
  balance: number | null;
  short: boolean;
}

export function PurchaseSummaryList({
  grade,
  mismatchStudentGrade,
  price,
  finalPrice,
  appliedCoupon,
  mode,
  duration,
  deadline,
  balance,
  short,
}: PurchaseSummaryListProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const estimatedEndIso =
    mode === 'DURATION' && duration !== null
      ? new Date(Date.now() + duration * 24 * 60 * 60 * 1000).toISOString()
      : null;

  return (
    <dl className="mt-3.5 divide-y divide-border/70 rounded-control border border-border bg-field px-3.5 sm:mt-5 sm:px-4">
      {grade ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
          <dt className="shrink-0 text-sm text-muted">{ar ? 'الصف الدراسي' : 'Grade level'}</dt>
          <dd className="flex flex-wrap items-center justify-end gap-2 text-end text-sm font-extrabold text-ink">
            <span>{gradeFullLabel(grade, lang)}</span>
            {mismatchStudentGrade ? (
              <span className="rounded-md border border-error-fg/50 bg-error-bg px-2 py-0.5 text-xs font-extrabold text-error-fg">
                {ar
                  ? `صفك: ${gradeFullLabel(mismatchStudentGrade, lang)}`
                  : `Yours: ${gradeFullLabel(mismatchStudentGrade, lang)}`}
              </span>
            ) : null}
          </dd>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
        <dt className="shrink-0 text-sm text-muted">{t.priceLabel}</dt>
        <dd className="text-lg font-extrabold text-ink">
          {price === 0 ? (
            ar ? 'مجاني' : 'Free'
          ) : appliedCoupon ? (
            <span className="inline-flex flex-wrap items-baseline gap-2">
              <span className="text-sm font-semibold text-muted line-through">
                <Money piastres={price} />
              </span>
              <span className="text-primary-strong">
                {appliedCoupon.finalPricePiastres === 0
                  ? ar ? 'مجاني بالكوبون' : 'Free with coupon'
                  : <Money piastres={appliedCoupon.finalPricePiastres} />}
              </span>
            </span>
          ) : (
            <Money piastres={price} />
          )}
        </dd>
      </div>
      {appliedCoupon ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
          <dt className="shrink-0 text-sm text-muted">
            {ar ? 'خصم الكوبون' : 'Coupon discount'} (
            <bdi dir="ltr" className="font-mono font-bold text-ink">
              {appliedCoupon.code}
            </bdi>
            )
          </dt>
          <dd className="font-extrabold text-success-fg">
            -<Money piastres={appliedCoupon.discountPiastres} />
          </dd>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
        <dt className="shrink-0 text-sm text-muted">{t.durationLabel}</dt>
        <dd className="text-end text-sm font-bold text-ink">
          {mode === 'UNTIL_REMOVAL'
            ? ar
              ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
              : 'No expiry, until permanent course removal'
            : duration !== null
              ? `${duration} ${t.daysUnit}`
              : deadline
                ? (
                  <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                    {displayDeadline(deadline, lang)} ({ar ? 'القاهرة' : 'Cairo'})
                  </span>
                )
                : t.planUnavailable}
        </dd>
      </div>
      {estimatedEndIso ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
          <dt className="shrink-0 text-sm text-muted">
            {ar ? 'بداية ونهاية الوصول' : 'Access window'}
          </dt>
          <dd className="text-end text-xs font-semibold text-ink/90 sm:text-sm">
            <span>{ar ? 'يبدأ فور التأكيد · حتى ' : 'Starts on confirmation · until '}</span>
            <span dir={ar ? 'rtl' : 'ltr'} className="inline-block font-bold text-ink">
              {displayDeadline(estimatedEndIso, lang)}
            </span>
            <span className="text-muted"> ({ar ? 'القاهرة' : 'Cairo'})</span>
          </dd>
        </div>
      ) : null}
      {price > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
          <dt className="shrink-0 text-sm text-muted">{t.walletBalance}</dt>
          <dd className={`font-bold ${short ? 'text-error-fg' : 'text-ink'}`}>
            {balance !== null ? <Money piastres={balance} /> : '…'}
          </dd>
        </div>
      ) : null}
      {price > 0 && balance !== null && !short ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
          <dt className="shrink-0 text-sm text-muted">{t.balanceAfter}</dt>
          <dd className="font-extrabold text-primary-strong">
            <Money piastres={balance - finalPrice} />
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
