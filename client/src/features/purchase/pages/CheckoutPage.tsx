import { useEffect, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import {
  IconArrowEnd,
  IconClock,
  IconLock,
  IconPackage,
  IconShield,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { PaymentBadges } from '../../../components/ui/PaymentBadges';
import { useLang } from '../../../i18n';
import { publicHref } from '../../../seo/paths';
import { displayDeadline, type AccessMode } from '../../academic/model';
import { packageReview, type SchoolPackage } from '../../academic/api';
import { fetchPublicPlan } from '../../catalog/api/client';
import { formatEgp } from '../../catalog/types/models';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { createPaymobCheckout, fetchPaymobConfig } from '../api/paymob';

type TargetType = 'course' | 'package';

interface CheckoutItem {
  type: TargetType;
  id: string;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  accessLabelAr: string;
  accessLabelEn: string;
}

function planAccessLabel(
  mode: AccessMode,
  durationDays: number | null,
  accessEndsAt: string | null,
  lang: 'ar' | 'en',
): string {
  const ar = lang === 'ar';
  if (mode === 'UNTIL_REMOVAL') return ar ? 'وصول مستمر بدون تاريخ انتهاء' : 'Access with no fixed expiry';
  if (mode === 'TERM_END') {
    const deadline = accessEndsAt ? displayDeadline(accessEndsAt, lang) : '';
    return ar ? `حتى نهاية الترم${deadline ? ` (${deadline})` : ''}` : `Until end of term${deadline ? ` (${deadline})` : ''}`;
  }
  if (mode === 'YEAR_END') {
    const deadline = accessEndsAt ? displayDeadline(accessEndsAt, lang) : '';
    return ar ? `حتى نهاية العام الدراسي${deadline ? ` (${deadline})` : ''}` : `Until end of year${deadline ? ` (${deadline})` : ''}`;
  }
  if (durationDays !== null) return ar ? `لمدة ${durationDays} يومًا` : `For ${durationDays} days`;
  return ar ? 'اشتراك رقمي مسجّل' : 'Recorded digital access';
}

export function CheckoutPage({
  go,
  query,
}: {
  go: (hash: string) => void;
  query: URLSearchParams;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();

  const rawType = (query.get('type') ?? '').toLowerCase();
  const targetType: TargetType = rawType === 'package' ? 'package' : 'course';
  const targetId = (query.get('id') ?? '').trim();

  const [item, setItem] = useState<CheckoutItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [paymobEnabled, setPaymobEnabled] = useState(false);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPiastres: number;
    finalPricePiastres: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const currentHash = `#/checkout?type=${targetType}&id=${encodeURIComponent(targetId)}`;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError('');
    void (async () => {
      try {
        const cfgPromise = fetchPaymobConfig().catch(() => ({
          enabled: false,
          methods: [] as Array<'CARD' | 'WALLET'>,
        }));
        if (!targetId) {
          if (live) {
            setLoadError(ar ? 'لم يتم تحديد دورة أو باقة للدفع.' : 'No course or package selected for checkout.');
            setLoading(false);
          }
          return;
        }
        if (targetType === 'package') {
          const [pkgRes, cfg] = await Promise.all([
            apiFetch<{ data: { package: SchoolPackage } }>(`/catalog/packages/${encodeURIComponent(targetId)}`, {
              retryOnAuth: false,
            }),
            cfgPromise,
          ]);
          if (!live) return;
          const pkg = pkgRes.data.package;
          const endAr = displayDeadline(pkg.endsAt, 'ar');
          const endEn = displayDeadline(pkg.endsAt, 'en');
          setItem({
            type: 'package',
            id: pkg.id,
            titleAr: pkg.titleAr,
            titleEn: pkg.titleEn,
            pricePiastres: pkg.pricePiastres,
            accessLabelAr: `باقة 3 دورات — متاحة حتى ${endAr}`,
            accessLabelEn: `3-course package — access until ${endEn}`,
          });
          setPaymobEnabled(cfg.enabled);
        } else {
          const [planRes, cfg] = await Promise.all([fetchPublicPlan(targetId), cfgPromise]);
          if (!live) return;
          if (!planRes) {
            setLoadError(ar ? 'العرض المطلوب غير متاح حاليًا.' : 'The selected course offer is currently unavailable.');
          } else {
            const { course, plan } = planRes;
            setItem({
              type: 'course',
              id: plan.id,
              titleAr: course.titleAr,
              titleEn: course.titleEn,
              pricePiastres: plan.currentPricePiastres,
              accessLabelAr: planAccessLabel(plan.accessMode ?? 'DURATION', plan.durationDays, plan.accessEndsAt ?? null, 'ar'),
              accessLabelEn: planAccessLabel(plan.accessMode ?? 'DURATION', plan.durationDays, plan.accessEndsAt ?? null, 'en'),
            });
          }
          setPaymobEnabled(cfg.enabled);
        }
      } catch {
        if (live) {
          setLoadError(ar ? 'تعذّر تحميل بيانات الطلب حاليًا.' : 'Unable to load order details right now.');
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [targetType, targetId, ar]);

  const effectivePrice = item
    ? appliedCoupon
      ? appliedCoupon.finalPricePiastres
      : item.pricePiastres
    : 0;

  async function applyCoupon(): Promise<void> {
    const code = couponInput.trim().toUpperCase();
    if (!code || !item || couponBusy) return;
    if (status !== 'authenticated') {
      go(loginHashWithReturn(currentHash));
      return;
    }
    setCouponBusy(true);
    setCouponError('');
    try {
      if (item.type === 'package') {
        const res = await packageReview(item.id, code);
        setAppliedCoupon({
          code,
          discountPiastres: res.discountPiastres ?? 0,
          finalPricePiastres: res.effectivePricePiastres ?? res.pricePiastres,
        });
      } else {
        const res = await apiFetch<{
          data: { code: string; discountPiastres: number; finalPricePiastres: number };
        }>(`/coupons/preview?code=${encodeURIComponent(code)}&planId=${encodeURIComponent(item.id)}`, {
          retryOnAuth: false,
        });
        setAppliedCoupon({
          code: res.data.code,
          discountPiastres: res.data.discountPiastres,
          finalPricePiastres: res.data.finalPricePiastres,
        });
      }
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(
        err instanceof ApiError
          ? ar
            ? 'كود الخصم غير صالح أو منتهي الصلاحية.'
            : 'Coupon code is invalid or expired.'
          : ar
            ? 'تعذّر التحقق من الكوبون.'
            : 'Could not validate coupon.',
      );
    } finally {
      setCouponBusy(false);
    }
  }

  async function handlePay(): Promise<void> {
    if (!item || submitting) return;
    setSubmitError('');
    if (!acceptedPolicies) {
      setSubmitError(
        ar
          ? 'يرجى الموافقة على الشروط والأحكام وسياسة الاسترجاع والتوصيل أولًا.'
          : 'Please agree to the Terms & Conditions, Refund, and Delivery policies first.',
      );
      return;
    }
    if (status !== 'authenticated') {
      go(loginHashWithReturn(currentHash));
      return;
    }
    if (user?.role !== 'STUDENT') {
      setSubmitError(
        ar ? 'إتمام الشراء متاح لحسابات الطلاب فقط.' : 'Checkout is available to student accounts only.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await createPaymobCheckout({
        targetType: item.type === 'package' ? 'PACKAGE' : 'COURSE_PLAN',
        targetId: item.id,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
      });
      window.location.assign(result.checkoutUrl);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'SERVICE_ERROR';
      setSubmitError(
        code === 'PAYMOB_NOT_CONFIGURED'
          ? ar
            ? 'الدفع الإلكتروني عبر Paymob قيد التفعيل بعد مراجعة الموقع. يرجى المحاولة لاحقًا.'
            : 'Online payment via Paymob is awaiting activation after website review. Please check back shortly.'
          : code === 'COURSE_ALREADY_SUBSCRIBED'
            ? ar
              ? 'لديك اشتراك نشط بالفعل في هذه الدورة.'
              : 'You already have an active subscription to this course.'
            : code === 'PAYMOB_ZERO_AMOUNT'
              ? ar
                ? 'هذا العرض مجاني ولا يحتاج إلى بوابة دفع.'
                : 'This offer is free and does not require payment.'
              : ar
                ? 'تعذّر إنشاء جلسة الدفع عبر Paymob. يرجى المحاولة مرة أخرى.'
                : 'Unable to start Paymob checkout. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Container>
      <main id="main" className="mx-auto max-w-5xl space-y-6 py-8 text-start md:py-12">
        <div className="space-y-1.5">
          <h1 className="page-title text-ink">{ar ? 'إتمام الشراء (Checkout)' : 'Checkout'}</h1>
          <p className="text-sm text-muted sm:text-base">
            {ar
              ? 'ادفع إلكترونيًا بأمان عبر Paymob بالجنيه المصري (EGP). تسليم رقمي فوري بدون رسوم شحن.'
              : 'Pay securely online via Paymob in EGP. Instant digital delivery with zero shipping fees.'}
          </p>
        </div>

        {loading ? (
          <Loading text={ar ? 'جاري تحميل تفاصيل الطلب…' : 'Loading checkout details…'} />
        ) : loadError || !item ? (
          <Card elevated className="space-y-4 rounded-2xl !p-6">
            <Notice kind="error">{loadError || (ar ? 'الطلب غير موجود.' : 'Order not found.')}</Notice>
            <a
              href={publicHref('#/courses', lang)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
            >
              <span>{ar ? 'تصفّح الدورات والباقات' : 'Browse courses & packages'}</span>
              <IconArrowEnd size={16} />
            </a>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.25fr_0.95fr]">
            <div className="space-y-5">
              <Card elevated className="space-y-4 rounded-2xl !p-5 sm:!p-6">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                  <IconLock size={18} />
                  <span>{ar ? 'الدفع الإلكتروني عبر Paymob' : 'Online Payment via Paymob'}</span>
                </h2>

                <div className="rounded-xl border border-primary bg-primary/10 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-ink">
                      {ar
                        ? 'البطاقات البنكية والمحافظ الإلكترونية (Visa / Mastercard / Meeza)'
                        : 'Bank Cards & Mobile Wallets (Visa / Mastercard / Meeza)'}
                    </span>
                    {!paymobEnabled ? (
                      <span className="rounded-full border border-pending-fg/40 bg-pending-bg px-2.5 py-0.5 text-[11px] font-bold text-pending-fg">
                        {ar ? 'قيد التفعيل' : 'Awaiting activation'}
                      </span>
                    ) : null}
                  </div>
                  <PaymentBadges compact />
                  <p className="text-xs leading-relaxed text-muted">
                    {ar
                      ? 'سيتم تحويلك إلى صفحة الدفع المستضافة الآمنة من Paymob لإتمام السداد. لا نقوم بتخزين بيانات بطاقتك على خوادمنا.'
                      : 'You will be redirected to Paymob’s secure hosted checkout page. FAYQ never stores your card details.'}
                  </p>
                </div>

                {!paymobEnabled ? (
                  <Notice kind="pending">
                    {ar
                      ? 'بوابة الدفع الإلكتروني (Paymob) قيد المراجعة النهائية لتفعيل المعاملات المباشرة.'
                      : 'Paymob online payment gateway is currently undergoing initial website review before live activation.'}
                  </Notice>
                ) : null}
              </Card>

              <Card className="space-y-4 rounded-2xl !p-5 sm:!p-6">
                <h2 className="text-base font-extrabold text-ink">
                  {ar ? 'بيانات الطالب والفوترة' : 'Billing details'}
                </h2>
                {status === 'authenticated' && user ? (
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="rounded-control border border-border bg-field px-3.5 py-2.5">
                      <dt className="text-xs font-semibold text-muted">{ar ? 'الاسم' : 'Name'}</dt>
                      <dd className="mt-0.5 font-bold text-ink">{user.displayName}</dd>
                    </div>
                    <div className="rounded-control border border-border bg-field px-3.5 py-2.5">
                      <dt className="text-xs font-semibold text-muted">{ar ? 'البريد الإلكتروني' : 'Email'}</dt>
                      <dd dir="ltr" className="mt-0.5 break-all font-bold text-ink">{user.email}</dd>
                    </div>
                    <div className="rounded-control border border-border bg-field px-3.5 py-2.5">
                      <dt className="text-xs font-semibold text-muted">{ar ? 'رقم الهاتف' : 'Phone'}</dt>
                      <dd dir="ltr" className="mt-0.5 font-bold text-ink">{user.phone}</dd>
                    </div>
                    <div className="rounded-control border border-border bg-field px-3.5 py-2.5">
                      <dt className="text-xs font-semibold text-muted">{ar ? 'الدولة / العملة' : 'Country / Currency'}</dt>
                      <dd className="mt-0.5 font-bold text-ink">{ar ? 'مصر (EGP)' : 'Egypt (EGP)'}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-sm text-muted">
                    {ar
                      ? 'عند الضغط على «إتمام الدفع»، سيتم توجيهك لتسجيل الدخول أو إنشاء حساب طالب لربط الاشتراك بحسابك.'
                      : 'When you proceed to pay, you will be prompted to sign in or create a student account so access unlocks inside your account.'}
                  </p>
                )}
              </Card>
            </div>

            <aside className="space-y-4">
              <Card elevated className="space-y-5 rounded-2xl !p-5 sm:!p-6">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                  <IconPackage size={18} />
                  <span>{ar ? 'ملخّص الطلب' : 'Order summary'}</span>
                </h2>

                <div className="space-y-1.5 border-b border-border pb-4">
                  <p className="text-base font-extrabold text-ink">
                    {ar ? item.titleAr : item.titleEn}
                  </p>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <IconClock size={14} />
                    <span>{ar ? item.accessLabelAr : item.accessLabelEn}</span>
                  </p>
                </div>

                {item.pricePiastres > 0 ? (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void applyCoupon();
                    }}
                  >
                    <label htmlFor="checkout-coupon" className="text-xs font-bold text-muted">
                      {ar ? 'لديك كود خصم؟' : 'Have a coupon code?'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="checkout-coupon"
                        type="text"
                        dir="ltr"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder={ar ? 'أدخل الكود' : 'Enter code'}
                        className={textInputClassName(Boolean(couponError))}
                      />
                      <Button type="submit" variant="secondary" disabled={couponBusy || !couponInput.trim()}>
                        {ar ? 'تطبيق' : 'Apply'}
                      </Button>
                    </div>
                    {couponError ? <p className="text-xs font-semibold text-red-500">{couponError}</p> : null}
                    {appliedCoupon ? (
                      <p className="text-xs font-bold text-emerald-600">
                        {ar
                          ? `تم تطبيق الكوبون ${appliedCoupon.code} بخصم ${formatEgp(appliedCoupon.discountPiastres, 'ar')}`
                          : `Coupon ${appliedCoupon.code} applied (-${formatEgp(appliedCoupon.discountPiastres, 'en')})`}
                      </p>
                    ) : null}
                  </form>
                ) : null}

                <dl className="space-y-2 border-t border-border pt-4 text-sm tabular-nums">
                  <div className="flex items-center justify-between text-muted">
                    <dt>{ar ? 'السعر الأساسي' : 'Subtotal'}</dt>
                    <dd>{formatEgp(item.pricePiastres, lang)}</dd>
                  </div>
                  {appliedCoupon ? (
                    <div className="flex items-center justify-between text-emerald-600">
                      <dt>{ar ? 'الخصم' : 'Discount'}</dt>
                      <dd>-{formatEgp(appliedCoupon.discountPiastres, lang)}</dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between text-muted">
                    <dt>{ar ? 'التوصيل الرقمي' : 'Digital delivery'}</dt>
                    <dd>{ar ? 'مجاني (0 ج.م)' : 'Free (0 EGP)'}</dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-3 text-lg font-extrabold text-ink">
                    <dt>{ar ? 'الإجمالي المستحق' : 'Total due'}</dt>
                    <dd>{formatEgp(effectivePrice, lang)}</dd>
                  </div>
                </dl>

                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={acceptedPolicies}
                    onChange={(e) => setAcceptedPolicies(e.target.checked)}
                  />
                  <span>
                    {ar ? (
                      <>
                        أوافق على{' '}
                        <a href={publicHref('#/terms', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          الشروط والأحكام
                        </a>{' '}
                        و
                        <a href={publicHref('#/refunds', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          سياسة الاسترجاع
                        </a>{' '}
                        و
                        <a href={publicHref('#/delivery', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          سياسة التوصيل الرقمي
                        </a>
                        .
                      </>
                    ) : (
                      <>
                        I agree to the{' '}
                        <a href={publicHref('#/terms', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          Terms &amp; Conditions
                        </a>
                        ,{' '}
                        <a href={publicHref('#/refunds', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          Refund Policy
                        </a>
                        , and{' '}
                        <a href={publicHref('#/delivery', lang)} className="font-bold text-primary-strong underline underline-offset-2">
                          Digital Delivery Policy
                        </a>
                        .
                      </>
                    )}
                  </span>
                </label>

                {submitError ? <Notice kind="error">{submitError}</Notice> : null}

                <Button
                  className="w-full"
                  disabled={submitting || (effectivePrice > 0 && !paymobEnabled && status === 'authenticated')}
                  onClick={() => void handlePay()}
                >
                  {submitting
                    ? ar
                      ? 'جاري التحويل إلى Paymob…'
                      : 'Redirecting to Paymob…'
                    : status === 'anonymous'
                      ? ar
                        ? `سجّل الدخول للدفع — ${formatEgp(effectivePrice, 'ar')}`
                        : `Sign in to pay — ${formatEgp(effectivePrice, 'en')}`
                      : ar
                        ? `ادفع الآن عبر Paymob — ${formatEgp(effectivePrice, 'ar')}`
                        : `Pay now with Paymob — ${formatEgp(effectivePrice, 'en')}`}
                </Button>

                <p className="flex items-center justify-center gap-1.5 text-center text-[11px] font-semibold text-muted">
                  <IconShield size={13} />
                  <span>
                    {ar ? 'دفع مشفّر عبر HTTPS · لا نخزن بيانات البطاقة' : 'Encrypted HTTPS checkout · Zero card storage'}
                  </span>
                </p>
              </Card>
            </aside>
          </div>
        )}
      </main>
    </Container>
  );
}
