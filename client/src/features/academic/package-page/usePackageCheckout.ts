import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { usePublicData } from '../../../seo/publicData';
import { newIdempotencyKey } from '../../../utils';
import { fetchPublicCourses } from '../../catalog/api/client';
import { fetchWallet } from '../../wallet/api/client';
import { buySchoolPackage, packageReview, type PackageReceipt, type SchoolPackage } from '../api';
import { normalizeGrade, resolvePublicSlots, type CanonicalGrade } from '../model';

export interface AppliedPackageCoupon {
  code: string;
  discountPiastres: number;
  finalPricePiastres: number;
}

export function usePackageCheckout(id: string) {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const seed = usePublicData()?.pkg;
  const initial = seed?.id === id ? seed : undefined;
  const [pkg, setPkg] = useState<SchoolPackage | null>(initial ?? null);
  const [savingsPiastres, setSavingsPiastres] = useState<number>(0);
  const [review, setReview] = useState<Awaited<ReturnType<typeof packageReview>> | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<PackageReceipt | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(initial === undefined);
  const [busy, setBusy] = useState(false);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [serverMismatch, setServerMismatch] = useState<{
    studentGrade: CanonicalGrade;
    targetGrade: CanonicalGrade;
  } | null>(null);
  const [attemptNonce, setAttemptNonce] = useState(0);
  const [couponInput, setCouponInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedPackageCoupon | null>(null);
  const key = useMemo(() => newIdempotencyKey(), [id, appliedCoupon?.code, attemptNonce]);

  const hasInitial = initial !== undefined;
  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (!hasInitial) setLoading(true);
    setError('');
    setReview(null);
    try {
      const row = (
        await apiFetch<{ data: { package: SchoolPackage } }>(
          `/catalog/packages/${encodeURIComponent(id)}`,
          { retryOnAuth: false },
        )
      ).data.package;
      if (seq !== loadSeqRef.current) return;
      setPkg(row);
      const rowSlots = resolvePublicSlots(row);
      const allAvailable =
        rowSlots.length === 3 && rowSlots.every((s) => s.state === 'AVAILABLE' && Boolean(s.course));
      if (typeof row.savingsPiastres === 'number' && row.savingsPiastres > 0) {
        setSavingsPiastres(row.savingsPiastres);
      } else if (allAvailable) {
        void fetchPublicCourses()
          .then((courses) => {
            if (seq !== loadSeqRef.current) return;
            const byId = new Map(courses.map((c) => [c.id, c]));
            let individualSum = 0;
            let matchedAll = true;
            for (const slot of rowSlots) {
              const match = slot.course ? byId.get(slot.course.id) : undefined;
              const lowestPlan = match?.plans
                .map((p) => p.currentPricePiastres)
                .sort((a, b) => a - b)[0];
              if (typeof lowestPlan === 'number' && lowestPlan > 0) {
                individualSum += lowestPlan;
              } else {
                matchedAll = false;
              }
            }
            setSavingsPiastres(
              matchedAll && individualSum > row.pricePiastres ? individualSum - row.pricePiastres : 0,
            );
          })
          .catch(() => {
            /* optional savings badge */
          });
      } else {
        setSavingsPiastres(0);
      }
      if (status === 'authenticated' && user?.role === 'STUDENT' && row.available) {
        const [r, w] = await Promise.all([packageReview(id), fetchWallet()]);
        if (seq !== loadSeqRef.current) return;
        if (row.version !== undefined && r.version !== row.version) throw new Error('OFFER_CHANGED');
        setReview(r);
        setBalance(w.balancePiastres);
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(
        err instanceof ApiError
          ? err.code
          : err instanceof Error && err.message === 'OFFER_CHANGED'
            ? 'OFFER_CHANGED'
            : 'SERVICE_ERROR',
      );
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [id, status, user?.role, hasInitial]);

  useEffect(() => {
    if (status !== 'loading') void load();
  }, [load, status]);

  async function applyCoupon(): Promise<void> {
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed || couponBusy || !pkg) return;
    setCouponBusy(true);
    setCouponError('');
    try {
      const res = await packageReview(pkg.id, trimmed);
      setReview(res);
      setAppliedCoupon({
        code: trimmed,
        discountPiastres: res.discountPiastres ?? 0,
        finalPricePiastres: res.effectivePricePiastres ?? res.pricePiastres,
      });
    } catch (err) {
      setAppliedCoupon(null);
      const code = err instanceof ApiError ? err.code : 'COUPON_INVALID';
      setCouponError(
        code === 'OFFER_EXPIRED' ? t.err_OFFER_EXPIRED
          : code === 'PACKAGE_UNAVAILABLE' ? t.err_PACKAGE_UNAVAILABLE
          : code === 'ALREADY_SUBSCRIBED' ? t.err_ALREADY_SUBSCRIBED
          : code === 'COUPON_WALLET_ONLY'
            ? ar ? 'ده كود شحن رصيد للمحفظة — استخدمه في صفحة المحفظة.' : 'This is a wallet top-up voucher. Redeem it on your Wallet page.'
          : code === 'COUPON_ALREADY_USED'
            ? ar ? 'استخدمت الكوبون ده قبل كده.' : 'You have already used this coupon.'
          : code === 'COUPON_EXHAUSTED'
            ? ar ? 'الكوبون وصل للحد الأقصى للاستخدام.' : 'This coupon has reached its limit.'
          : ar ? 'كود الخصم غير صحيح أو غير متاح للباقات.' : 'Coupon code is invalid, expired, or not valid for packages.',
      );
    } finally {
      setCouponBusy(false);
    }
  }

  async function buy(confirmGradeMismatch = false): Promise<void> {
    if (busy || !review || !pkg || !pkg.available) return;
    setMismatchOpen(false);
    setBusy(true);
    setError('');
    try {
      setReceipt(await buySchoolPackage(pkg.id, review.version, key, appliedCoupon?.code, confirmGradeMismatch));
      try {
        window.sessionStorage.removeItem('fayq_return_purchase_hash');
      } catch {
        /* ignore */
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED') {
        const studentGrade = normalizeGrade(err.details?.['studentGrade'] as string | undefined);
        const targetGrade = normalizeGrade((err.details?.['packageGrade'] ?? pkg.grade) as string | undefined);
        if (studentGrade && targetGrade) {
          setServerMismatch({ studentGrade, targetGrade });
          setError('');
          setMismatchOpen(true);
          return;
        }
      }
      if (err instanceof ApiError && ['INSUFFICIENT_FUNDS', 'OFFER_CHANGED', 'GRADE_MISMATCH_CONFIRMATION_REQUIRED'].includes(err.code)) {
        setAttemptNonce((n) => n + 1);
      }
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  const message =
    error === 'OFFER_CHANGED'
      ? ar ? 'تغيّرت تفاصيل الباقة. راجع السعر وموعد الانتهاء الجديدين قبل تأكيد الشراء.' : 'The offer changed. Review the new price and terms before purchase.'
      : error === 'ALREADY_SUBSCRIBED' ? t.err_ALREADY_SUBSCRIBED
      : error === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED' ? t.err_GRADE_MISMATCH_CONFIRMATION_REQUIRED
      : error === 'OFFER_EXPIRED' ? t.err_OFFER_EXPIRED
      : error === 'PACKAGE_UNAVAILABLE' ? t.err_PACKAGE_UNAVAILABLE
      : error === 'INSUFFICIENT_FUNDS'
        ? ar ? 'رصيد محفظتك غير كافٍ. اشحن المحفظة أولًا ثم أعد المحاولة.' : 'Your balance is insufficient. Recharge your wallet first.'
      : error
        ? ar ? 'تعذّر إتمام الطلب حاليًا. يرجى المحاولة مرة أخرى.' : 'Could not complete the request. Please retry.'
        : '';

  return {
    lang, ar, t, status, user, pkg, savingsPiastres, review, balance, receipt,
    error, message, loading, busy, mismatchOpen, setMismatchOpen, serverMismatch,
    couponInput, setCouponInput, couponBusy, couponError, setCouponError,
    appliedCoupon, setAppliedCoupon, load, applyCoupon, buy,
  };
}
