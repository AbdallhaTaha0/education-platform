import { useCallback, useEffect, useRef, useState } from 'react';
import { publicHref } from '../../../seo/paths';
import { useLang, localizeCode, type Lang } from '../../../i18n';
import { IconArrowEnd, IconArrowStart, IconCheck, IconPlay } from '../../../components/ui/Icons';
import { EmptyState, Loading, Notice } from '../../../components/ui/Notice';
import { Button } from '../../../components/ui/Button';
import { gradeLabel } from '../../academic/model';
import { usePublicCourses } from '../../catalog/hooks/usePublicCourses';
import { useOwnedCourseIds } from '../../catalog/hooks/useOwnedCourseIds';
import type { PublicCourse } from '../../catalog/types/models';
import { homeHeroImage } from '../../../seo/metadata';
import { getScrollBehavior, scrollSmoothIfAllowed } from '../../../utils/scroll';
import learningBanner1280 from '../../../assets/fayq-learning-1280.webp';
import aliTahaBanner1280 from '../../../assets/fayq-ali-taha-1280.webp';
import saifBanner1280 from '../../../assets/fayq-saif-1280.webp';

const FALLBACK_COVERS = [
  learningBanner1280,
  homeHeroImage,
  aliTahaBanner1280,
  saifBanner1280,
] as const;

function formatCoursePrice(course: PublicCourse, lang: Lang): string {
  const plan = course.plans[0];
  if (!plan) return lang === 'ar' ? 'راجع التفاصيل' : 'See details';
  if (plan.currentPricePiastres === 0) return lang === 'ar' ? 'مجاني' : 'Free';
  const egp = Math.round(plan.currentPricePiastres / 100);
  return lang === 'ar' ? `${egp} ج.م` : `${egp} EGP`;
}

function formatCourseAccess(course: PublicCourse, lang: Lang): string {
  const plan = course.plans[0];
  if (!plan) return lang === 'ar' ? 'اشتراك واضح المدة' : 'Clear access terms';
  if (plan.accessMode === 'UNTIL_REMOVAL') {
    return lang === 'ar' ? 'مفتوح بدون تاريخ انتهاء' : 'Open access';
  }
  if (plan.accessMode === 'TERM_END') {
    return lang === 'ar' ? 'حتى نهاية الترم' : 'Until term end';
  }
  if (plan.accessMode === 'YEAR_END') {
    return lang === 'ar' ? 'حتى نهاية السنة' : 'Until year end';
  }
  if (plan.durationDays) {
    return lang === 'ar' ? `${plan.durationDays} يوم من الشراء` : `${plan.durationDays} days`;
  }
  return lang === 'ar' ? 'اشتراك محدد المدة' : 'Fixed-duration access';
}

export function HomeCourseCarousel({
  grade,
  onGradeChange,
  onSelectCourse,
}: {
  grade: string;
  onGradeChange: (value: string) => void;
  onSelectCourse: (slug: string) => void;
}): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const c = (a: string, e: string): string => (ar ? a : e);
  const { loading, courses, error, reload } = usePublicCourses();
  const ownedCourseIds = useOwnedCourseIds();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const visibleCourses = grade
    ? courses.filter((course) => course.academic?.grade === grade)
    : courses;

  const syncCarouselScroll = useCallback((): void => {
    const track = trackRef.current;
    if (!track || visibleCourses.length === 0) {
      setCanPrev(false);
      setCanNext(false);
      return;
    }
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const rawLeft = Math.abs(track.scrollLeft);
    setCanPrev(rawLeft > 8);
    setCanNext(rawLeft < maxScroll - 8);
    const firstCard = track.querySelector<HTMLElement>('[data-carousel-card]');
    const step = (firstCard?.offsetWidth ?? 340) + 20;
    if (step > 0) {
      const idx = Math.max(0, Math.min(visibleCourses.length - 1, Math.round(rawLeft / step)));
      setActiveIndex(idx);
    }
  }, [visibleCourses.length]);

  useEffect(() => {
    setActiveIndex((prev) =>
      visibleCourses.length === 0 ? 0 : Math.min(prev, visibleCourses.length - 1),
    );
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncCarouselScroll) : 0;
    syncCarouselScroll();
    window.addEventListener('resize', syncCarouselScroll);
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      window.removeEventListener('resize', syncCarouselScroll);
    };
  }, [visibleCourses.length, syncCarouselScroll]);

  useEffect(() => {
    const track = trackRef.current;
    if (track) track.scrollLeft = 0;
    setActiveIndex(0);
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncCarouselScroll) : 0;
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    };
  }, [grade, syncCarouselScroll]);

  function scrollByCard(direction: -1 | 1): void {
    const track = trackRef.current;
    if (!track || visibleCourses.length === 0) return;
    const firstCard = track.querySelector<HTMLElement>('[data-carousel-card]');
    const step = (firstCard?.offsetWidth ?? 340) + 20;
    const delta = (ar ? -1 : 1) * direction * step;
    track.scrollBy({ left: delta, behavior: getScrollBehavior() });
    setActiveIndex((prev) =>
      Math.max(0, Math.min(visibleCourses.length - 1, prev + direction)),
    );
  }

  function scrollToIndex(index: number): void {
    const track = trackRef.current;
    if (!track) return;
    const cards = track.querySelectorAll<HTMLElement>('[data-carousel-card]');
    scrollSmoothIfAllowed(cards[index], { inline: 'start', block: 'nearest' });
    setActiveIndex(index);
  }

  return (
    <section
      id="catalog-section"
      aria-labelledby="catalog-title"
      className="bg-canvas pt-8 pb-12 text-ink min-[641px]:pt-10 min-[641px]:pb-16"
    >
      <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 min-[641px]:mb-5 min-[641px]:gap-4">
          <div>
            <h2
              id="catalog-title"
              tabIndex={-1}
              className="m-0 scroll-mt-[100px] text-[clamp(26px,3.1vw,38px)] font-black leading-[1.22]"
            >
              {c('الكورسات المتاحة للاشتراك', 'Available courses')}
            </h2>
            <p className="mt-1.5 mb-0 text-base font-semibold text-muted">
              {c(
                'تصفّح كورسات الشرح الشهري والمراجعات حسب صفّك الدراسي بسعر ومدة اشتراك واضحين.',
                'Browse monthly classes and exam revisions by grade with clear EGP pricing and access terms.',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {visibleCourses.length > 1 ? (
              <div className="inline-flex items-center gap-2" aria-label={c('التحكم في الكاروسيل', 'Carousel controls')}>
                <span dir="ltr" className="text-xs font-bold tabular-nums text-muted md:hidden" aria-live="polite">
                  {activeIndex + 1} / {visibleCourses.length}
                </span>
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => scrollByCard(-1)}
                  aria-label={c('الكورس السابق', 'Previous course')}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface text-ink shadow-rest transition-colors duration-150 hover:border-primary-strong hover:bg-selected hover:text-primary-strong disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <IconArrowStart size={18} />
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => scrollByCard(1)}
                  aria-label={c('الكورس التالي', 'Next course')}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface text-ink shadow-rest transition-colors duration-150 hover:border-primary-strong hover:bg-selected hover:text-primary-strong disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <IconArrowEnd size={18} />
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div
          role="group"
          aria-label={c('اختر الصف الدراسي', 'Choose your grade')}
          className="mb-5 grid grid-cols-1 gap-3 min-[641px]:grid-cols-3 min-[961px]:gap-4"
        >
          {[
            {
              value: '',
              title: c('كل الصفوف', 'All grades'),
              sub: c('استعرض كل الكورسات المتاحة', 'Browse all published courses'),
              badge: '★',
            },
            {
              value: 'FIRST_SECONDARY',
              title: gradeLabel('FIRST_SECONDARY', lang),
              sub: c('منهج البرمجة والذكاء الاصطناعي', 'Programming & AI curriculum'),
              badge: ar ? '1ث' : 'G10',
            },
            {
              value: 'SECOND_SECONDARY',
              title: gradeLabel('SECOND_SECONDARY', lang),
              sub: c('علوم البيانات والبرمجة التطبيقية', 'Data science & applied coding'),
              badge: ar ? '2ث' : 'G11',
            },
          ].map((opt) => {
            const active = grade === opt.value;
            return (
              <button
                key={opt.value || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onGradeChange(opt.value);
                  setActiveIndex(0);
                }}
                className={`flex cursor-pointer items-center justify-start gap-3 rounded-[16px] border-2 p-3 text-start transition-[transform,border-color,box-shadow,background-color] duration-200 hover:-translate-y-[2px] min-[961px]:px-4 min-[961px]:py-3 ${
                  active
                    ? 'border-primary-strong bg-selected text-primary-strong shadow-lift'
                    : 'border-border bg-surface text-ink shadow-rest hover:border-primary-strong/50 hover:shadow-lift'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-black ${
                    active ? 'bg-primary text-primary-ink' : 'border border-border bg-elevated text-primary-strong'
                  }`}
                >
                  {opt.badge}
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-black min-[961px]:text-base">{opt.title}</strong>
                  <span className={`block truncate text-xs font-bold ${active ? 'text-primary-strong' : 'text-muted'}`}>
                    {opt.sub}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {loading ? <Loading text={t.loading} /> : null}

        {!loading && error ? (
          <div className="space-y-3">
            <Notice kind="error">{localizeCode(t, error)}</Notice>
            <Button variant="secondary" onClick={reload}>
              {c('إعادة المحاولة', 'Try again')}
            </Button>
          </div>
        ) : null}

        {!loading && !error && visibleCourses.length === 0 ? (
          <EmptyState
            text={c(
              'لا توجد كورسات منشورة لهذا الاختيار حاليًا. جرّب عرض كل الصفوف أو تصفّح دليل الكورسات الكامل.',
              'No published courses match this grade yet. Try viewing all grades or open the full course catalog.',
            )}
          />
        ) : null}

        {!loading && !error && visibleCourses.length > 0 ? (
          <>
            <div
              ref={trackRef}
              onScroll={syncCarouselScroll}
              role="region"
              aria-roledescription="carousel"
              aria-label={c('كاروسيل الكورسات', 'Courses carousel')}
              className="hl-carousel-track flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth px-0.5 pt-1.5 pb-4"
            >
              {visibleCourses.map((course, idx) => {
                const owned = ownedCourseIds.has(course.id);
                const prevPrice = course.plans[0]?.previousPricePiastres;
                const apiBase = (import.meta.env['VITE_API_BASE'] as string | undefined) || '/api';
                const fallbackCover = FALLBACK_COVERS[idx % FALLBACK_COVERS.length]!;
                const coverSrc = course.coverUrl
                  ? course.coverUrl.startsWith('http://') ||
                    course.coverUrl.startsWith('https://') ||
                    course.coverUrl.startsWith('/api/') ||
                    course.coverUrl.startsWith('/brand/')
                    ? course.coverUrl
                    : `${apiBase}${course.coverUrl}`
                  : fallbackCover;
                const href = owned
                  ? `#/learn/${encodeURIComponent(course.slug)}`
                  : publicHref(`#/courses/${encodeURIComponent(course.slug)}`, lang);
                return (
                  <article
                    key={course.id}
                    data-carousel-card=""
                    className={`group flex w-full flex-none snap-start flex-col overflow-hidden rounded-[20px] border border-border-strong/70 bg-surface text-ink shadow-rest transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-primary-strong/60 hover:shadow-lift ${
                      visibleCourses.length <= 2
                        ? 'min-[720px]:w-[calc(50%-10px)] min-[961px]:min-w-[340px] max-w-[420px]'
                        : 'min-[720px]:w-[calc(50%-10px)] min-[960px]:w-[calc(33.333%-14px)]'
                    }`}
                  >
                    <div className="relative aspect-[16/9] max-h-[195px] overflow-hidden bg-[#0d141b]">
                      <img
                        src={coverSrc}
                        alt={ar ? course.titleAr : course.titleEn}
                        width={1280}
                        height={720}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          if (e.currentTarget.getAttribute('src') !== fallbackCover) {
                            e.currentTarget.src = fallbackCover;
                          }
                        }}
                        className="block h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      {owned ? (
                        <div className="absolute start-3 top-3 flex flex-wrap gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-lg border border-success-fg/40 bg-success-bg/95 px-2.5 py-1 text-xs font-extrabold text-success-fg shadow-rest backdrop-blur-md">
                            <IconCheck size={12} />
                            <span>{c('مشترك', 'Owned')}</span>
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-selected px-2 py-0.5 text-[11px] font-bold text-primary-strong">
                            {gradeLabel(course.academic?.grade, lang)}
                          </span>
                          {course.subject ? (
                            <span className="rounded-md border border-border-strong bg-elevated px-2 py-0.5 text-[11px] font-bold text-ink/85">
                              {ar ? course.subject.nameAr : course.subject.nameEn}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="m-0 text-lg font-black leading-[1.38] text-ink">
                          {ar ? course.titleAr : course.titleEn}
                        </h3>
                        <p className="mt-1.5 mb-0 line-clamp-2 text-sm leading-[1.6] text-muted">
                          {ar ? course.descriptionAr : course.descriptionEn}
                        </p>
                      </div>

                      <div>
                        <div className="mt-3 flex w-full items-baseline justify-between gap-2 border-t border-border pt-3">
                          {owned ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-success-fg">
                              <IconCheck size={14} />
                              <span>{c('اشتراكك نشط', 'Active access')}</span>
                            </span>
                          ) : (
                            <>
                              <div>
                                <span className="text-lg font-black tabular-nums text-primary-strong">
                                  {formatCoursePrice(course, lang)}
                                </span>
                                {prevPrice ? (
                                  <span className="ms-2 text-[13px] font-semibold tabular-nums text-muted line-through">
                                    {ar ? `${Math.round(prevPrice / 100)} ج.م` : `${Math.round(prevPrice / 100)} EGP`}
                                  </span>
                                ) : null}
                              </div>
                              <span className="text-[12.5px] font-bold text-muted">
                                {formatCourseAccess(course, lang)}
                              </span>
                            </>
                          )}
                        </div>
                        <a
                          href={href}
                          aria-label={
                            (owned ? c('افتح الكورس: ', 'Open course: ') : c('عرض تفاصيل الكورس: ', 'View course offer: ')) +
                            (ar ? course.titleAr : course.titleEn)
                          }
                          onClick={(e) => {
                            if (!owned && href.startsWith('#')) {
                              e.preventDefault();
                              onSelectCourse(course.slug);
                            }
                          }}
                          className="mt-3.5 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-transparent bg-primary px-5 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-[background-color,transform,box-shadow] duration-150 hover:-translate-y-px hover:bg-primary-hover"
                        >
                          {owned ? (
                            <>
                              <IconPlay size={15} />
                              <span>{c('افتح الكورس', 'Open course')}</span>
                            </>
                          ) : (
                            <>
                              <span>{c('عرض تفاصيل الكورس', 'View course offer')}</span>
                              <IconArrowEnd size={16} />
                            </>
                          )}
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {visibleCourses.length > 1 ? (
              <div className="mt-2.5 flex items-center justify-center" role="group" aria-label={c('شرائح الكورسات', 'Course slides')}>
                {visibleCourses.map((course, idx) => (
                  <button
                    key={course.id}
                    type="button"
                    aria-current={activeIndex === idx ? 'true' : undefined}
                    aria-label={ar ? `الانتقال إلى الكورس ${idx + 1}` : `Go to course ${idx + 1}`}
                    onClick={() => scrollToIndex(idx)}
                    className={`hl-dot relative inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center border-0 bg-transparent p-0${
                      activeIndex === idx ? ' hl-dot--active' : ''
                    }`}
                  />
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        <div className="mt-[22px] flex justify-center">
          <a
            href={publicHref('#/courses', lang)}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-border-strong bg-surface px-[18px] text-sm font-extrabold text-ink no-underline shadow-rest transition-[border-color,color,transform] duration-150 hover:-translate-y-px hover:border-primary-strong hover:text-primary-strong"
          >
            <span>{c('عرض كل الكورسات والباقات', 'Browse all courses & packages')}</span>
            <IconArrowEnd size={16} />
          </a>
        </div>
      </div>
    </section>
  );
}
