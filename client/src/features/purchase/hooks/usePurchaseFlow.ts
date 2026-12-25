import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { activeCourseIdsFromSubscriptions } from '../../catalog/hooks/useOwnedCourseIds';
import { fetchPublicPlan } from '../../catalog/api/client';
import { fetchMyRequests, fetchWallet } from '../../wallet/api/client';
import type { RechargeRequestView } from '../../wallet/types/models';
import { useRealtimeTick } from '../../notifications/context';
import { normalizeGrade, type AccessMode, type CanonicalGrade } from '../../academic/model';
import { fetchMySubscriptions, newIdempotencyKey, purchaseCourse } from '../api/client';
import { purchaseLoginHash } from '../loginRedirect';
import type { PurchaseReceipt } from '../types/models';
import type { AppliedCoupon } from '../components/PurchaseSummaryList';

type Phase = 'loading' | 'review' | 'confirming' | 'receipt' | 'failed';

export interface PurchaseCourseMeta {
  titleAr: string;
  titleEn: string;
  slug: string;
  grade: string | null;
  term: number | null;
  academicYear: string | null;
  subjectAr: string | null;
  subjectEn: string | null;
  teacherAr: string | null;
  teacherEn: string | null;
}

export function usePurchaseFlow(planId: string, go: (hash: string) => void) {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const studentSchoolYear = user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null;
  const [phase, setPhase] = useState<Phase>('loading');
  const [price, setPrice] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [mode, setMode] = useState<AccessMode>('DURATION');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [courseMeta, setCourseMeta] = useState<PurchaseCourseMeta | null>(null);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [serverMismatch, setServerMismatch] = useState<{
    studentGrade: CanonicalGrade;
    targetGrade: CanonicalGrade;
  } | null>(null);
  const [courseId, setCourseId] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [pendingRecharges, setPendingRecharges] = useState<RechargeRequestView[]>([]);
  const [receipt, setReceipt] = useState<PurchaseReceipt | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);
  const confirmingRef = useRef(false);
  const [attemptNonce, setAttemptNonce] = useState(0);
  const key = useMemo(() => newIdempotencyKey(), [planId, appliedCoupon?.code, attemptNonce]);
  const effectivePrice =
    price === null ? null : appliedCoupon ? appliedCoupon.finalPricePiastres : price;

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (status !== 'authenticated' || phase !== 'review') return;
    let live = true;
    void Promise.all([fetchWallet(), fetchMyRequests().catch(() => [] as RechargeRequestView[])])
      .then(([wallet, myRecharges]) => {
        if (!live) return;
        setBalance(wallet.balancePiastres);
        setPendingRecharges(myRecharges.filter((r) => r.status === 'PENDING'));
        if (effectivePrice !== null && wallet.balancePiastres >= effectivePrice) {
          setErrorCode((prev) => (prev === 'INSUFFICIENT_FUNDS' ? null : prev));
        }
      })
      .catch(() => { /* best-effort live balance sync */ });
    return () => { live = false; };
  }, [realtimeTick, status, phase, effectivePrice]);

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'anonymous') { go(purchaseLoginHash(planId)); return; }
    let live = true;
    (async () => {
      try {
        const [planLookup, wallet, subscriptions, myRecharges] = await Promise.all([
          fetchPublicPlan(planId).catch((err: unknown) => {
            if (err instanceof ApiError && err.status === 404) return null;
            throw err;
          }),
          fetchWallet(),
          fetchMySubscriptions(),
          fetchMyRequests().catch(() => [] as RechargeRequestView[]),
        ]);
        if (!live) return;
        setPendingRecharges(myRecharges.filter((r) => r.status === 'PENDING'));
        if (planLookup) {
          const { plan, course } = planLookup;
          setCourseId(course.id);
          setCourseMeta({
            titleAr: course.titleAr, titleEn: course.titleEn, slug: course.slug,
            grade: course.grade ?? null, term: course.term ?? null, academicYear: course.academicYear ?? null,
            subjectAr: course.subject?.nameAr ?? null, subjectEn: course.subject?.nameEn ?? null,
            teacherAr: course.teacher?.nameAr ?? null, teacherEn: course.teacher?.nameEn ?? null,
          });
          if (activeCourseIdsFromSubscriptions(subscriptions).has(course.id)) {
            setErrorCode('COURSE_ALREADY_SUBSCRIBED');
            setPhase('failed');
            return;
          }
          setPrice(plan.currentPricePiastres);
          setDuration(plan.durationDays);
          setMode(plan.accessMode ?? 'DURATION');
          setDeadline(plan.accessEndsAt ?? null);
        }
        setBalance(wallet.balancePiastres);
        setPhase('review');
      } catch (err) {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) { go(purchaseLoginHash(planId)); return; }
        setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
        setPhase('failed');
      }
    })();
    return () => { live = false; };
  }, [planId, status, go]);

  async function applyCoupon(): Promise<void> {
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed || couponBusy) return;
    setCouponBusy(true);
    setCouponError('');
    try {
      const res = await apiFetch<{ data: AppliedCoupon }>(
        `/coupons/preview?code=${encodeURIComponent(trimmed)}&planId=${encodeURIComponent(planId)}`,
        { retryOnAuth: true },
      );
      setAppliedCoupon(res.data);
      if (balance !== null && balance >= res.data.finalPricePiastres) {
        setErrorCode((prev) => (prev === 'INSUFFICIENT_FUNDS' ? null : prev));
      }
    } catch (err) {
      setAppliedCoupon(null);
      const code = err instanceof ApiError ? err.code : 'COUPON_INVALID';
      setCouponError(
        code === 'COUPON_WALLET_ONLY'
          ? ar ? 'هذا كود شحن رصيد للمحفظة — استخدمه في صفحة المحفظة.' : 'This is a wallet top-up voucher. Redeem it on your Wallet page.'
          : code === 'COUPON_ALREADY_USED'
            ? ar ? 'لقد استخدمت هذا الكوبون مسبقًا.' : 'You have already used this coupon.'
            : code === 'COUPON_EXHAUSTED'
              ? ar ? 'بلغ هذا الكوبون الحد الأقصى للاستخدام.' : 'This coupon has reached its limit.'
              : ar ? 'كود الخصم غير صحيح أو منتهي الصلاحية.' : 'Coupon code is invalid or expired.',
      );
    } finally {
      setCouponBusy(false);
    }
  }

  async function confirm(confirmGradeMismatch = false): Promise<void> {
    if (confirmingRef.current || phase === 'confirming' || phase === 'receipt') return;
    confirmingRef.current = true;
    setMismatchOpen(false);
    setPhase('confirming');
    setErrorCode(null);
    try {
      const created = await purchaseCourse(planId, key, appliedCoupon?.code, confirmGradeMismatch);
      try { window.sessionStorage.removeItem('fayq_return_purchase_hash'); } catch { /* ignore */ }
      setReceipt(created);
      setPhase('receipt');
      const wallet = await fetchWallet().catch(() => null);
      if (wallet) setBalance(wallet.balancePiastres);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { go(purchaseLoginHash(planId)); return; }
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      if (err instanceof ApiError && err.code === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED') {
        const studentGrade = normalizeGrade(err.details?.['studentGrade'] as string | undefined);
        const targetGrade = normalizeGrade((err.details?.['courseGrade'] ?? courseMeta?.grade) as string | undefined);
        setPhase('review');
        if (studentGrade && targetGrade) {
          setServerMismatch({ studentGrade, targetGrade });
          setErrorCode(null);
          setMismatchOpen(true);
        }
      } else if (err instanceof ApiError && err.code === 'INSUFFICIENT_FUNDS') {
        setAttemptNonce((n) => n + 1);
        setPhase('review');
      } else {
        setPhase('failed');
      }
    } finally {
      confirmingRef.current = false;
    }
  }

  return {
    status, studentSchoolYear, phase, price, duration, mode, deadline, courseMeta, courseId,
    mismatchOpen, setMismatchOpen, serverMismatch, balance, pendingRecharges, receipt, errorCode,
    couponInput, setCouponInput, appliedCoupon, setAppliedCoupon, couponError, setCouponError,
    couponBusy, effectivePrice, applyCoupon, confirm,
  };
}
