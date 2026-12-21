import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import {
  IconArrowEnd,
  IconCheck,
  IconClock,
  IconLock,
  IconPackage,
  IconShield,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { PaymentBadges } from '../../../components/ui/PaymentBadges';
import { useLang } from '../../../i18n';
import { publicHref } from '../../../seo/paths';
import {
  displayDeadline,
  normalizeGrade,
  type AccessMode,
  type CanonicalGrade,
} from '../../academic/model';
import { buySchoolPackage, packageReview, type SchoolPackage } from '../../academic/api';
import { fetchPublicPlan } from '../../catalog/api/client';
import { formatEgp } from '../../catalog/types/models';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { fetchWallet } from '../../wallet/api/client';
import { GradeMismatchConfirmDialog } from '../components/GradeMismatchConfirmDialog';
import { newIdempotencyKey, purchaseCourse } from '../api/client';
import { createPaymobCheckout, fetchPaymobConfig } from '../api/paymob';

type TargetType = 'course' | 'package';
type PaymentMethod = 'paymob' | 'wallet';

interface CheckoutItem {
  type: TargetType;
  id: string;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  accessLabelAr: string;
  accessLabelEn: string;
  courseSlug?: string;
  packageVersion?: number;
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

export function extractGradeMismatchDetails(
  details: Record<string, unknown> | undefined,
): { studentGrade: CanonicalGrade; targetGrade: CanonicalGrade } | null {
  if (!details) return null;
  const studentGrade = normalizeGrade(String(details['studentGrade'] ?? ''));
  const rawTargetGrade =
    details['courseGrade'] ?? details['packageGrade'] ?? details['targetGrade'] ?? '';
  const targetGrade = normalizeGrade(String(rawTargetGrade));
  if (!studentGrade || !targetGrade) return null;
  return { studentGrade, targetGrade };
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
  const initialCoupon = (query.get('coupon') ?? '').trim().toUpperCase();

  const [item, setItem] = useState<CheckoutItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [paymobEnabled, setPaymobEnabled] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('paymob');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [couponInput, setCouponInput] = useState(initialCoupon);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPiastres: number;
    finalPricePiastres: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [successReceiptId, setSuccessReceiptId] = useState<string | null>(null);
  const [gradeMismatch, setGradeMismatch] = useState<{
    studentGrade: CanonicalGrade;
    targetGrade: CanonicalGrade;
  } | null>(null);
  const autoAppliedCouponRef = useRef(false);
  const inFlightRef = useRef(false);
  const idempotencyKey = useMemo(() => newIdempotencyKey(), [targetType, targetId, appliedCoupon?.code]);

  // Reset submit guard if the student returns via browser Back button (bfcache).
  useEffect(() => {
    const onPageShow = () => {
      inFlightRef.current = false;
      setSubmitting(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const currentHash = `#/checkout?type=${targetType}&id=${encodeURIComponent(targetId)}${appliedCoupon ? `&coupon=${encodeURIComponent(appliedCoupon.code)}` : ''}`;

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
            packageVersion: pkg.version,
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
              courseSlug: course.slug,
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

  useEffect(() => {
    if (status !== 'authenticated' || user?.role !== 'STUDENT') {
      setWalletBalance(null);
      return;
    }
    let live = true;
    void fetchWallet()
      .then((w) => {
        if (live) setWalletBalance(w.balancePiastres);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [status, user?.role]);

  const effectivePrice = item
    ? appliedCoupon
      ? appliedCoupon.finalPricePiastres
      : item.pricePiastres
    : 0;
  const isFree = item !== null && effectivePrice === 0;
  const canUseWalletCredit =
    !isFree &&
    status === 'authenticated' &&
    user?.role === 'STUDENT' &&
    walletBalance !== null &&
    walletBalance >= effectivePrice;

  // Fall back to Paymob if wallet balance can no longer cover the total.
  useEffect(() => {
    if (method === 'wallet' && !canUseWalletCredit) {
      setMethod('paymob');
    }
  }, [method, canUseWalletCredit]);

  const applyCoupon = useCallback(
    async (explicitCode?: string): Promise<void> => {
      const code = (explicitCode ?? couponInput).trim().toUpperCase();
      if (!code || !item || couponBusy) return;
      if (status !== 'authenticated') {
        go(loginHashWithReturn(`${currentHash}${currentHash.includes('?') ? '&' : '?'}coupon=${encodeURIComponent(code)}`));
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
        const errCode = err instanceof ApiError ? err.code : '';
        setCouponError(
          errCode === 'COUPON_WALLET_ONLY'
            ? ar
              ? 'هذا الكود قسيمة رصيد للمحفظة — استخدمه من صفحة المحفظة أولًا.'
              : 'This code is a wallet voucher. Redeem it on your Wallet page first.'
            : errCode === 'COUPON_ALREADY_USED'
              ? ar
                ? 'استخدمت هذا الكوبون من قبل.'
                : 'You have already used this coupon.'
              : errCode === 'COUPON_EXHAUSTED'
                ? ar
                  ? 'انتهى الحد الأقصى لاستخدام هذا الكوبون.'
                  : 'This coupon has reached its usage limit.'
                : err instanceof ApiError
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
    },
    [couponInput, item, couponBusy, status, go, currentHash, ar],
  );

  // Auto-apply ?coupon= forwarded from PackagePage once authenticated and item loaded.
  useEffect(() => {
    if (
      autoAppliedCouponRef.current ||
      !initialCoupon ||
      !item ||
      item.pricePiastres <= 0 ||
      status !== 'authenticated' ||
      user?.role !== 'STUDENT'
    ) {
      return;
    }
    autoAppliedCouponRef.current = true;
    void applyCoupon(initialCoupon);
  }, [initialCoupon, item, status, user?.role, applyCoupon]);

  async function handlePay(confirmGradeMismatch = false): Promise<void> {
    if (!item || submitting || inFlightRef.current) return;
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

    inFlightRef.current = true;
    setSubmitting(true);
    let redirecting = false;
    try {
      // Free offer / 100% coupon OR student explicitly paying with sufficient voucher/referral wallet credit.
      if (isFree || (method === 'wallet' && canUseWalletCredit)) {
        if (item.type === 'package') {
          const receipt = await buySchoolPackage(
            item.id,
            item.packageVersion ?? 1,
            idempotencyKey,
            appliedCoupon?.code,
            confirmGradeMismatch,
          );
          setGradeMismatch(null);
          setSuccessReceiptId(receipt.id);
        } else {
          const receipt = await purchaseCourse(
            item.id,
            idempotencyKey,
            appliedCoupon?.code,
            confirmGradeMismatch,
          );
          setGradeMismatch(null);
          setSuccessReceiptId(receipt.id);
        }
        return;
      }

      const result = await createPaymobCheckout({
        targetType: item.type === 'package' ? 'PACKAGE' : 'COURSE_PLAN',
        targetId: item.id,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
        ...(confirmGradeMismatch ? { confirmGradeMismatch: true } : {}),
      });
      redirecting = true;
      window.location.assign(result.checkoutUrl);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED') {
        const mismatch = extractGradeMismatchDetails(err.details);
        if (mismatch) {
          setGradeMismatch(mismatch);
          return;
        }
      }
      const isOffline =
        !(err instanceof ApiError) &&
        typeof navigator !== 'undefined' &&
        navigator.onLine === false;
      const isNetworkError = !(err instanceof ApiError);
      const code = err instanceof ApiError ? err.code : 'SERVICE_ERROR';
      setSubmitError(
        isOffline || isNetworkError
          ? ar
            ? 'انقطع الاتصال بالإنترنت. تأكّد من الشبكة وحاول مرة أخرى — لم يتم خصم أي مبلغ.'
            : 'Connection lost. Check your internet and try again — no duplicate charge was created.'
          : code === 'CHECKOUT_ALREADY_IN_PROGRESS'
            ? ar
              ? 'تم فتح جلسة دفع لهذا الطلب بالفعل قبل لحظات. انتظر بضع ثوانٍ أو أكمل في التبويب المفتوح.'
              : 'A checkout session for this item was just started. Please wait a few seconds or continue in your open payment tab.'
            : code === 'PAYMOB_NOT_CONFIGURED'
              ? ar
                ? 'الدفع الإلكتروني عبر Paymob قيد التفعيل بعد مراجعة الموقع. يرجى المحاولة لاحقًا.'
                : 'Online payment via Paymob is awaiting activation after website review. Please check back shortly.'
              : code === 'COURSE_ALREADY_SUBSCRIBED' || code === 'ALREADY_SUBSCRIBED'
                ? ar
                  ? 'لديك اشتراك نشط بالفعل في هذا المحتوى.'
                  : 'You already have an active subscription to this offer.'
                : code === 'INSUFFICIENT_FUNDS'
                  ? ar
                    ? 'رصيد محفظتك غير كافٍ لإتمام هذا الطلب. استخدم الدفع الإلكتروني عبر Paymob.'
                    : 'Your wallet credit is insufficient for this order. Please pay with Paymob.'
                  : code === 'PAYMOB_ZERO_AMOUNT'
                    ? ar
                      ? 'هذا العرض مجاني — اضغط تأكيد الاشتراك المجاني.'
                      : 'This offer is free — confirm free enrollment instead.'
                    : ar
                      ? 'تعذّر إتمام الطلب. يرجى المحاولة مرة أخرى.'
                      : 'Unable to complete checkout. Please try again.',
      );
    } finally {
      if (!redirecting) {
        inFlightRef.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <Container>
      <main id="main" className="mx-auto max-w-5xl space-y-6 py-8 pb-28 text-start md:py-12 lg:pb-12">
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
        ) : successReceiptId ? (
          <Card elevated className="space-y-5 rounded-2xl !p-6 sm:!p-8">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                <IconCheck size={20} />
              </span>
              <div className="space-y-1">
                <h2 className="text-xl font-extrabold text-ink">
                  {ar ? 'تم تأكيد اشتراكك بنجاح!' : 'Enrollment confirmed!'}
                </h2>
                <p className="text-sm text-muted">
                  {ar
                    ? `رقم الإيصال: ${successReceiptId}. تم تفعيل الوصول داخل حسابك مباشرة.`
                    : `Receipt ID: ${successReceiptId}. Access is now active in your account.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href={item.courseSlug ? `#/learn/${encodeURIComponent(item.courseSlug)}` : '#/dashboard'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
              >
                <span>{item.courseSlug ? (ar ? 'افتح الكورس الآن' : 'Open course now') : ar ? 'لوحة الطالب' : 'Go to dashboard'}</span>
                <IconArrowEnd size={16} />
              </a>
              <a
                href="#/purchases"
                className="inline-flex min-h-[44px] items-center rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
              >
                {ar ? 'سجل المشتريات' : 'Purchase history'}
              </a>
            </div>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.25fr_0.95fr]">
            <div className="space-y-5">
              <Card elevated className="space-y-4 rounded-2xl !p-5 sm:!p-6">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                  <IconLock size={18} />
                  <span>{isFree ? (ar ? 'تفعيل مجاني فوري' : 'Instant Free Enrollment') : ar ? 'الدفع الإلكتروني عبر Paymob' : 'Online Payment via Paymob'}</span>
                </h2>

                {isFree ? (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-ink">
                    {ar
                      ? 'الإجمالي المستحق 0 جنيه مصري (عرض مجاني أو كوبون خصم 100%). لا يلزم استخدام بوابة دفع.'
                      : 'Total due is 0 EGP (free offer or 100% discount coupon). No payment gateway needed.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                        method === 'paymob'
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-field hover:border-primary/50'
                      }`}
                    >
                      {canUseWalletCredit ? (
                        <input
                          type="radio"
                          name="payment-method"
                          className="mt-1"
                          checked={method === 'paymob'}
                          onChange={() => setMethod('paymob')}
                        />
                      ) : null}
                      <div className="min-w-0 flex-1 space-y-2.5">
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
                    </label>

                    {canUseWalletCredit && walletBalance !== null ? (
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                          method === 'wallet'
                            ? 'border-primary bg-primary/10'
                            : 'border-border bg-field hover:border-primary/50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="payment-method"
                          className="mt-1"
                          checked={method === 'wallet'}
                          onChange={() => setMethod('wallet')}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <span className="flex items-center gap-2 font-extrabold text-ink">
                            <IconWallet size={16} />
                            <span>
                              {ar
                                ? `استخدام رصيد محفظة FAYQ (${formatEgp(walletBalance, 'ar')})`
                                : `Pay with FAYQ Wallet credit (${formatEgp(walletBalance, 'en')})`}
                            </span>
                          </span>
                          <p className="text-xs text-muted">
                            {ar
                              ? 'يشمل رصيد قسائم الرصيد ومكافآت الدعوة المتوفرة في حسابك.'
                              : 'Uses existing voucher or referral credits already in your account.'}
                          </p>
                        </div>
                      </label>
                    ) : null}
                  </div>
                )}

                {!isFree && method === 'paymob' && !paymobEnabled ? (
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
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <span>
                          {ar
                            ? `تم تطبيق الكوبون ${appliedCoupon.code} بخصم ${formatEgp(appliedCoupon.discountPiastres, 'ar')}`
                            : `Coupon ${appliedCoupon.code} applied (-${formatEgp(appliedCoupon.discountPiastres, 'en')})`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            autoAppliedCouponRef.current = true;
                            setAppliedCoupon(null);
                            setCouponInput('');
                            setCouponError('');
                          }}
                          className="rounded border border-emerald-600/40 px-2 py-0.5 text-[11px] font-bold hover:bg-emerald-500/20"
                        >
                          {ar ? 'إزالة' : 'Remove'}
                        </button>
                      </div>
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
                  disabled={
                    submitting ||
                    (!isFree && method === 'paymob' && !paymobEnabled && status === 'authenticated')
                  }
                  onClick={() => void handlePay()}
                >
                  {submitting
                    ? ar
                      ? 'جاري المعالجة…'
                      : 'Processing…'
                    : status === 'anonymous'
                      ? isFree
                        ? ar
                          ? 'سجّل الدخول للاشتراك المجاني'
                          : 'Sign in for free enrollment'
                        : ar
                          ? `سجّل الدخول للدفع — ${formatEgp(effectivePrice, 'ar')}`
                          : `Sign in to pay — ${formatEgp(effectivePrice, 'en')}`
                      : isFree
                        ? ar
                          ? 'تأكيد الاشتراك المجاني (0 ج.م)'
                          : 'Confirm free enrollment (0 EGP)'
                        : method === 'wallet' && canUseWalletCredit
                          ? ar
                            ? `ادفع من رصيد المحفظة — ${formatEgp(effectivePrice, 'ar')}`
                            : `Pay with Wallet credit — ${formatEgp(effectivePrice, 'en')}`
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
      {item && !loading && !loadError && !successReceiptId ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-elevated/95 px-4 py-3 shadow-lg backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-muted">
                {ar ? 'الإجمالي المستحق' : 'Total due'}
              </p>
              <p className="text-base font-extrabold tabular-nums text-ink">
                {formatEgp(effectivePrice, lang)}
              </p>
            </div>
            <Button
              className="shrink-0"
              disabled={
                submitting ||
                (!isFree && method === 'paymob' && !paymobEnabled && status === 'authenticated')
              }
              onClick={() => void handlePay()}
            >
              {submitting
                ? ar
                  ? 'جاري المعالجة…'
                  : 'Processing…'
                : status === 'anonymous'
                  ? ar
                    ? 'سجّل الدخول للدفع'
                    : 'Sign in to pay'
                  : isFree
                    ? ar
                      ? 'تأكيد مجاني'
                      : 'Confirm free'
                    : method === 'wallet' && canUseWalletCredit
                      ? ar
                        ? 'ادفع بالمحفظة'
                        : 'Pay with wallet'
                      : ar
                        ? 'ادفع الآن'
                        : 'Pay now'}
            </Button>
          </div>
        </div>
      ) : null}
      {item && gradeMismatch ? (
        <GradeMismatchConfirmDialog
          open={true}
          itemType={item.type}
          itemTitle={ar ? item.titleAr : item.titleEn}
          studentGrade={gradeMismatch.studentGrade}
          targetGrade={gradeMismatch.targetGrade}
          pricePiastres={effectivePrice}
          lang={lang}
          busy={submitting}
          onCancel={() => setGradeMismatch(null)}
          onConfirm={() => void handlePay(true)}
          onBrowseOwnGrade={() => {
            setGradeMismatch(null);
            go('#/courses');
          }}
        />
      ) : null}
    </Container>
  );
}
