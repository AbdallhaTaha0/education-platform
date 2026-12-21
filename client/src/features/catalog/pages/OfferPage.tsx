import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { activeCourseIdsFromSubscriptions } from '../hooks/useOwnedCourseIds';
import { fetchMySubscriptions } from '../../purchase/api/client';
import { localizeCode, useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconBook,
  IconCheck,
  IconClock,
  IconPlay,
  IconSpark,
  IconUser,
} from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { CourseDetailSkeleton } from '../../../components/ui/Skeletons';
import { fetchPublicCourseOutline, type PublicCourseOutlineSection } from '../api/client';
import { PriceDisplay } from '../components/PriceDisplay';
import { formatEgp, type PublicCourse, type PublicPlan } from '../types/models';
import { CoursePlan } from '../../learning/components/CoursePlan';
import { useOutline } from '../../learning/hooks/useLearning';
import { formatClock, isKnownDuration } from '../../learning/materials/duration';
import { ErrorBlock } from '../../learning/components/Learning';
import { CourseCover } from '../components/CourseCover';
import { displayDeadline, gradeMismatchInfo, localizeTeachingMonth } from '../../academic/model';
import { GradeBadge, GradeMismatchBanner } from '../../academic/GradeBadge';

export function OfferPage({ slug }: { slug: string; onBack: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const seed = usePublicData()?.course;
  const initial = seed?.slug === slug ? seed : undefined;
  const [loading, setLoading] = useState(initial === undefined);
  const [course, setCourse] = useState<PublicCourse | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const { status: authStatus, user } = useAuth();
  const [owned, setOwned] = useState(false);
  const [ownershipResolved, setOwnershipResolved] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const planRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previews, setPreviews] = useState<
    Array<{ lessonId: string; titleAr: string; titleEn: string; streamUrl: string }>
  >([]);

  const needsOwnershipCheck = user?.role === 'STUDENT' && course !== null;
  const ownershipChecking =
    authStatus === 'loading' || (needsOwnershipCheck && !ownershipResolved);

  useEffect(() => {
    setPreviewIdx(0);
    setPreviewPlaying(false);
  }, [slug, previews]);

  useEffect(() => {
    let live = true;
    setOwned(false);
    if (authStatus === 'loading') {
      setOwnershipResolved(false);
      return;
    }
    if (user?.role === 'STUDENT' && course) {
      setOwnershipResolved(false);
      void fetchMySubscriptions()
        .then((rows) => {
          if (!live) return;
          setOwned(activeCourseIdsFromSubscriptions(rows).has(course.id));
          setOwnershipResolved(true);
        })
        .catch(() => {
          if (live) setOwnershipResolved(true);
        });
    } else if (user?.role === 'STUDENT' && !course) {
      setOwnershipResolved(false);
    } else {
      setOwnershipResolved(true);
    }
    return () => {
      live = false;
    };
  }, [authStatus, user?.id, user?.role, course?.id]);

  useEffect(() => {
    if (ownershipChecking || owned) {
      if (owned) setPreviews([]);
      return;
    }
    let live = true;
    void apiFetch<{
      data: {
        previews: Array<{ lessonId: string; titleAr: string; titleEn: string; streamUrl: string }>;
      };
    }>(`/catalog/courses/${encodeURIComponent(slug)}/preview`, { retryOnAuth: false })
      .then((res) => {
        if (live) setPreviews(res.data.previews ?? []);
      })
      .catch(() => {
        if (live) setPreviews([]);
      });
    return () => {
      live = false;
    };
  }, [slug, ownershipChecking, owned]);

  useEffect(() => {
    if (initial !== undefined) {
      setCourse(initial);
      setLoading(false);
      return;
    }
    let live = true;
    (async () => {
      setLoading(true);
      setError(null);
      setCourse(null);
      try {
        const body = await apiFetch<{ data: { course: PublicCourse } }>(
          `/catalog/courses/${encodeURIComponent(slug)}`,
          { retryOnAuth: false },
        );
        if (live) setCourse(body.data.course);
      } catch (err) {
        if (live) setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [slug, initial]);

  const title = course ? (ar ? course.titleAr : course.titleEn) : '';
  const kindOrMonth = course
    ? course.academic?.courseKind === 'REVISION'
      ? ar
        ? 'مراجعة'
        : 'Revision'
      : localizeTeachingMonth(course.academic?.teachingMonth, lang)
    : null;
  const activePlan: PublicPlan | null =
    course && course.plans.length > 0
      ? course.plans.find((p) => p.id === selectedPlanId) ?? course.plans[0]!
      : null;

  const activeIdx = previewIdx >= 0 && previewIdx < previews.length ? previewIdx : 0;
  const activePreview = previews[activeIdx] ?? previews[0];

  function planTitle(p: PublicPlan): string {
    if (p.accessMode === 'UNTIL_REMOVAL') {
      return ar ? 'وصول مفتوح دون تاريخ انتهاء' : 'Open access (no expiry)';
    }
    if (p.durationDays !== null) {
      return ar ? `اشتراك لمدة ${p.durationDays} يومًا من وقت الشراء` : `${p.durationDays} days from enrollment`;
    }
    if (p.accessEndsAt) {
      return ar ? 'وصول حتى موعد الانتهاء المحدد' : 'Access until fixed end date';
    }
    return ar ? 'خطة اشتراك' : 'Enrollment plan';
  }

  return (
    <main id="main">
      <section className="py-7 md:py-10">
        <Container>
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mb-4 text-sm text-muted"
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
                  className="footer-discovery inline-flex min-h-[44px] items-center font-semibold hover:text-primary-strong"
                >
                  {t.navCourses}
                </a>
              </li>
              {title ? (
                <>
                  <li aria-hidden="true" className="text-border-strong">/</li>
                  <li aria-current="page" className="min-w-0 truncate font-bold text-ink">
                    {title}
                  </li>
                </>
              ) : null}
            </ol>
          </nav>

          {loading ? <CourseDetailSkeleton label={t.loading} /> : null}
          {error !== null ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

          {course !== null ? (
            <div className="grid items-start gap-7 lg:grid-cols-[1.35fr_0.85fr] lg:gap-8">
              <div className="min-w-0 space-y-6">
                <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
                  {course.coverUrl ? (
                    <div className="relative mb-5 overflow-hidden rounded-xl">
                      <CourseCover path={course.coverUrl} title={title} priority />
                      {course.academic?.grade ? (
                        <div className="pointer-events-none absolute start-3 top-3">
                          <GradeBadge
                            grade={course.academic.grade}
                            term={course.academic.term}
                            lang={lang}
                            overlay
                            size="md"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-3.5">
                    {course.academic?.grade || course.subject || course.teacher || kindOrMonth || course.academic?.academicYear ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {course.academic?.grade ? (
                          <GradeBadge
                            grade={course.academic.grade}
                            term={!course.coverUrl ? course.academic.term : null}
                            lang={lang}
                            studentSchoolYear={user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null}
                            fullLabel
                            showMismatchTag={!owned}
                            size="md"
                          />
                        ) : null}
                        {course.subject ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-strong/30 bg-selected px-3 py-1 text-xs font-bold text-primary-strong">
                            <IconBook size={13} />
                            <span>{ar ? course.subject.nameAr : course.subject.nameEn}</span>
                          </span>
                        ) : null}
                        {course.teacher ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-semibold text-ink">
                            <IconUser size={13} className="text-muted" />
                            <span>{ar ? course.teacher.nameAr : course.teacher.nameEn}</span>
                          </span>
                        ) : null}
                        {kindOrMonth ? (
                          <span className="inline-flex items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold text-muted">
                            {kindOrMonth}
                          </span>
                        ) : null}
                        {course.academic?.academicYear ? (
                          <span className="inline-flex items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold tabular-nums text-muted">
                            {course.academic.academicYear}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <h1 className="text-balance text-2xl font-extrabold leading-tight text-ink sm:text-3xl">
                      {title}
                    </h1>
                    <p className="max-w-[65ch] text-pretty text-base leading-relaxed text-muted">
                      {ar ? course.descriptionAr : course.descriptionEn}
                    </p>
                    {course.teacher && (ar ? course.teacher.bioAr : course.teacher.bioEn) ? (
                      <details open className="group mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted max-lg:[&:not([open])_p]:hidden">
                        <summary className="mb-1 flex min-h-[36px] cursor-pointer list-none items-center gap-1.5 font-bold text-ink">
                          <IconUser size={15} className="text-primary-strong" />
                          <span>{t.teacherBio}</span>
                        </summary>
                        <p className="m-0 pt-1">{ar ? course.teacher.bioAr : course.teacher.bioEn}</p>
                      </details>
                    ) : null}
                  </div>
                </Card>

                {activePreview && !owned ? (
                  <Card
                    data-testid="course-free-preview"
                    className="rounded-2xl border-primary/40 bg-surface !p-5 text-start sm:!p-6"
                  >
                    <h2 className="text-base font-extrabold text-ink">
                      {ar
                        ? `معاينة مجانية: ${activePreview.titleAr}`
                        : `Free preview: ${activePreview.titleEn}`}
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                      {previews.length > 1
                        ? ar
                          ? 'شاهد الدروس المتاحة مجانًا للتعرّف على أسلوب الشرح قبل الاشتراك.'
                          : 'Watch the available free lessons to experience the teaching style before enrolling.'
                        : ar
                          ? 'شاهد الدرس الأول مجانًا للتعرّف على أسلوب الشرح قبل الاشتراك.'
                          : 'Watch the first lesson free to experience the teaching style before enrolling.'}
                    </p>
                    {previews.length > 1 ? (
                      <div
                        role="group"
                        aria-label={ar ? 'اختر درس المعاينة' : 'Choose a preview lesson'}
                        className="mt-4 flex flex-wrap gap-2"
                      >
                        {previews.map((item, idx) => {
                          const selected = idx === activeIdx;
                          return (
                            <button
                              key={item.lessonId}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => {
                                setPreviewIdx(idx);
                                setPreviewPlaying(false);
                              }}
                              className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-xl border px-3.5 py-2 text-start text-sm font-semibold transition-colors ${
                                selected
                                  ? 'border-primary-strong bg-selected text-primary-strong'
                                  : 'border-border bg-field text-ink hover:border-border-strong'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                                  selected
                                    ? 'bg-primary text-primary-ink'
                                    : 'bg-elevated text-muted'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="min-w-0 truncate">
                                {ar ? item.titleAr : item.titleEn}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                    {previewPlaying ? (
                      <video
                        key={activePreview.lessonId}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        controlsList="nodownload"
                        aria-label={ar ? activePreview.titleAr : activePreview.titleEn}
                        src={activePreview.streamUrl}
                        className="mt-4 aspect-video w-full rounded-xl border border-border bg-black"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPreviewPlaying(true)}
                        className="group mt-4 flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-[radial-gradient(circle_at_center,rgba(0,229,245,0.16),transparent_68%),linear-gradient(135deg,var(--color-elevated),var(--color-canvas))] p-5 text-center transition-colors hover:border-primary-strong"
                      >
                        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-ink shadow-lift transition-transform group-hover:scale-105">
                          <IconPlay size={24} />
                        </span>
                        <span className="text-sm font-extrabold text-ink">
                          {ar ? 'تشغيل المعاينة المجانية' : 'Play free preview'}
                        </span>
                        <span className="max-w-[44ch] text-xs text-muted">
                          {ar ? activePreview.titleAr : activePreview.titleEn}
                        </span>
                      </button>
                    )}
                  </Card>
                ) : null}

                {owned ? (
                  <OwnedCurriculum key={course.id} slug={course.slug} />
                ) : (
                  <PublicCurriculumOutline key={course.slug} slug={course.slug} />
                )}
              </div>

              <aside className="min-w-0 lg:sticky lg:top-24">
                <Card
                  elevated
                  className="rounded-2xl border-border-strong bg-surface !p-5 text-start tabular-nums sm:!p-6"
                >
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                    {owned ? (
                      <IconCheck size={17} className="text-success-fg" />
                    ) : (
                      <IconSpark size={17} className="text-primary-strong" />
                    )}
                    <span>
                      {ownershipChecking
                        ? ar
                          ? 'جاري التحقق من اشتراكك…'
                          : 'Checking enrollment…'
                        : owned
                          ? ar
                            ? 'اشتراكك نشط'
                            : 'Active subscription'
                          : ar
                            ? 'تفاصيل الاشتراك'
                            : 'Enrollment details'}
                    </span>
                  </h2>
                  {!owned && user?.role === 'STUDENT' ? (() => {
                    const mismatch = gradeMismatchInfo(user.schoolYear, course.academic?.grade);
                    return mismatch ? (
                      <GradeMismatchBanner
                        studentGrade={mismatch.studentGrade}
                        targetGrade={mismatch.targetGrade}
                        itemType="course"
                        lang={lang}
                        className="mt-4"
                      />
                    ) : null;
                  })() : null}
                  {ownershipChecking ? (
                    <div className="mt-4 space-y-3" aria-busy="true" role="status">
                      <span className="sr-only">{t.loading}</span>
                      <div className="fayq-skeleton h-10 w-32 rounded-full" />
                      <div className="fayq-skeleton h-12 w-full rounded-xl" />
                      <div className="fayq-skeleton h-4 w-4/5 rounded-full" />
                    </div>
                  ) : owned ? (
                    <div className="mt-4 space-y-4">
                      <p className="text-sm leading-relaxed text-muted">
                        {ar
                          ? 'اشتراكك في هذه الدورة نشط الآن. يمكنك فتح قائمة الدروس ومتابعة التعلّم مباشرة.'
                          : 'You have active access to this course. Open the curriculum and continue learning.'}
                      </p>
                      <a
                        href={`#/learn/${encodeURIComponent(course.slug)}`}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
                        <IconArrowEnd size={18} />
                      </a>
                    </div>
                  ) : course.plans.length === 0 ? (
                    <div className="mt-4 space-y-4">
                      <Notice kind="info">{t.planUnavailable}</Notice>
                      <a
                        href={publicHref('#/courses', lang)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{ar ? 'تصفّح الدورات المتاحة' : 'Browse available courses'}</span>
                        <IconArrowEnd size={18} />
                      </a>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-4">
                      {course.plans.length === 1 && activePlan ? (
                        <PriceDisplay
                          current={activePlan.currentPricePiastres}
                          previous={activePlan.previousPricePiastres}
                          durationDays={activePlan.durationDays}
                          accessMode={activePlan.accessMode}
                          accessEndsAt={activePlan.accessEndsAt}
                        />
                      ) : (
                        <div
                          role="radiogroup"
                          aria-label={ar ? 'اختر خطة الاشتراك' : 'Choose an enrollment plan'}
                          className="space-y-2.5"
                        >
                          {course.plans.map((p, idx) => {
                            const selected = activePlan?.id === p.id;
                            const priceLabel =
                              p.currentPricePiastres === 0
                                ? ar
                                  ? 'مجاني'
                                  : 'Free'
                                : formatEgp(p.currentPricePiastres, lang);
                            return (
                              <button
                                key={p.id}
                                ref={(el) => {
                                  if (el) planRefs.current.set(p.id, el);
                                  else planRefs.current.delete(p.id);
                                }}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                tabIndex={selected ? 0 : -1}
                                onClick={() => setSelectedPlanId(p.id)}
                                onKeyDown={(e) => {
                                  const plans = course.plans;
                                  let nextIdx: number | null = null;
                                  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                                    nextIdx = (idx + 1) % plans.length;
                                  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                                    nextIdx = (idx - 1 + plans.length) % plans.length;
                                  } else if (e.key === 'Home') {
                                    nextIdx = 0;
                                  } else if (e.key === 'End') {
                                    nextIdx = plans.length - 1;
                                  }
                                  if (nextIdx === null) return;
                                  e.preventDefault();
                                  const nextPlan = plans[nextIdx];
                                  if (!nextPlan) return;
                                  setSelectedPlanId(nextPlan.id);
                                  planRefs.current.get(nextPlan.id)?.focus();
                                }}
                                className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-start transition-colors ${
                                  selected
                                    ? 'border-primary-strong bg-selected'
                                    : 'border-border bg-field hover:border-border-strong'
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                    selected ? 'border-primary-strong bg-primary' : 'border-border-strong'
                                  }`}
                                >
                                  {selected ? <span className="h-2 w-2 rounded-full bg-primary-ink" /> : null}
                                </span>
                                <span className="min-w-0 flex-1 space-y-1">
                                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span className="text-sm font-extrabold text-ink">{planTitle(p)}</span>
                                    <span className="inline-flex items-baseline gap-2 tabular-nums">
                                      {p.previousPricePiastres !== null ? (
                                        <s className="text-sm font-medium text-muted">
                                          {formatEgp(p.previousPricePiastres, lang)}
                                        </s>
                                      ) : null}
                                      <span className="text-base font-extrabold text-primary-strong">
                                        {priceLabel}
                                      </span>
                                    </span>
                                  </span>
                                  {p.accessEndsAt ? (
                                    <span className="block text-xs font-semibold text-muted">
                                      {t.validUntil}:{' '}
                                      <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                                        {displayDeadline(p.accessEndsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})
                                      </span>
                                    </span>
                                  ) : null}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {user?.role === 'ADMIN' ? (
                        <Notice kind="info">
                          {ar
                            ? 'الاشتراك في الكورسات متاح لحسابات الطلاب فقط.'
                            : 'Course enrollment is available to student accounts.'}
                        </Notice>
                      ) : activePlan ? (
                        <div className="space-y-2.5">
                          <a
                            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                            href={`#/checkout?type=course&id=${encodeURIComponent(activePlan.id)}`}
                          >
                            <span>{t.subscribeAction}</span>
                            <IconArrowEnd size={18} />
                          </a>
                          <a
                            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-border px-4 py-1.5 text-xs font-bold text-muted no-underline transition-colors hover:border-primary-strong hover:text-primary-strong"
                            href={`#/purchase/${encodeURIComponent(activePlan.id)}`}
                          >
                            {ar ? 'الدفع السريع من رصيد المحفظة' : 'Quick pay with wallet balance'}
                          </a>
                        </div>
                      ) : null}
                      <p className="border-t border-border pt-3 text-sm leading-relaxed text-ink/80">
                        {ar
                          ? 'دروس مسجّلة بالكامل · يُفتح المنهج والملفات فور تأكيد الاشتراك · الدفع عبر المحفظة (فودافون كاش / إنستاباي).'
                          : 'Recorded lessons · Full curriculum unlocks on enrollment · Pay via wallet (Vodafone Cash / InstaPay).'}
                      </p>
                    </div>
                  )}
                </Card>
              </aside>
            </div>
          ) : null}
        </Container>
      </section>
    </main>
  );
}

/** Read-only syllabus outline shown to visitors who are not enrolled. */
function PublicCurriculumOutline({ slug }: { slug: string }): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [sections, setSections] = useState<PublicCourseOutlineSection[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setSections(null);
    void fetchPublicCourseOutline(slug)
      .then((data) => {
        if (live) setSections(data.sections ?? []);
      })
      .catch(() => {
        if (live) setSections([]);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6" aria-busy="true">
        <div className="fayq-skeleton h-5 w-36 rounded-full" />
        <div className="mt-4 space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="fayq-skeleton h-12 w-full rounded-xl" />
          ))}
        </div>
      </Card>
    );
  }

  if (!sections || sections.length === 0) return null;
  const totalLessons = sections.reduce((sum, s) => sum + s.lessons.length, 0);

  return (
    <Card
      data-testid="course-public-outline"
      className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-ink sm:text-lg">
          <IconBook size={18} className="text-primary-strong" />
          <span>{ar ? 'محتوى الدورة' : 'Course syllabus'}</span>
        </h2>
        <span className="text-xs font-bold tabular-nums text-muted">
          {ar
            ? `${sections.length} أقسام · ${totalLessons} دروس`
            : `${sections.length} section${sections.length === 1 ? '' : 's'} · ${totalLessons} lesson${totalLessons === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="space-y-4">
        {sections.map((section, sIdx) => (
          <div key={section.id} className="overflow-hidden rounded-xl border border-border bg-field/40">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-elevated/70 px-4 py-3">
              <h3 className="text-sm font-extrabold text-ink sm:text-base">
                <span className="me-1.5 tabular-nums text-primary-strong">{sIdx + 1}.</span>
                {ar ? section.titleAr : section.titleEn}
              </h3>
              <span className="text-xs font-semibold tabular-nums text-muted">
                {ar
                  ? `${section.lessons.length} دروس`
                  : `${section.lessons.length} lesson${section.lessons.length === 1 ? '' : 's'}`}
              </span>
            </div>
            <ul className="divide-y divide-border/70">
              {section.lessons.map((lesson) => (
                <li
                  key={lesson.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="min-w-0 font-semibold text-ink">
                      {ar ? lesson.titleAr : lesson.titleEn}
                    </span>
                    {lesson.isFreePreview ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-selected px-2 py-0.5 text-[11px] font-bold text-primary-strong">
                        <IconPlay size={11} />
                        <span>{ar ? 'معاينة مجانية' : 'Free preview'}</span>
                      </span>
                    ) : null}
                    {lesson.quizCount > 0 ? (
                      <span className="inline-flex items-center rounded-full border border-border-strong bg-surface px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted">
                        {ar
                          ? `${lesson.quizCount} ${lesson.quizCount === 1 ? 'اختبار' : 'اختبارات'}`
                          : `${lesson.quizCount} quiz${lesson.quizCount === 1 ? '' : 'zes'}`}
                      </span>
                    ) : null}
                  </div>
                  {isKnownDuration(lesson.durationSeconds) ? (
                    <span
                      dir="ltr"
                      className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums text-muted"
                    >
                      <IconClock size={12} />
                      <span>{formatClock(lesson.durationSeconds)}</span>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** The outline is fetched only for a subscribed student; the API enforces access. */
function OwnedCurriculum({ slug }: { slug: string }): JSX.Element {
  const { t, lang } = useLang();
  const { data, loading, errorCode, reload } = useOutline(slug);
  if (loading) {
    return (
      <Card className="rounded-2xl border-border bg-surface !p-5 sm:!p-6" aria-busy="true" role="status">
        <span className="sr-only">{t.loading}</span>
        <div className="fayq-skeleton h-5 w-40 rounded-full" />
        <div className="mt-4 space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="fayq-skeleton h-12 w-full rounded-xl" />
          ))}
        </div>
      </Card>
    );
  }
  if (errorCode || !data) {
    return (
      <ErrorBlock
        message={
          lang === 'ar'
            ? 'تعذّر تحميل محتوى الدورة حاليًا. تحقّق من اشتراكك وحاول مرة أخرى.'
            : 'Could not load the course plan. Check your subscription and try again.'
        }
        retryLabel={t.retry}
        onRetry={reload}
      />
    );
  }
  return (
    <CoursePlan
      sections={data.sections}
      selectedLessonId={null}
      onSelect={(id) => {
        window.location.hash = `#/learn/${encodeURIComponent(slug)}?lesson=${encodeURIComponent(id)}`;
      }}
    />
  );
}
