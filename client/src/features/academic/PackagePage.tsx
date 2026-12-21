import { usePublicData } from '../../seo/publicData';
import { publicHref } from '../../seo/paths';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { textInputClassName } from '../../components/ui/Field';
import { FormActions } from '../../components/ui/FormActions';
import {
  IconArrowEnd,
  IconArrowStart,
  IconCheck,
  IconClock,
  IconPackage,
  IconUser,
} from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { fetchWallet } from '../wallet/api/client';
import { loginHashWithReturn } from '../identity/loginReturn';
import { fetchPublicCourses } from '../catalog/api/client';
import { CourseCover } from '../catalog/components/CourseCover';
import { formatEgp } from '../catalog/types/models';
import { newIdempotencyKey } from '../../utils';
import { buySchoolPackage, packageReview, type SchoolPackage, type PackageReceipt } from './api';
import { PackageReceiptItems } from './PackageReceiptItems';
import {
  displayDeadline,
  gradeMismatchInfo,
  localizeTeachingMonth,
  normalizeGrade,
  resolvePublicSlots,
  type CanonicalGrade,
} from './model';
import { GradeBadge, GradeMismatchBanner } from './GradeBadge';
import { GradeMismatchConfirmDialog } from '../purchase/components/GradeMismatchConfirmDialog';

export function PackagePage({ id }: { id: string }): JSX.Element {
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
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPiastres: number;
    finalPricePiastres: number;
  } | null>(null);
  const key = useMemo(() => newIdempotencyKey(), [id, appliedCoupon?.code, attemptNonce]);

  const hasInitial = initial !== undefined;
  const load = useCallback(async () => {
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
      setPkg(row);
      const rowSlots = resolvePublicSlots(row);
      const allAvailable =
        rowSlots.length === 3 && rowSlots.every((s) => s.state === 'AVAILABLE' && Boolean(s.course));
      if (typeof row.savingsPiastres === 'number' && row.savingsPiastres > 0) {
        setSavingsPiastres(row.savingsPiastres);
      } else if (allAvailable) {
        void fetchPublicCourses()
          .then((courses) => {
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
        if (row.version !== undefined && r.version !== row.version) throw new Error('OFFER_CHANGED');
        setReview(r);
        setBalance(w.balancePiastres);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.code
          : err instanceof Error && err.message === 'OFFER_CHANGED'
            ? 'OFFER_CHANGED'
            : 'SERVICE_ERROR',
      );
    } finally {
      setLoading(false);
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
        code === 'OFFER_EXPIRED'
          ? t.err_OFFER_EXPIRED
          : code === 'PACKAGE_UNAVAILABLE'
            ? t.err_PACKAGE_UNAVAILABLE
            : code === 'ALREADY_SUBSCRIBED'
              ? t.err_ALREADY_SUBSCRIBED
              : code === 'COUPON_WALLET_ONLY'
                ? ar
                  ? 'ده كود شحن رصيد للمحفظة — استخدمه في صفحة المحفظة.'
                  : 'This is a wallet top-up voucher. Redeem it on your Wallet page.'
                : code === 'COUPON_ALREADY_USED'
                  ? ar
                    ? 'استخدمت الكوبون ده قبل كده.'
                    : 'You have already used this coupon.'
                  : code === 'COUPON_EXHAUSTED'
                    ? ar
                      ? 'الكوبون وصل للحد الأقصى للاستخدام.'
                      : 'This coupon has reached its limit.'
                    : ar
                      ? 'كود الخصم غير صحيح أو غير متاح للباقات.'
                      : 'Coupon code is invalid, expired, or not valid for packages.',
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
        const studentGrade = normalizeGrade(
          err.details?.['studentGrade'] as string | undefined,
        );
        const targetGrade = normalizeGrade(
          (err.details?.['packageGrade'] ?? pkg.grade) as string | undefined,
        );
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
      ? ar
        ? 'تغيّرت تفاصيل الباقة. راجع السعر وموعد الانتهاء الجديدين قبل تأكيد الشراء.'
        : 'The offer changed. Review the new price and terms before purchase.'
      : error === 'ALREADY_SUBSCRIBED'
        ? t.err_ALREADY_SUBSCRIBED
        : error === 'GRADE_MISMATCH_CONFIRMATION_REQUIRED'
          ? t.err_GRADE_MISMATCH_CONFIRMATION_REQUIRED
        : error === 'OFFER_EXPIRED'
          ? t.err_OFFER_EXPIRED
          : error === 'PACKAGE_UNAVAILABLE'
            ? t.err_PACKAGE_UNAVAILABLE
            : error === 'INSUFFICIENT_FUNDS'
              ? ar
                ? 'رصيد محفظتك غير كافٍ. اشحن المحفظة أولًا ثم أعد المحاولة.'
                : 'Your balance is insufficient. Recharge your wallet first.'
              : error
                ? ar
                  ? 'تعذّر إتمام الطلب حاليًا. يرجى المحاولة مرة أخرى.'
                  : 'Could not complete the request. Please retry.'
                : '';

  const slots = pkg ? resolvePublicSlots(pkg) : [];
  const studentSchoolYear = user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null;
  const mismatch = gradeMismatchInfo(studentSchoolYear, pkg?.grade);
  const effectiveMismatch = serverMismatch ?? mismatch;
  const ownedSlotCourseIds = new Set(review?.existingAccess?.courseIds ?? []);
  const isPresale =
    pkg !== null && (pkg.presale === true || slots.some((s) => s.state === 'COMING_SOON'));
  const scopeMetaLine = pkg
    ? [
        pkg.subject ? (ar ? pkg.subject.nameAr : pkg.subject.nameEn) : null,
        pkg.teacher ? (ar ? pkg.teacher.nameAr : pkg.teacher.nameEn) : null,
      ]
        .filter(Boolean)
        .join(' - ')
    : '';
  const presaleDisclosure = pkg
    ? t.packagePresaleDisclosure.replace('{endsAt}', displayDeadline(pkg.endsAt, lang))
    : '';

  return (
    <main id="main">
      <Container>
        <section className="py-7 md:py-10">
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted"
          >
            <a
              href={publicHref('#/courses', lang)}
              className="footer-discovery inline-flex items-center gap-1.5 hover:text-primary-strong"
            >
              <IconArrowStart size={16} />
              <span>{t.navCourses}</span>
            </a>
            {pkg ? (
              <span aria-current="page" className="font-semibold text-ink">
                / {ar ? pkg.titleAr : pkg.titleEn}
              </span>
            ) : null}
          </nav>

          {loading ? <Loading text={t.loading} /> : null}
          {error && error !== 'ALREADY_SUBSCRIBED' ? (
            <div className="mb-4 space-y-3">
              <Notice kind="error">{message}</Notice>
              {error === 'OFFER_CHANGED' ? (
                <Button variant="secondary" onClick={() => void load()}>
                  {t.retryLabel}
                </Button>
              ) : null}
            </div>
          ) : null}

          {receipt ? (
            <Card
              elevated
              className="mx-auto mt-6 max-w-2xl rounded-2xl border-border-strong bg-surface !p-6 text-start"
            >
              <p className="inline-flex items-center gap-1.5 rounded-full border border-success-fg/40 bg-success-bg px-3 py-1 text-xs font-extrabold text-success-fg">
                <IconCheck size={14} />
                <span>{ar ? 'تم الاشتراك بنجاح' : 'Purchase complete'}</span>
              </p>
              <h1 className="mt-3 text-2xl font-extrabold text-ink sm:text-3xl">
                {ar ? 'الباقة بقت في حسابك' : 'Your package is ready'}
              </h1>
              <p className="mt-2 text-base font-semibold text-ink">
                {ar ? receipt.titleAr : receipt.titleEn}
              </p>
              <div className="mt-4 flex flex-wrap gap-6 rounded-xl border border-border bg-field p-4 tabular-nums">
                <div>
                  <span className="block text-xs text-muted">{t.priceLabel}</span>
                  <strong className="text-lg font-extrabold tabular-nums text-ink">
                    {formatEgp(receipt.pricePiastres, lang)}
                  </strong>
                </div>
                <div>
                  <span className="block text-xs text-muted">{t.validUntil}</span>
                  <strong className="text-sm font-bold tabular-nums text-ink">
                    {displayDeadline(receipt.endsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})
                  </strong>
                </div>
              </div>
              <PackageReceiptItems items={receipt.items} endsAt={receipt.endsAt} lang={lang} />
              <a
                href="#/dashboard"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
              >
                <span>{ar ? 'افتح كورساتي' : 'Go to My learning'}</span>
                <IconArrowEnd size={18} />
              </a>
            </Card>
          ) : !loading && pkg ? (
            <div className="grid items-start gap-7 lg:grid-cols-[1.35fr_0.85fr] lg:gap-8">
              <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
                <div className="relative mb-5 overflow-hidden rounded-xl">
                  <CourseCover
                    path={pkg.coverUrl}
                    title={ar ? pkg.titleAr : pkg.titleEn}
                    subtitle={pkg.subject ? (ar ? pkg.subject.nameAr : pkg.subject.nameEn) : null}
                    priority
                  />
                </div>
                <h1 className="text-balance text-2xl font-extrabold text-ink sm:text-3xl">
                  {ar ? pkg.titleAr : pkg.titleEn}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-field px-3 py-1 font-bold tabular-nums text-ink">
                    <IconPackage size={13} className="text-primary-strong" />
                    <span>
                      {ar
                        ? `${slots.length === 1 ? 'دورة واحدة' : slots.length === 2 ? 'دورتان' : `${slots.length || 3} شهور`} · عملية شراء واحدة`
                        : `${slots.length || 3} ${slots.length === 1 ? 'course' : 'months'} · One purchase`}
                    </span>
                  </span>
                  {isPresale ? (
                    <span className="inline-flex items-center rounded-full border border-pending-fg/40 bg-pending-bg px-3 py-1 font-bold text-pending-fg">
                      {t.packagePresaleBadge}
                    </span>
                  ) : null}
                  {savingsPiastres > 0 && pkg.available && !isPresale ? (
                    <span
                      data-testid="package-savings-badge"
                      className="inline-flex items-center gap-1 rounded-full border border-success-fg/45 bg-success-bg px-3 py-1 font-extrabold tabular-nums text-success-fg"
                    >
                      {ar
                        ? `وفّر ${formatEgp(savingsPiastres, 'ar')}`
                        : `Save ${formatEgp(savingsPiastres, 'en')}`}
                    </span>
                  ) : null}
                  {pkg.grade ? (
                    <GradeBadge
                      grade={pkg.grade}
                      term={pkg.term}
                      academicYear={pkg.academicYear}
                      lang={lang}
                      studentSchoolYear={studentSchoolYear}
                      fullLabel
                      showMismatchTag
                      size="md"
                    />
                  ) : null}
                  {pkg.subject ? (
                    <span className="rounded-full border border-primary-strong/30 bg-selected px-3 py-1 font-bold text-primary-strong">
                      {t.subject}: {ar ? pkg.subject.nameAr : pkg.subject.nameEn}
                    </span>
                  ) : null}
                  {pkg.teacher ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 font-semibold text-ink">
                      <IconUser size={13} className="text-muted" />
                      <span>
                        {t.teacher}: {ar ? pkg.teacher.nameAr : pkg.teacher.nameEn}
                      </span>
                    </span>
                  ) : null}
                </div>
                <p className="mt-4 max-w-[65ch] text-base leading-relaxed text-muted">
                  {!pkg.available
                    ? ar
                      ? 'هذه الباقة غير متاحة للاشتراك حاليًا.'
                      : 'This package is no longer available for enrollment.'
                    : ar
                      ? pkg.descriptionAr
                      : pkg.descriptionEn}
                </p>
                {pkg.teacher && (ar ? pkg.teacher.bioAr : pkg.teacher.bioEn) ? (
                  <div className="mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted">
                    <strong className="mb-1 flex items-center gap-1.5 text-ink">
                      <IconUser size={15} className="text-primary-strong" />
                      <span>{t.teacherBio}</span>
                    </strong>
                    <p className="m-0">{ar ? pkg.teacher.bioAr : pkg.teacher.bioEn}</p>
                  </div>
                ) : null}

                <div className="mt-6 border-t border-border pt-5">
                  <h2 className="text-base font-extrabold text-ink">
                    {ar ? 'شهور ودورات الباقة' : 'Package months and courses'}
                  </h2>
                  {slots.length === 0 ? (
                    <div className="mt-3">
                      <Notice kind="info">
                        {ar
                          ? 'لا توجد شهور مدرجة في هذه الباقة حاليًا.'
                          : 'No slots are currently listed in this package.'}
                      </Notice>
                    </div>
                  ) : (
                    <ol className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-field">
                      {slots.map((slot, idx) => {
                        const isAvailable = slot.state === 'AVAILABLE' && Boolean(slot.course);
                        const isSlotOwned =
                          isAvailable && slot.course ? ownedSlotCourseIds.has(slot.course.id) : false;
                        const monthLabel =
                          localizeTeachingMonth(slot.teachingMonth, lang) ?? slot.teachingMonth;
                        return (
                          <li
                            key={slot.position}
                            className="p-3.5 text-sm"
                            aria-disabled={!isAvailable || undefined}
                          >
                            <div className="flex items-start gap-3">
                              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary-strong/30 bg-selected text-xs font-extrabold tabular-nums text-primary-strong">
                                {ar ? ['١', '٢', '٣'][idx] ?? idx + 1 : idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  {isAvailable && slot.course ? (
                                    <a
                                      className="font-bold text-ink no-underline transition-colors hover:text-primary-strong"
                                      href={publicHref('#/courses/' + encodeURIComponent(slot.course.slug), lang)}
                                    >
                                      {ar ? slot.course.titleAr : slot.course.titleEn}
                                    </a>
                                  ) : (
                                    <span className="font-bold text-ink">
                                      {monthLabel || (ar ? `الشهر ${slot.position}` : `Month ${slot.position}`)}
                                      {scopeMetaLine ? (
                                        <span className="font-normal text-muted"> · {scopeMetaLine}</span>
                                      ) : null}
                                    </span>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {isSlotOwned ? (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-success-fg/40 bg-success-bg px-2.5 py-0.5 text-xs font-extrabold text-success-fg">
                                        <IconCheck size={12} />
                                        <span>{ar ? 'مشترك' : 'Owned'}</span>
                                      </span>
                                    ) : null}
                                    <span
                                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                                        isAvailable
                                          ? 'border-success-fg/35 bg-success-bg text-success-fg'
                                          : 'border-pending-fg/35 bg-pending-bg text-pending-fg'
                                      }`}
                                    >
                                      {isAvailable
                                        ? t.packageSlotAvailable
                                        : t.packageSlotComingSoonHint}
                                    </span>
                                  </div>
                                </div>
                                {isAvailable && monthLabel ? (
                                  <p className="mt-1 text-xs font-semibold text-muted">{monthLabel}</p>
                                ) : null}
                                {!isAvailable ? (
                                  <div className="mt-2">
                                    <Notice kind="info">
                                      {ar
                                        ? 'هذا الشهر لم يُنشر بعد — سيُفتح في حسابك تلقائيًا بمجرد نشره. يبقى موعد انتهاء الباقة ثابتًا دون تغيير.'
                                        : 'This month is not published yet — it unlocks automatically in your account upon publication. The package end date stays the same.'}
                                    </Notice>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                {isPresale && pkg.available ? (
                  <div className="mt-5" data-testid="package-presale-disclosure">
                    <Notice kind="info">{presaleDisclosure}</Notice>
                  </div>
                ) : null}

                {review?.warnings.length ? (
                  <div className="mt-5">
                    <Notice kind="info">
                      {ar
                        ? 'لديك اشتراك نشط بالفعل في دورة أو أكثر ضمن هذه الباقة. يمكنك شراء الباقة بالسعر الموضّح، مع الاحتفاظ بأي مدة وصول أطول لديك.'
                        : 'You already have access to some included courses. You may buy at the displayed price; existing longer access is preserved.'}
                    </Notice>
                  </div>
                ) : null}
              </Card>

              <aside id="package-checkout" className="min-w-0 scroll-mt-24 lg:sticky lg:top-24">
                <Card
                  elevated
                  className="rounded-2xl border-border-strong bg-surface !p-5 text-start tabular-nums sm:!p-6"
                >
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
                        {ar
                          ? 'هذه الباقة غير متاحة للشراء حاليًا.'
                          : 'This package is not currently available for purchase.'}
                      </Notice>
                      <a
                        href={publicHref('#/courses', lang)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
                        <IconArrowEnd size={18} />
                      </a>
                    </div>
                  ) : error === 'ALREADY_SUBSCRIBED' ? (
                    <div className="mt-4 space-y-4" data-testid="package-already-owned">
                      <Notice kind="success">
                        {ar
                          ? 'اشتراكك في هذه الباقة أو جميع كورساتها نشط بالفعل. يمكنك المتابعة من صفحة دوراتي.'
                          : 'You already have active access to this package or all of its courses. Continue from My learning.'}
                      </Notice>
                      <a
                        href="#/dashboard"
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{ar ? 'افتح دوراتي' : 'Open my learning'}</span>
                        <IconArrowEnd size={18} />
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
                            <span className="text-base font-semibold text-muted line-through">
                              {formatEgp(pkg.pricePiastres, lang)}
                            </span>
                            <span className="text-primary-strong">
                              {appliedCoupon.finalPricePiastres === 0
                                ? ar
                                  ? 'مجاني بالكوبون'
                                  : 'Free with coupon'
                                : formatEgp(appliedCoupon.finalPricePiastres, lang)}
                            </span>
                          </span>
                        ) : (
                          formatEgp(pkg.pricePiastres, lang)
                        )}
                      </dd>
                      {savingsPiastres > 0 && !appliedCoupon && !isPresale ? (
                        <p className="mt-1.5 text-xs font-bold tabular-nums text-success-fg">
                          {ar
                            ? `إجمالي الدورات منفردة ${formatEgp(pkg.pricePiastres + savingsPiastres, 'ar')} — وفّر ${formatEgp(savingsPiastres, 'ar')}`
                            : `Separate total ${formatEgp(pkg.pricePiastres + savingsPiastres, 'en')} — Save ${formatEgp(savingsPiastres, 'en')}`}
                        </p>
                      ) : !appliedCoupon ? (
                        <p className="mt-1.5 text-xs font-semibold text-muted">
                          {ar
                            ? `تضم ${slots.length || 3} شهور بسعر موحّد وموعد انتهاء مشترك.`
                            : `Includes ${slots.length || 3} specified months for one price and one shared end date.`}
                        </p>
                      ) : null}
                    </div>
                    {appliedCoupon ? (
                      <div className="py-3">
                        <dt className="text-xs font-semibold text-muted">
                          {ar ? 'خصم الكوبون' : 'Coupon discount'} (
                          <bdi dir="ltr" className="font-mono font-bold text-ink">
                            {appliedCoupon.code}
                          </bdi>
                          )
                        </dt>
                        <dd className="mt-1 text-sm font-extrabold tabular-nums text-success-fg">
                          -{formatEgp(appliedCoupon.discountPiastres, lang)}
                        </dd>
                      </div>
                    ) : null}
                    <div className="py-3">
                      <dt className="text-xs font-semibold text-muted">
                        {ar ? 'موعد انتهاء جميع دورات الباقة' : 'All included courses end together'}
                      </dt>
                      <dd className="mt-1 flex items-center gap-1.5 text-sm font-bold tabular-nums text-ink">
                        <IconClock size={14} className="shrink-0 text-muted" />
                        <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                          {displayDeadline(pkg.endsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})
                        </span>
                      </dd>
                    </div>
                    {balance !== null ? (
                      <div className="pt-3">
                        <dt className="text-xs font-semibold text-muted">{t.walletBalance}</dt>
                        <dd className="mt-1 text-base font-extrabold tabular-nums text-ink">
                          {formatEgp(balance, lang)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>

                  {status === 'authenticated' &&
                  user?.role === 'STUDENT' &&
                  pkg.available &&
                  pkg.pricePiastres > 0 ? (
                    <div className="mt-4 rounded-control border border-border bg-field/60 p-3.5">
                      <label htmlFor="package-coupon-input" className="block text-xs font-bold text-ink">
                        {ar ? 'عندك كود خصم على الباقة؟' : 'Have a package promo coupon?'}
                      </label>
                      {appliedCoupon ? (
                        <div
                          role="status"
                          data-testid="package-coupon-applied"
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-success-fg/30 bg-success-bg px-3 py-2 text-xs font-bold text-success-fg"
                        >
                          <span>
                            {ar ? (
                              <>
                                ✓ تم تطبيق <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — وفّرت{' '}
                                {formatEgp(appliedCoupon.discountPiastres, lang)}
                              </>
                            ) : (
                              <>
                                ✓ Applied <bdi dir="ltr" className="font-mono">{appliedCoupon.code}</bdi> — saved{' '}
                                {formatEgp(appliedCoupon.discountPiastres, lang)}
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            data-testid="package-coupon-remove"
                            onClick={() => {
                              setAppliedCoupon(null);
                              setCouponError('');
                            }}
                            className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-extrabold text-error-fg transition-colors hover:border-error-fg/50"
                          >
                            {ar ? 'إزالة ×' : 'Remove ×'}
                          </button>
                        </div>
                      ) : (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void applyCoupon();
                          }}
                          className="mt-2 flex flex-wrap gap-2"
                        >
                          <input
                            id="package-coupon-input"
                            type="text"
                            dir="ltr"
                            value={couponInput}
                            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                            placeholder={ar ? 'مثال: BUNDLE100' : 'e.g. BUNDLE100'}
                            data-testid="package-coupon-input"
                            className={`${textInputClassName(false, 'font-mono uppercase')} min-w-[140px] flex-1`}
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="secondary"
                            data-testid="package-coupon-apply"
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

                  <div className="mt-5">
                    {status === 'anonymous' ? (
                      <div className="space-y-3">
                        <a
                          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                          href={`#/checkout?type=package&id=${encodeURIComponent(pkg.id)}`}
                        >
                          <span>
                            {ar
                              ? `إتمام الشراء (Checkout) — ${formatEgp(pkg.pricePiastres, 'ar')}`
                              : `Proceed to checkout — ${formatEgp(pkg.pricePiastres, 'en')}`}
                          </span>
                          <IconArrowEnd size={18} />
                        </a>
                        <a
                          className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-border px-4 py-1.5 text-xs font-bold text-muted no-underline transition-colors hover:border-primary-strong hover:text-primary-strong"
                          href={loginHashWithReturn(`#/package/${encodeURIComponent(pkg.id)}`)}
                        >
                          {ar ? 'تسجيل الدخول للدفع بالمحفظة' : 'Sign in to pay with wallet'}
                        </a>
                        <p className="text-xs leading-relaxed text-muted">
                          {ar
                            ? 'دفع آمن بالجنيه المصري عبر بوابة الدفع الإلكتروني (قيد التفعيل) أو محفظة FAYQ (فودافون كاش / إنستاباي).'
                            : 'Pay securely in EGP via online payment gateway (awaiting activation) or FAYQ wallet (Vodafone Cash / InstaPay).'}
                        </p>
                      </div>
                    ) : user?.role === 'ADMIN' ? (
                      <Notice kind="info">
                        {ar
                          ? 'شراء الباقات متاح لحسابات الطلاب فقط.'
                          : 'Package purchases are available to student accounts.'}
                      </Notice>
                    ) : balance !== null &&
                      balance < (appliedCoupon ? appliedCoupon.finalPricePiastres : pkg.pricePiastres) ? (
                      <a
                        href={`#/wallet/recharge?amount=${Math.max(1, Math.ceil(((appliedCoupon ? appliedCoupon.finalPricePiastres : pkg.pricePiastres) - balance) / 100))}`}
                        onClick={() => {
                          try {
                            window.sessionStorage.setItem(
                              'fayq_return_purchase_hash',
                              `#/package/${encodeURIComponent(pkg.id)}`,
                            );
                          } catch {
                            /* ignore */
                          }
                        }}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{t.goRecharge}</span>
                        <IconArrowEnd size={18} />
                      </a>
                    ) : (
                      <div className="space-y-3">
                        {balance !== null ? (
                          <div className="flex items-center justify-between rounded-control border border-border bg-field px-3 py-2 text-xs font-semibold tabular-nums">
                            <span className="text-muted">
                              {ar ? 'رصيدك بعد الشراء' : 'Balance after purchase'}
                            </span>
                            <span className="font-extrabold text-ink">
                              {formatEgp(
                                Math.max(
                                  0,
                                  balance - (appliedCoupon ? appliedCoupon.finalPricePiastres : pkg.pricePiastres),
                                ),
                                lang,
                              )}
                            </span>
                          </div>
                        ) : null}
                        <FormActions className="!mt-2">
                        <Button
                          className="w-full"
                          disabled={busy || !review}
                          disabledReason={
                            busy
                              ? undefined
                              : {
                                  ar: 'استنّى لحظة لحد ما بيانات الباقة تتحمّل الأول قبل ما تأكّد الشراء.',
                                  en: 'Wait for the package review to load before confirming purchase.',
                                }
                          }
                          onClick={() => {
                            if (effectiveMismatch) {
                              setMismatchOpen(true);
                            } else {
                              void buy(false);
                            }
                          }}
                        >
                          {busy
                            ? t.loading
                            : ar
                              ? 'تأكيد شراء الباقة'
                              : 'Confirm package purchase'}
                        </Button>
                      </FormActions>
                        <a
                          className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-border px-4 py-1.5 text-xs font-bold text-muted no-underline transition-colors hover:border-primary-strong hover:text-primary-strong"
                          href={`#/checkout?type=package&id=${encodeURIComponent(pkg.id)}`}
                        >
                          {ar ? 'الدفع عبر صفحة إتمام الشراء (Checkout)' : 'Open full checkout page'}
                        </a>
                      </div>
                    )}
                  </div>
                    </>
                  )}
                </Card>
              </aside>
            </div>
          ) : null}
        </section>
      </Container>
      {pkg && effectiveMismatch ? (
        <GradeMismatchConfirmDialog
          open={mismatchOpen}
          itemType="package"
          itemTitle={ar ? pkg.titleAr : pkg.titleEn}
          studentGrade={effectiveMismatch.studentGrade}
          targetGrade={effectiveMismatch.targetGrade}
          pricePiastres={appliedCoupon ? appliedCoupon.finalPricePiastres : pkg.pricePiastres}
          lang={lang}
          busy={busy}
          onCancel={() => setMismatchOpen(false)}
          onConfirm={() => void buy(true)}
        />
      ) : null}
    </main>
  );
}
