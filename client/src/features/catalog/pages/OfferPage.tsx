import { useEffect, useRef, useState } from 'react';
import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { activeCourseIdsFromSubscriptions } from '../hooks/useOwnedCourseIds';
import { fetchMySubscriptions } from '../../purchase/api/client';
import { localizeCode, useLang } from '../../../i18n';
import { Container } from '../../../components/ui/Card';
import { Notice } from '../../../components/ui/Notice';
import { CourseDetailSkeleton } from '../../../components/ui/Skeletons';
import { formatEgp, type PublicCourse, type PublicPlan } from '../types/models';
import { pluralAr } from '../../../utils/format';
import { CourseHeroCard } from './offer/CourseHeroCard';
import { CoursePreviewCard, type PreviewLessonItem } from './offer/CoursePreviewCard';
import { EnrollmentSidebar } from './offer/EnrollmentSidebar';
import { OwnedCurriculum, PublicCurriculumOutline } from './offer/CurriculumSections';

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
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previews, setPreviews] = useState<PreviewLessonItem[]>([]);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);

  useEffect(() => {
    const el = sidebarRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setSidebarVisible(false);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setSidebarVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.1 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [course?.id]);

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
    void apiFetch<{ data: { previews: PreviewLessonItem[] } }>(
      `/catalog/courses/${encodeURIComponent(slug)}/preview`,
      { retryOnAuth: false },
    )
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
  const activePlan: PublicPlan | null =
    course && course.plans.length > 0
      ? (course.plans.find((p) => p.id === selectedPlanId) ?? course.plans[0]!)
      : null;
  const activeIdx = previewIdx >= 0 && previewIdx < previews.length ? previewIdx : 0;

  return (
    <main id="main">
      <section className="max-lg:pb-24 pt-3 pb-7 md:py-10">
        <Container>
          <nav aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'} className="mb-2 text-sm text-muted sm:mb-4">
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
                <CourseHeroCard
                  course={course}
                  title={title}
                  lang={lang}
                  t={t}
                  owned={owned}
                  studentSchoolYear={user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null}
                />
                {!owned && previews.length > 0 ? (
                  <CoursePreviewCard
                    previews={previews}
                    activeIdx={activeIdx}
                    previewPlaying={previewPlaying}
                    ar={ar}
                    onSelectIdx={(idx) => {
                      setPreviewIdx(idx);
                      setPreviewPlaying(false);
                    }}
                    onPlay={() => setPreviewPlaying(true)}
                  />
                ) : null}
                {owned ? (
                  <OwnedCurriculum key={course.id} slug={course.slug} />
                ) : (
                  <PublicCurriculumOutline
                    key={course.slug}
                    slug={course.slug}
                    activePreviewLessonId={previews[activeIdx]?.lessonId ?? null}
                    onSelectPreview={(lessonId) => {
                      const idx = previews.findIndex((p) => p.lessonId === lessonId);
                      if (idx >= 0) {
                        setPreviewIdx(idx);
                        setPreviewPlaying(true);
                      }
                      const el = document.querySelector<HTMLElement>('[data-testid="course-free-preview"]');
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  />
                )}
              </div>

              <div ref={sidebarRef}>
                <EnrollmentSidebar
                  course={course}
                  activePlan={activePlan}
                  selectedPlanId={selectedPlanId}
                  onSelectPlan={setSelectedPlanId}
                  owned={owned}
                  ownershipChecking={ownershipChecking}
                  userRole={user?.role}
                  studentSchoolYear={user?.schoolYear}
                  lang={lang}
                  t={t}
                  hasPreview={!owned && previews.length > 0}
                  onJumpToPreview={() => {
                    setPreviewPlaying(true);
                    const el = document.querySelector<HTMLElement>('[data-testid="course-free-preview"]');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                />
              </div>
            </div>
          ) : null}
        </Container>
      </section>
      {course !== null && user?.role !== 'ADMIN' && !sidebarVisible && !ownershipChecking && (owned || activePlan !== null) ? (
        <div
          data-testid="mobile-sticky-enroll"
          className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-border-strong bg-surface px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgb(7_10_13_/_0.18)] ring-1 ring-inset ring-white/5 lg:hidden"
        >
          <div className="min-w-0 tabular-nums">
            {owned ? (
              <p className="text-xs font-extrabold text-success-fg">
                {ar ? 'اشتراكك نشط' : 'Active access'}
              </p>
            ) : activePlan ? (
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span
                    className={`text-base font-black ${
                      activePlan.currentPricePiastres === 0
                        ? 'text-success-fg'
                        : 'text-primary-strong'
                    }`}
                  >
                    {activePlan.currentPricePiastres === 0
                      ? ar
                        ? 'مجاني'
                        : 'Free'
                      : formatEgp(activePlan.currentPricePiastres, lang)}
                  </span>
                  {activePlan.previousPricePiastres !== null &&
                  activePlan.previousPricePiastres > activePlan.currentPricePiastres ? (
                    <span className="text-xs font-semibold text-muted line-through">
                      {formatEgp(activePlan.previousPricePiastres, lang)}
                    </span>
                  ) : null}
                </div>
                {course.plans.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      sidebarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                    className="m-0 -my-2.5 inline-flex min-h-[44px] items-center gap-1 rounded-md border-0 bg-transparent py-2.5 text-start text-xs font-bold text-ink/85 hover:text-primary-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    <span>
                      {[
                        activePlan.durationDays !== null
                          ? `${activePlan.durationDays} ${t.daysUnit}`
                          : activePlan.accessMode === 'UNTIL_REMOVAL'
                            ? ar
                              ? 'وصول مفتوح'
                              : 'Open access'
                            : null,
                        ar
                          ? pluralAr(
                              course.plans.length,
                              'خطة واحدة',
                              'خطتان متاحتان',
                              'خطط متاحة',
                              'خطة متاحة',
                            )
                          : `${course.plans.length} plans`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-primary-strong"
                    >
                      <polyline points="18 15 12 9 6 15" />
                    </svg>
                  </button>
                ) : (
                  <p className="m-0 text-[11px] font-semibold text-muted">
                    {activePlan.durationDays !== null
                      ? `${activePlan.durationDays} ${t.daysUnit}`
                      : activePlan.accessMode === 'UNTIL_REMOVAL'
                        ? ar
                          ? 'وصول مفتوح'
                          : 'Open access'
                        : ''}
                  </p>
                )}
              </div>
            ) : null}
          </div>
          {owned ? (
            <a
              href={`#/learn/${encodeURIComponent(course.slug)}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-control bg-primary px-4 text-sm font-extrabold text-primary-ink transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {ar ? 'كمّل المذاكرة' : 'Continue learning'}
            </a>
          ) : activePlan ? (
            <a
              href={
                user?.role === 'STUDENT'
                  ? `#/purchase/${encodeURIComponent(activePlan.id)}`
                  : `#/login?next=${encodeURIComponent(`#/purchase/${activePlan.id}`)}`
              }
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-control bg-primary px-4 text-sm font-extrabold text-primary-ink transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {activePlan.currentPricePiastres === 0
                ? ar
                  ? 'اشترك مجانًا'
                  : 'Enroll free'
                : ar
                  ? 'اشترك الآن'
                  : 'Subscribe now'}
            </a>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
