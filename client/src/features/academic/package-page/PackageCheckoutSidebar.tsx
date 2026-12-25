import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconArrowEnd, IconClock, IconPackage } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { publicHref } from '../../../seo/paths';
import { formatEgp } from '../../catalog/types/models';
import { loginHashWithReturn } from '../../identity/loginReturn';
import type { SchoolPackage } from '../api';
import { GradeMismatchBanner } from '../GradeBadge';
import { displayDeadline, type CanonicalGrade } from '../model';
import type { AppliedPackageCoupon } from './usePackageCheckout';

interface PackageCheckoutSidebarProps {
  pkg: SchoolPackage;
  slotsCount: number;
  savingsPiastres: number;
  isPresale: boolean;
  effectiveMismatch: { studentGrade: CanonicalGrade; targetGrade: CanonicalGrade } | null;
  error: string;
  status: string;
  userRole?: string;
  balance: number | null;
  reviewReady: boolean;
  busy: boolean;
  couponInput: string;
  setCouponInput: (val: string) => void;
  couponBusy: boolean;
  couponError: string;
  appliedCoupon: AppliedPackageCoupon | null;
  onRemoveCoupon: () => void;
  onApplyCoupon: () => Promise<void>;
  onPurchaseClick: () => void;
}

export function PackageCheckoutSidebar(props: PackageCheckoutSidebarProps): JSX.Element {
  const {
    pkg, slotsCount, savingsPiastres, isPresale, effectiveMismatch, error,
    status, userRole, balance, reviewReady, busy, couponInput, setCouponInput,
    couponBusy, couponError, appliedCoupon, onRemoveCoupon, onApplyCoupon, onPurchaseClick,
  } = props;
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const effectivePrice = appliedCoupon ? appliedCoupon.finalPricePiastres : pkg.pricePiastres;

  return (
    <aside id="package-checkout" className="min-w-0 scroll-mt-24 lg:sticky lg:top-24">
      <Card elevated className="rounded-2xl border-border-strong bg-surface !p-5 text-start tabular-nums sm:!p-6">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <IconPackage size={17} className="text-primary-strong" />
          <span>{ar ? 'ملخص الباقة والاشتراك' : 'Package summary'}</span>
        </h2>
        {effectiveMismatch ? (
          <GradeMismatchBanner
            studentGrade={effectiveMismatch.studentGrade}
            targetGrade={effectiveMismatch.targetGrade}
            itemType="package"
            lang={lang}
            className="mt-4"
          />
        ) : null}
        {!pkg.available ? (
          <div className="mt-4 space-y-4">
            <Notice kind="info">
              {ar ? 'هذه الباقة غير متاحة للشراء حاليًا.' : 'This package is not currently available for purchase.'}
            </Notice>
            <a href={publicHref('#/courses', lang)} className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed">
              <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span><IconArrowEnd size={18} />
            </a>
          </div>
        ) : error === 'ALREADY_SUBSCRIBED' ? (
          <div className="mt-4 space-y-4" data-testid="package-already-owned">
            <Notice kind="success">
              {ar ? 'اشتراكك في هذه الباقة أو جميع كورساتها نشط بالفعل. يمكنك المتابعة من صفحة دوراتي.' : 'You already have active access to this package or all of its courses. Continue from My learning.'}
            </Notice>
            <a href="#/dashboard" className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed">
              <span>{ar ? 'افتح دوراتي' : 'Open my learning'}</span><IconArrowEnd size={18} />
            </a>
          </div>
        ) : (
          <>
            <dl className="mt-4 divide-y divide-border tabular-nums">
              <div className="pb-3">
                <dt className="text-xs font-semibold text-muted">{t.priceLabel}</dt>
                <dd className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                  {appliedCoupon ? (
                    <span className="inline-flex flex-wrap items-baseline gap-2">
                      <span className="text-base font-semibold text-muted line-through">{formatEgp(pkg.pricePiastres, lang)}</span>
                      <span className="text-primary-strong">
                        {appliedCoupon.finalPricePiastres === 0 ? (ar ? 'مجاني بالكوبون' : 'Free with coupon') : formatEgp(appliedCoupon.finalPricePiastres, lang)}
                      </span>
                    </span>
                  ) : formatEgp(pkg.pricePiastres, lang)}
                </dd>
                {savingsPiastres > 0 && !appliedCoupon && !isPresale ? (
                  <p className="mt-1.5 text-xs font-bold tabular-nums text-success-fg">
                    {ar ? `إجمالي الدورات منفردة ${formatEgp(pkg.pricePiastres + savingsPiastres, 'ar')} — وفّر ${formatEgp(savingsPiastres, 'ar')}` : `Separate total ${formatEgp(pkg.pricePiastres + savingsPiastres, 'en')} — Save ${formatEgp(savingsPiastres, 'en')}`}
                  </p>
                ) : !appliedCoupon ? (
                  <p className="mt-1.5 text-xs font-semibold text-muted">
                    {ar ? `تضم ${slotsCount || 3} شهور بسعر موحّد وموعد انتهاء مشترك.` : `Includes ${slotsCount || 3} specified months for one price and one shared end date.`}
                  </p>
                ) : null}
              </div>
              {appliedCoupon ? (
                <div className="py-3">
                  <dt className="text-xs font-semibold text-muted">
                    {ar ? 'خصم الكوبون' : 'Coupon discount'} (<bdi dir="ltr" className="font-mono font-bold text-ink">{appliedCoupon.code}</bdi>)
                  </dt>
                  <dd className="mt-1 text-sm font-extrabold tabular-nums text-success-fg">-{formatEgp(appliedCoupon.discountPiastres, lang)}</dd>
                </div>
              ) : null}
              <div className="py-3">
                <dt className="text-xs font-semibold text-muted">{ar ? 'موعد انتهاء جميع دورات الباقة' : 'All included courses end together'}</dt>
                <dd className="mt-1 flex items-center gap-1.5 text-sm font-bold tabular-nums text-ink">
                  <IconClock size={14} className="shrink-0 text-muted" />
                  <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">{displayDeadline(pkg.endsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})</span>
                </dd>
              </div>
              {balance !== null ? (
                <div className="pt-3">
                  <dt className="text-xs font-semibold text-muted">{t.walletBalance}</dt>
                  <dd className="mt-1 text-base font-extrabold tabular-nums text-ink">{formatEgp(balance, lang)}</dd>
                </div>
              ) : null}
            </dl>

            {status === 'authenticated' && userRole === 'STUDENT' && pkg.available && pkg.pricePiastres > 0 ? (
              <div className="mt-4 rounded-control border border-border bg-field/60 p-3.5">
                <label htmlFor="package-coupon-input" className="block text-xs font-bold text-ink">
                  {ar ? 'عندك كود خصم على الباقة؟' : 'Have a package promo coupon?'}
                </label>
                {appliedCoupon ? (
                  <div role="status" data-testid="package-coupon-applied" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-success-fg/30 bg-success-bg px-3 py-2 text-xs font-bold text-success-fg">
                    <span>
                      {ar ? <>✓ تم تطبيق <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — وفّرت {formatEgp(appliedCoupon.discountPiastres, lang)}</> : <>✓ Applied <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — saved {formatEgp(appliedCoupon.discountPiastres, lang)}</>}
                    </span>
                    <button type="button" data-testid="package-coupon-remove" onClick={onRemoveCoupon} className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-extrabold text-error-fg transition-colors hover:border-error-fg/50">
                      {ar ? 'إزالة ×' : 'Remove ×'}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => { e.preventDefault(); void onApplyCoupon(); }} className="mt-2 flex flex-wrap gap-2">
                    <input id="package-coupon-input" type="text" dir="ltr" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} placeholder={ar ? 'مثال: BUNDLE100' : 'e.g. BUNDLE100'} data-testid="package-coupon-input" className={`${textInputClassName(false, 'font-mono uppercase')} min-w-[140px] flex-1`} />
                    <Button type="submit" size="sm" variant="secondary" data-testid="package-coupon-apply" disabled={couponBusy || !couponInput.trim()}>
                      {couponBusy ? (ar ? 'جاري التحقق…' : 'Checking…') : ar ? 'تطبيق الكود' : 'Apply'}
                    </Button>
                  </form>
                )}
                {couponError ? <p role="alert" className="mt-2 text-xs font-bold text-error-fg">{couponError}</p> : null}
              </div>
            ) : null}

            <div className="mt-5">
              {status === 'anonymous' ? (
                <div className="space-y-3">
                  <a className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed" href={loginHashWithReturn(`#/package/${encodeURIComponent(pkg.id)}`)}>
                    <span>{ar ? `سجّل الدخول للاشتراك — ${formatEgp(pkg.pricePiastres, 'ar')}` : `Sign in to subscribe — ${formatEgp(pkg.pricePiastres, 'en')}`}</span>
                    <IconArrowEnd size={18} />
                  </a>
                  <p className="text-xs leading-relaxed text-muted">
                    {ar ? 'يُؤكّد الاشتراك من محفظتك بعد مراجعة الإدارة لطلب الشحن (فودافون كاش / إنستاباي).' : 'Enrollment is confirmed from your wallet after manual recharge approval (Vodafone Cash / InstaPay).'}
                  </p>
                </div>
              ) : userRole === 'ADMIN' ? (
                <Notice kind="info">{ar ? 'شراء الباقات متاح لحسابات الطلاب فقط.' : 'Package purchases are available to student accounts.'}</Notice>
              ) : balance !== null && balance < effectivePrice ? (
                <a
                  href={`#/wallet/recharge?amount=${Math.max(1, Math.ceil((effectivePrice - balance) / 100))}`}
                  onClick={() => {
                    try { window.sessionStorage.setItem('fayq_return_purchase_hash', `#/package/${encodeURIComponent(pkg.id)}`); } catch { /* ignore */ }
                  }}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                >
                  <span>{t.goRecharge}</span><IconArrowEnd size={18} />
                </a>
              ) : (
                <div className="space-y-3">
                  {balance !== null ? (
                    <div className="flex items-center justify-between rounded-control border border-border bg-field px-3 py-2 text-xs font-semibold tabular-nums">
                      <span className="text-muted">{ar ? 'رصيدك بعد الشراء' : 'Balance after purchase'}</span>
                      <span className="font-extrabold text-ink">{formatEgp(Math.max(0, balance - effectivePrice), lang)}</span>
                    </div>
                  ) : null}
                  <FormActions className="!mt-2">
                    <Button
                      className="w-full"
                      disabled={busy || !reviewReady}
                      disabledReason={busy ? undefined : { ar: 'استنّى لحظة لحد ما بيانات الباقة تتحمّل الأول قبل ما تأكّد الشراء.', en: 'Wait for the package review to load before confirming purchase.' }}
                      onClick={onPurchaseClick}
                    >
                      {busy ? t.loading : ar ? 'تأكيد شراء الباقة' : 'Confirm package purchase'}
                    </Button>
                  </FormActions>
                </div>
              )}
            </div>
          </>
        )}
      </Card>
    </aside>
  );
}
