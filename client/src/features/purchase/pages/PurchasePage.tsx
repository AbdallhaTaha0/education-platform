import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { purchaseLoginHash } from '../loginRedirect';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import { StatusBadge } from '../../../components/ui/Dialog';
import { publicHref } from '../../../seo/paths';
import { IconBook, IconClock, IconPlay, IconReceipt, IconUser, IconWallet } from '../../../components/ui/Icons';
import { Notice, EmptyState } from '../../../components/ui/Notice';
import { PurchaseSkeleton } from '../../../components/ui/Skeletons';
import { activeCourseIdsFromSubscriptions } from '../../catalog/hooks/useOwnedCourseIds';
import { fetchPublicPlan } from '../../catalog/api/client';
import { fetchMyRequests, fetchWallet } from '../../wallet/api/client';
import { useRealtimeTick } from '../../notifications/context';
import type { RechargeRequestView } from '../../wallet/types/models';
import { Money } from '../../wallet/components/Money';
import { fetchMySubscriptions, newIdempotencyKey, purchaseCourse } from '../api/client';
import type { PurchaseReceipt } from '../types/models';
import {
  displayDeadline,
  gradeFullLabel,
  gradeMismatchInfo,
  normalizeGrade,
  type AccessMode,
  type CanonicalGrade,
} from '../../academic/model';
import { GradeBadge, GradeMismatchBanner } from '../../academic/GradeBadge';
import { GradeMismatchConfirmDialog } from '../components/GradeMismatchConfirmDialog';

type Phase = 'loading' | 'review' | 'confirming' | 'receipt' | 'failed';

function accessModeLabel(mode: AccessMode | undefined, durationDays: number | null, ar: boolean): string {
  if (mode === 'UNTIL_REMOVAL') return ar ? 'بدون تاريخ انتهاء' : 'No expiry';
  if (mode === 'TERM_END') return ar ? 'حتى نهاية الترم' : 'Term end';
  if (mode === 'YEAR_END') return ar ? 'حتى نهاية السنة' : 'Year end';
  if (durationDays !== null) return ar ? 'مدة محددة' : 'Fixed duration';
  return ar ? 'اشتراك بمدة محددة' : 'Timed access';
}

function SnapshotBadges({
  grade,
  term,
  studentSchoolYear,
  subjectName,
  teacherName,
  accessMode,
  durationDays,
  ar,
  lang,
}: {
  grade?: string | null;
  term?: number | null;
  studentSchoolYear?: string | null;
  subjectName: string | null;
  teacherName: string | null;
  accessMode?: AccessMode;
  durationDays: number | null;
  ar: boolean;
  lang: 'ar' | 'en';
}): JSX.Element {
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {grade ? (
        <GradeBadge
          grade={grade}
          term={term}
          lang={lang}
          studentSchoolYear={studentSchoolYear}
          fullLabel
          showMismatchTag
          size="md"
        />
      ) : null}
      {subjectName ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-3 py-1 text-xs font-bold text-primary-strong sm:text-sm">
          <IconBook size={13} />
          <span>{subjectName}</span>
        </span>
      ) : null}
      {teacherName ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-semibold text-ink sm:text-sm">
          <IconUser size={13} />
          <span>{teacherName}</span>
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold text-ink/80 sm:text-sm">
        <IconClock size={13} />
        <span>{accessModeLabel(accessMode, durationDays, ar)}</span>
      </span>
    </div>
  );
}

export function PurchasePage({
  planId,
  go,
}: {
  planId: string;
  go: (hash: string) => void;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const studentSchoolYear = user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null;
  const [phase, setPhase] = useState<Phase>('loading');
  const [price, setPrice] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [mode, setMode] = useState<AccessMode>('DURATION');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [courseMeta, setCourseMeta] = useState<{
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
  } | null>(null);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [serverMismatch, setServerMismatch] = useState<{
    studentGrade: CanonicalGrade;
    targetGrade: CanonicalGrade;
  } | null>(null);
  const [courseId, setCourseId] = useState('');
  const courseTitle = courseMeta ? (ar ? courseMeta.titleAr : courseMeta.titleEn) : '';
  const subjectName = courseMeta ? (ar ? courseMeta.subjectAr : courseMeta.subjectEn) : null;
  const teacherName = courseMeta ? (ar ? courseMeta.teacherAr : courseMeta.teacherEn) : null;
  const [balance, setBalance] = useState<number | null>(null);
  const [pendingRecharges, setPendingRecharges] = useState<RechargeRequestView[]>([]);
  const [receipt, setReceipt] = useState<PurchaseReceipt | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPiastres: number;
    finalPricePiastres: number;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);
  const confirmingRef = useRef(false);
  const [attemptNonce, setAttemptNonce] = useState(0);
  const key = useMemo(() => newIdempotencyKey(), [planId, appliedCoupon?.code, attemptNonce]);
  const effectivePrice = price === null ? null : (appliedCoupon ? appliedCoupon.finalPricePiastres : price);

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (status !== 'authenticated' || phase !== 'review') return;
    let live = true;
    void Promise.all([
      fetchWallet(),
      fetchMyRequests().catch(() => [] as RechargeRequestView[]),
    ])
      .then(([wallet, myRecharges]) => {
        if (!live) return;
        setBalance(wallet.balancePiastres);
        setPendingRecharges(myRecharges.filter((r) => r.status === 'PENDING'));
        if (effectivePrice !== null && wallet.balancePiastres >= effectivePrice) {
          setErrorCode((prev) => (prev === 'INSUFFICIENT_FUNDS' ? null : prev));
        }
      })
      .catch(() => {
        /* best-effort live balance sync */
      });
    return () => {
      live = false;
    };
  }, [realtimeTick, status, phase, effectivePrice]);

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'anonymous') {
      go(purchaseLoginHash(planId));
      return;
    }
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
            titleAr: course.titleAr,
            titleEn: course.titleEn,
            slug: course.slug,
            grade: course.grade ?? null,
            term: course.term ?? null,
            academicYear: course.academicYear ?? null,
            subjectAr: course.subject?.nameAr ?? null,
            subjectEn: course.subject?.nameEn ?? null,
            teacherAr: course.teacher?.nameAr ?? null,
            teacherEn: course.teacher?.nameEn ?? null,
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
        if (live) {
          if (err instanceof ApiError && err.status === 401) {
            go(purchaseLoginHash(planId));
            return;
          }
          setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
          setPhase('failed');
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [planId, status, go]);

  async function applyCoupon(): Promise<void> {
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed || couponBusy) return;
    setCouponBusy(true);
    setCouponError('');
    try {
      const res = await apiFetch<{
        data: { code: string; discountPiastres: number; finalPricePiastres: number };
      }>(`/coupons/preview?code=${encodeURIComponent(trimmed)}&planId=${encodeURIComponent(planId)}`, {
        retryOnAuth: true,
      });
      setAppliedCoupon(res.data);
      if (balance !== null && balance >= res.data.finalPricePiastres) {
        setErrorCode((prev) => (prev === 'INSUFFICIENT_FUNDS' ? null : prev));
      }
    } catch (err) {
      setAppliedCoupon(null);
      const code = err instanceof ApiError ? err.code : 'COUPON_INVALID';
      setCouponError(
        code === 'COUPON_WALLET_ONLY'
          ? ar
            ? 'هذا كود شحن رصيد للمحفظة — استخدمه في صفحة المحفظة.'
            : 'This is a wallet top-up voucher. Redeem it on your Wallet page.'
          : code === 'COUPON_ALREADY_USED'
            ? ar
              ? 'لقد استخدمت هذا الكوبون مسبقًا.'
              : 'You have already used this coupon.'
            : code === 'COUPON_EXHAUSTED'
              ? ar
                ? 'بلغ هذا الكوبون الحد الأقصى للاستخدام.'
                : 'This coupon has reached its limit.'
              : ar
                ? 'كود الخصم غير صحيح أو منتهي الصلاحية.'
                : 'Coupon code is invalid or expired.',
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
      try {
        window.sessionStorage.removeItem('fayq_return_purchase_hash');
      } catch {
        /* ignore */
      }
      setReceipt(created);
      setPhase('receipt');
      const wallet = await fetchWallet().catch(() => null);
      if (wallet) setBalance(wallet.balancePiastres);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        go(purchaseLoginHash(planId));
        return;
      }
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      if (err instanceof ApiError && err.code === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED') {
        const studentGrade = normalizeGrade(
          err.details?.['studentGrade'] as string | undefined,
        );
        const targetGrade = normalizeGrade(
          (err.details?.['courseGrade'] ?? courseMeta?.grade) as string | undefined,
        );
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

  if (status !== 'authenticated' || phase === 'loading') {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <PurchaseSkeleton label={t.loading} />
          </Container>
        </section>
      </main>
    );
  }

  if (phase === 'receipt' && receipt !== null) {
    const receiptSubject = (ar ? receipt.subjectNameAr : receipt.subjectNameEn) ?? subjectName;
    const receiptTeacher = (ar ? receipt.teacherNameAr : receipt.teacherNameEn) ?? teacherName;
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card
              tone="elevated"
              elevated
              className="mx-auto max-w-[640px] rounded-2xl border-border-strong !p-6 text-start tabular-nums"
            >
              <StatusBadge
                text={ar ? 'تم الاشتراك بنجاح' : 'Enrollment confirmed'}
                tone="success"
              />
              <h1 className="mt-3 text-2xl font-extrabold text-ink">{t.purchaseReceipt}</h1>
              <p className="mt-1.5 text-lg font-extrabold text-ink">{courseTitle}</p>
              <SnapshotBadges
                grade={courseMeta?.grade}
                term={courseMeta?.term}
                subjectName={receiptSubject}
                teacherName={receiptTeacher}
                accessMode={receipt.accessMode ?? mode}
                durationDays={receipt.durationDays}
                ar={ar}
                lang={lang}
              />
              <dl className="mt-5 divide-y divide-border/70 rounded-control border border-border bg-field px-4">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <dt className="shrink-0 text-sm text-muted">{t.priceLabel}</dt>
                  <dd className="text-lg font-extrabold text-primary-strong">
                    {receipt.pricePiastres === 0 ? (
                      ar ? (
                        'مجاني'
                      ) : (
                        'Free'
                      )
                    ) : (
                      <Money piastres={receipt.pricePiastres} />
                    )}
                  </dd>
                </div>
                {receipt.durationDays !== null ? (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                    <dt className="shrink-0 text-sm text-muted">{t.durationLabel}</dt>
                    <dd className="font-bold text-ink">
                      {receipt.durationDays} {t.daysUnit}
                    </dd>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <dt className="shrink-0 text-sm text-muted">{ar ? 'الاشتراك سارٍ حتى' : t.validUntil}</dt>
                  <dd className="text-end font-bold text-ink">
                    {receipt.subscription.expiresAt
                      ? `${displayDeadline(receipt.subscription.expiresAt, lang)} (${ar ? 'القاهرة' : 'Cairo'})`
                      : ar
                        ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للكورس'
                        : 'No expiry, until permanent course removal'}
                  </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <dt className="shrink-0 text-sm text-muted">
                    {ar ? 'رقم الإيصال' : 'Receipt reference'}
                  </dt>
                  <dd className="break-all font-mono text-xs font-semibold text-muted" dir="ltr">
                    {receipt.id}
                  </dd>
                </div>
              </dl>
              <FormActions>
                <Button onClick={() => go(`#/learn/${encodeURIComponent(courseMeta?.slug || receipt.courseId)}`)}>
                  <IconPlay size={16} />
                  <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
                </Button>
                <Button variant="secondary" onClick={() => go('#/courses')}>
                  {t.backToCourses}
                </Button>
                <Button variant="secondary" onClick={() => go('#/wallet')}>
                  {t.backToWallet}
                </Button>
              </FormActions>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  if (phase === 'failed') {
    const alreadyOwned = errorCode === 'COURSE_ALREADY_SUBSCRIBED';
    const learnRef = courseMeta?.slug || courseId;
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card className="mx-auto max-w-[640px] rounded-2xl !p-6 text-start">
              <h1 className="text-2xl font-extrabold text-ink">
                {alreadyOwned
                  ? ar
                    ? 'أنت مشترك في هذا الكورس بالفعل'
                    : 'You already own this course'
                  : t.purchaseTitle}
              </h1>
              <div className="mt-4">
                <Notice kind={alreadyOwned ? 'info' : 'error'}>
                  {alreadyOwned
                    ? ar
                      ? 'اشتراكك في هذا الكورس نشط حاليًا ولم يُخصم أي مبلغ. يمكنك فتح الكورس ومتابعة الدروس مباشرة.'
                      : 'Your access to this course is already active and no payment was taken. Open the course to continue learning.'
                    : errorCode === 'NO_ACCESS_EXTENSION'
                      ? ar
                        ? 'اشتراكك الحالي يغطي هذا العرض بالفعل، ولم يُخصم أي مبلغ.'
                        : 'Your existing access already covers this offer. No payment was taken.'
                      : localizeCode(t, errorCode ?? 'SERVICE_ERROR')}
                </Notice>
              </div>
              <FormActions className="mt-5">
                {alreadyOwned && learnRef ? (
                  <a
                    href={`#/learn/${encodeURIComponent(learnRef)}`}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-primary px-5 py-3 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                  >
                    <IconPlay size={16} />
                    <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
                  </a>
                ) : null}
                <Button variant="secondary" onClick={() => go('#/courses')}>
                  {t.backToCourses}
                </Button>
              </FormActions>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  if (price === null) {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <h1 className="text-2xl font-extrabold text-ink">{t.purchaseTitle}</h1>
            <div className="mt-4">
              <EmptyState
                text={t.planUnavailable}
                action={
                  <Button variant="secondary" onClick={() => go('#/courses')}>
                    {t.backToCourses}
                  </Button>
                }
              />
            </div>
          </Container>
        </section>
      </main>
    );
  }

  const finalPrice = effectivePrice ?? price;
  const mismatch = gradeMismatchInfo(studentSchoolYear, courseMeta?.grade);
  const effectiveMismatch = serverMismatch ?? mismatch;
  const short = balance !== null && balance < finalPrice;
  const needsRecharge = short || errorCode === 'INSUFFICIENT_FUNDS';
  const shortfall = short && balance !== null ? finalPrice - balance : null;
  const pendingTotal = pendingRecharges.reduce((sum, r) => sum + r.amountPiastres, 0);
  const pendingCoversShortfall =
    pendingRecharges.length > 0 && shortfall !== null && pendingTotal >= shortfall;
  const estimatedEndIso =
    mode === 'DURATION' && duration !== null
      ? new Date(Date.now() + duration * 24 * 60 * 60 * 1000).toISOString()
      : null;

  return (
    <main id="main">
      <section className="py-4 sm:py-8">
        <Container>
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mx-auto mb-4 max-w-2xl text-sm text-muted"
          >
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <a
                  href={publicHref('#/', lang)}
                  className="inline-flex min-h-[44px] items-center font-semibold hover:text-primary-strong"
                >
                  {t.navHome}
                </a>
              </li>
              <li aria-hidden="true" className="text-border-strong">/</li>
              <li>
                <a
                  href={publicHref('#/courses', lang)}
                  className="inline-flex min-h-[44px] items-center font-semibold hover:text-primary-strong"
                >
                  {t.navCourses}
                </a>
              </li>
              {courseMeta ? (
                <>
                  <li aria-hidden="true" className="text-border-strong">/</li>
                  <li>
                    <a
                      href={publicHref(`#/courses/${encodeURIComponent(courseMeta.slug)}`, lang)}
                      className="inline-flex min-h-[44px] max-w-[16rem] items-center truncate font-semibold hover:text-primary-strong"
                    >
                      {courseTitle}
                    </a>
                  </li>
                </>
              ) : null}
              <li aria-hidden="true" className="text-border-strong">/</li>
              <li aria-current="page" className="font-bold text-ink">
                {t.purchaseTitle}
              </li>
            </ol>
          </nav>
          <Card
            tone="elevated"
            elevated
            className="mx-auto max-w-2xl rounded-2xl border-primary/35 !p-4 text-start tabular-nums sm:!p-7"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong sm:h-9 sm:w-9">
                <IconReceipt size={18} />
              </span>
              <h1 className="text-xl font-extrabold text-ink sm:text-2xl">{t.purchaseTitle}</h1>
            </div>
            <p className="mt-2 text-base font-extrabold text-ink sm:mt-3 sm:text-lg">{courseTitle}</p>
            <SnapshotBadges
              grade={courseMeta?.grade}
              term={courseMeta?.term}
              studentSchoolYear={studentSchoolYear}
              subjectName={subjectName}
              teacherName={teacherName}
              accessMode={mode}
              durationDays={duration}
              ar={ar}
              lang={lang}
            />

            {effectiveMismatch ? (
              <GradeMismatchBanner
                studentGrade={effectiveMismatch.studentGrade}
                targetGrade={effectiveMismatch.targetGrade}
                itemType="course"
                lang={lang}
                onBrowseOwnGrade={() =>
                  go(`#/courses?grade=${encodeURIComponent(effectiveMismatch.studentGrade)}`)
                }
                className="mt-4"
              />
            ) : null}

            <dl className="mt-3.5 divide-y divide-border/70 rounded-control border border-border bg-field px-3.5 sm:mt-5 sm:px-4">
              {courseMeta?.grade ? (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 sm:py-3">
                  <dt className="shrink-0 text-sm text-muted">
                    {ar ? 'الصف الدراسي' : 'Grade level'}
                  </dt>
                  <dd className="flex flex-wrap items-center justify-end gap-2 text-end text-sm font-extrabold text-ink">
                    <span>{gradeFullLabel(courseMeta.grade, lang)}</span>
                    {effectiveMismatch ? (
                      <span className="rounded-md border border-error-fg/50 bg-error-bg px-2 py-0.5 text-xs font-extrabold text-error-fg">
                        {ar
                          ? `صفك: ${gradeFullLabel(effectiveMismatch.studentGrade, lang)}`
                          : `Yours: ${gradeFullLabel(effectiveMismatch.studentGrade, lang)}`}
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
                          ? ar
                            ? 'مجاني بالكوبون'
                            : 'Free with coupon'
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

            {price > 0 ? (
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
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponError('');
                      }}
                      className="min-h-[44px] rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-extrabold text-error-fg transition-colors hover:border-error-fg/50"
                    >
                      {ar ? 'إزالة ×' : 'Remove ×'}
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!couponBusy && couponInput.trim()) void applyCoupon();
                    }}
                    className="mt-2 flex flex-wrap gap-2"
                  >
                    <input
                      id="purchase-coupon-input"
                      type="text"
                      dir={couponInput ? 'ltr' : undefined}
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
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
            ) : null}

            {needsRecharge ? (
              <div className="mt-5 space-y-3">
                {pendingRecharges.length > 0 ? (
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
                    <Button
                      data-testid="purchase-view-recharge-status"
                      onClick={() => go('#/wallet')}
                    >
                      <IconWallet size={16} />
                      <span>{ar ? 'متابعة حالة طلب الشحن' : 'View recharge status'}</span>
                    </Button>
                  ) : (
                    <Button
                      data-testid="purchase-go-recharge"
                      onClick={() => {
                        try {
                          window.sessionStorage.setItem(
                            'fayq_return_purchase_hash',
                            window.location.hash,
                          );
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
            ) : null}

            {errorCode !== null && errorCode !== 'INSUFFICIENT_FUNDS' ? (
              <div className="mt-4">
                <Notice kind="error">{localizeCode(t, errorCode)}</Notice>
              </div>
            ) : null}

            {!needsRecharge ? (
              <FormActions className="mt-4">
                <Button
                  data-testid="purchase-confirm-btn"
                  onClick={() => {
                    if (effectiveMismatch) {
                      setMismatchOpen(true);
                    } else {
                      void confirm(false);
                    }
                  }}
                  disabled={phase === 'confirming'}
                >
                  {phase === 'confirming' ? (
                    t.confirming
                  ) : price === 0 ? (
                    ar ? (
                      'اشترك مجانًا'
                    ) : (
                      'Enroll for free'
                    )
                  ) : (
                    t.confirmPurchase
                  )}
                </Button>
                <Button variant="secondary" onClick={() => go('#/courses')}>
                  {t.cancel}
                </Button>
              </FormActions>
            ) : null}
          </Card>
        </Container>
      </section>
      {effectiveMismatch ? (
        <GradeMismatchConfirmDialog
          open={mismatchOpen}
          itemType="course"
          itemTitle={courseTitle}
          studentGrade={effectiveMismatch.studentGrade}
          targetGrade={effectiveMismatch.targetGrade}
          pricePiastres={finalPrice}
          lang={lang}
          busy={phase === 'confirming'}
          onCancel={() => setMismatchOpen(false)}
          onBrowseOwnGrade={() => {
            setMismatchOpen(false);
            go(`#/courses?grade=${encodeURIComponent(effectiveMismatch.studentGrade)}`);
          }}
          onConfirm={() => void confirm(true)}
        />
      ) : null}
    </main>
  );
}
