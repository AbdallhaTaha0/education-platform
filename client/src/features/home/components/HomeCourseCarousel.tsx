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
    const step = (firstCard?.offsetWidth ?? 340) + 18;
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
    const step = (firstCard?.offsetWidth ?? 340) + 18;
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
      className="hl-section"
      aria-labelledby="catalog-title"
    >
      <div className="hl-wrap">
        <div className="hl-section__head">
          <div>
            <h2 id="catalog-title" tabIndex={-1} className="hl-section__title">
              {c('الكورسات المتاحة للاشتراك', 'Available courses')}
            </h2>
            <p className="hl-section__sub">
              {c(
                'تصفّح كورسات الشرح الشهري والمراجعات حسب صفّك الدراسي بسعر ومدة اشتراك واضحين.',
                'Browse monthly classes and exam revisions by grade with clear EGP pricing and access terms.',
              )}
            </p>
          </div>

          <div className="hl-carousel-controls">
            <div className="hl-grade-pills" role="group" aria-label={c('تصفية حسب الصف', 'Filter by grade')}>
              {[
                { value: '', label: c('الكل', 'All') },
                { value: 'FIRST_SECONDARY', label: gradeLabel('FIRST_SECONDARY', lang) },
                { value: 'SECOND_SECONDARY', label: gradeLabel('SECOND_SECONDARY', lang) },
              ].map((opt) => (
                <button
                  key={opt.value || 'all'}
                  type="button"
                  aria-pressed={grade === opt.value}
                  onClick={() => {
                    onGradeChange(opt.value);
                    setActiveIndex(0);
                  }}
                  className={`hl-grade-pill${grade === opt.value ? ' hl-grade-pill--active' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {visibleCourses.length > 1 ? (
              <div className="hl-carousel-arrows" aria-label={c('التحكم في الكاروسيل', 'Carousel controls')}>
                <span className="text-xs font-bold tabular-nums text-muted md:hidden" aria-live="polite">
                  {activeIndex + 1} / {visibleCourses.length}
                </span>
                <button
                  type="button"
                  className="hl-arrow-btn disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!canPrev}
                  onClick={() => scrollByCard(-1)}
                  aria-label={c('الكورس السابق', 'Previous course')}
                >
                  <IconArrowStart size={18} />
                </button>
                <button
                  type="button"
                  className="hl-arrow-btn disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!canNext}
                  onClick={() => scrollByCard(1)}
                  aria-label={c('الكورس التالي', 'Next course')}
                >
                  <IconArrowEnd size={18} />
                </button>
              </div>
            ) : null}
          </div>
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
              className="hl-carousel-track"
              role="region"
              aria-roledescription="carousel"
              aria-label={c('كاروسيل الكورسات', 'Courses carousel')}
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
                  <article key={course.id} className="hl-course-slide" data-carousel-card="">
                    <div className="hl-course-slide__media">
                      <img
                        src={coverSrc}
                        alt={ar ? course.titleAr : course.titleEn}
                        width={1280}
                        height={720}
                        loading={idx < 3 ? 'eager' : 'lazy'}
                        decoding="async"
                        onError={(e) => {
                          if (e.currentTarget.getAttribute('src') !== fallbackCover) {
                            e.currentTarget.src = fallbackCover;
                          }
                        }}
                      />
                      <div className="hl-course-slide__overlay">
                        <span className="hl-media-pill">
                          {gradeLabel(course.academic?.grade, lang)}
                        </span>
                        {course.subject ? (
                          <span className="hl-media-pill">
                            {ar ? course.subject.nameAr : course.subject.nameEn}
                          </span>
                        ) : null}
                        {owned ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-success-fg/40 bg-success-bg/95 px-2.5 py-1 text-xs font-extrabold text-success-fg shadow-rest backdrop-blur-md">
                            <IconCheck size={12} />
                            <span>{c('مشترك', 'Owned')}</span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="hl-course-slide__body">
                      <div>
                        <h3 className="hl-course-slide__title">
                          {ar ? course.titleAr : course.titleEn}
                        </h3>
                        <p className="hl-course-slide__desc">
                          {ar ? course.descriptionAr : course.descriptionEn}
                        </p>
                      </div>

                      <div>
                        <div className="hl-course-slide__meta">
                          {owned ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-success-fg">
                              <IconCheck size={14} />
                              <span>{c('اشتراكك نشط', 'Active access')}</span>
                            </span>
                          ) : (
                            <>
                              <div>
                                <span className="hl-price-main">{formatCoursePrice(course, lang)}</span>
                                {prevPrice ? (
                                  <span className="hl-price-old">
                                    {ar ? `${Math.round(prevPrice / 100)} ج.م` : `${Math.round(prevPrice / 100)} EGP`}
                                  </span>
                                ) : null}
                              </div>
                              <span className="hl-access-text">{formatCourseAccess(course, lang)}</span>
                            </>
                          )}
                        </div>
                        <a
                          href={href}
                          aria-label={
                            (owned ? c('افتح الكورس: ', 'Open course: ') : c('عرض تفاصيل الكورس: ', 'View course offer: ')) +
                            (ar ? course.titleAr : course.titleEn)
                          }
                          className="hl-btn-primary hl-course-slide__cta"
                          onClick={(e) => {
                            if (!owned && href.startsWith('#')) {
                              e.preventDefault();
                              onSelectCourse(course.slug);
                            }
                          }}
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
              <div className="hl-carousel-dots" role="group" aria-label={c('شرائح الكورسات', 'Course slides')}>
                {visibleCourses.map((course, idx) => (
                  <button
                    key={course.id}
                    type="button"
                    aria-current={activeIndex === idx ? 'true' : undefined}
                    aria-label={ar ? `الانتقال إلى الكورس ${idx + 1}` : `Go to course ${idx + 1}`}
                    onClick={() => scrollToIndex(idx)}
                    className={`hl-dot${activeIndex === idx ? ' hl-dot--active' : ''}`}
                  />
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        <div className="hl-carousel-foot">
          <a href={publicHref('#/courses', lang)} className="hl-btn-secondary">
            <span>{c('عرض كل الكورسات والباقات', 'Browse all courses & packages')}</span>
            <IconArrowEnd size={16} />
          </a>
        </div>
      </div>
    </section>
  );
}
