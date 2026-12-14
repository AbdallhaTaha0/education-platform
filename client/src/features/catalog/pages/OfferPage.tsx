import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { useEffect, useState } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { fetchMySubscriptions } from '../../purchase/api/client';
import { localizeCode, useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconArrowStart,
  IconBook,
  IconCheck,
  IconSpark,
  IconUser,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { PriceDisplay } from '../components/PriceDisplay';
import type { PublicCourse } from '../types/models';
import { CoursePlan } from '../../learning/components/CoursePlan';
import { useOutline } from '../../learning/hooks/useLearning';
import { ErrorBlock } from '../../learning/components/Learning';
import { CourseCover } from '../components/CourseCover';
import { gradeLabel } from '../../academic/model';

export function OfferPage({ slug }: { slug: string; onBack: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const seed = usePublicData()?.course;
  const initial = seed?.slug === slug ? seed : undefined;
  const [loading, setLoading] = useState(initial === undefined);
  const [course, setCourse] = useState<PublicCourse | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const [owned, setOwned] = useState(false);
  const [previews, setPreviews] = useState<
    Array<{ lessonId: string; titleAr: string; titleEn: string; streamUrl: string }>
  >([]);

  useEffect(() => {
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
  }, [slug]);

  useEffect(() => {
    let live = true;
    setOwned(false);
    if (user?.role === 'STUDENT' && course) {
      void fetchMySubscriptions()
        .then((rows) => {
          if (live) {
            setOwned(
              rows.some(
                (s) => s.courseId === course.id && (!s.expiresAt || Date.parse(s.expiresAt) > Date.now()),
              ),
            );
          }
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [user?.id, course?.id]);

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
      : course.academic?.teachingMonth ?? null
    : null;

  return (
    <main id="main">
      <section className="py-7 md:py-10">
        <Container>
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted"
          >
            <a
              href={publicHref('#/courses', lang)}
              className="footer-discovery inline-flex items-center gap-1.5 hover:text-primary-strong"
            >
              <IconArrowStart size={16} />
              <span>{t.courseDetailBack}</span>
            </a>
            {course ? (
              <span aria-current="page" className="font-semibold text-ink">
                / {title}
              </span>
            ) : null}
          </nav>

          {loading ? <Loading text={t.loading} /> : null}
          {error !== null ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

          {course !== null ? (
            <div className="grid items-start gap-7 lg:grid-cols-[1.35fr_0.85fr] lg:gap-8">
              <div className="min-w-0 space-y-6">
                <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
                  <div className="relative overflow-hidden rounded-xl">
                    <CourseCover path={course.coverUrl} title={title} priority />
                    {course.academic?.grade ? (
                      <span className="pointer-events-none absolute start-3 top-3 inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-canvas/95 px-3 py-1 text-xs font-bold tabular-nums text-ink backdrop-blur-md">
                        {gradeLabel(course.academic.grade, lang)}
                        {course.academic.term
                          ? ` · ${ar ? 'ترم' : 'Term'} ${course.academic.term}`
                          : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-5 space-y-3.5">
                    {course.subject || course.teacher || kindOrMonth || course.academic?.academicYear ? (
                      <div className="flex flex-wrap items-center gap-2">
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

                {owned ? <OwnedCurriculum key={course.id} slug={course.slug} /> : null}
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
                      {owned
                        ? ar
                          ? 'اشتراكك نشط'
                          : 'Active subscription'
                        : ar
                          ? 'تفاصيل الاشتراك'
                          : 'Enrollment details'}
                    </span>
                  </h2>
                  {owned ? (
                    <div className="mt-4 space-y-4">
                      <p className="text-sm leading-relaxed text-muted">
                        {ar
                          ? 'اشتراكك في الكورس ده نشط دلوقتي. تقدر تفتح قائمة الدروس وتكمّل مذاكرة على طول.'
                          : 'You have active access to this course. Open the curriculum and continue learning.'}
                      </p>
                      <a
                        href={`#/learn/${encodeURIComponent(course.slug)}`}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                      >
                        <span>{ar ? 'كمّل مذاكرة' : 'Continue learning'}</span>
                        <IconArrowEnd size={18} />
                      </a>
                    </div>
                  ) : course.plans.length === 0 ? (
                    <div className="mt-4">
                      <Notice kind="info">{t.planUnavailable}</Notice>
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-border">
                      {course.plans.map((p, index) => {
                        const isPrimary = index === 0;
                        return (
                          <div
                            key={p.id}
                            className={`space-y-4 ${index > 0 ? 'pt-4' : ''} ${index < course.plans.length - 1 ? 'pb-4' : ''}`.trim()}
                          >
                            <PriceDisplay
                              current={p.currentPricePiastres}
                              previous={p.previousPricePiastres}
                              durationDays={p.durationDays}
                              accessMode={p.accessMode}
                              accessEndsAt={p.accessEndsAt}
                            />
                            <a
                              className={
                                isPrimary
                                  ? 'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed'
                                  : 'inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-elevated px-5 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:bg-interactive'
                              }
                              href={`#/purchase/${encodeURIComponent(p.id)}`}
                            >
                              <span>{t.subscribeAction}</span>
                              <IconArrowEnd size={isPrimary ? 18 : 16} />
                            </a>
                          </div>
                        );
                      })}
                      <p className="pt-3 text-xs leading-relaxed text-muted">
                        {ar
                          ? 'دروس مسجّلة بالكامل · المنهج والملفات بتفتح فور تأكيد الاشتراك · الدفع بالمحفظة (فودافون كاش / إنستاباي).'
                          : 'Recorded lessons · Full curriculum unlocks on enrollment · Pay via wallet (Vodafone Cash / InstaPay).'}
                      </p>
                    </div>
                  )}
                </Card>
                {previews.length > 0 && !owned ? (
                  <Card
                    data-testid="course-free-preview"
                    className="mt-5 rounded-2xl border-primary/40 bg-surface !p-5 text-start"
                  >
                    <h2 className="text-base font-extrabold text-ink">
                      {ar
                        ? `معاينة مجانية: ${previews[0]!.titleAr}`
                        : `Free preview: ${previews[0]!.titleEn}`}
                    </h2>
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      controlsList="nodownload"
                      aria-label={ar ? previews[0]!.titleAr : previews[0]!.titleEn}
                      src={previews[0]!.streamUrl}
                      className="mt-3 aspect-video w-full rounded-xl border border-border bg-black"
                    />
                  </Card>
                ) : null}
              </aside>
            </div>
          ) : null}
          {course !== null && (owned || course.plans[0]) ? (
            <div className="fixed inset-x-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom,0px))] z-30 rounded-2xl border border-border-strong bg-surface/95 px-4 py-2.5 shadow-lift backdrop-blur-md md:inset-x-0 md:bottom-0 md:rounded-none md:border-x-0 md:border-b-0 md:pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] lg:hidden">
              <div className="mx-auto flex max-w-content items-center justify-between gap-3">
                <div className="min-w-0 text-start tabular-nums">
                  {owned ? (
                    <span className="text-sm font-extrabold text-success-fg">
                      {ar ? 'اشتراكك نشط' : 'Active subscription'}
                    </span>
                  ) : course.plans[0] ? (
                    <>
                      <p className="text-base font-extrabold text-ink">
                        {course.plans[0].currentPricePiastres === 0
                          ? ar ? 'مجاني' : 'Free'
                          : ar
                            ? `${(course.plans[0].currentPricePiastres / 100).toFixed(2)} ج.م`
                            : `${(course.plans[0].currentPricePiastres / 100).toFixed(2)} EGP`}
                      </p>
                      <p className="truncate text-xs text-muted">{title}</p>
                    </>
                  ) : null}
                </div>
                <a
                  href={
                    owned
                      ? `#/learn/${encodeURIComponent(course.slug)}`
                      : `#/purchase/${encodeURIComponent(course.plans[0]!.id)}`
                  }
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:scale-[0.97]"
                >
                  <span>{owned ? (ar ? 'كمّل مذاكرة' : 'Continue') : t.subscribeAction}</span>
                  <IconArrowEnd size={16} />
                </a>
              </div>
            </div>
          ) : null}
        </Container>
      </section>
    </main>
  );
}

/** The outline is fetched only for a subscribed student; the API enforces access. */
function OwnedCurriculum({ slug }: { slug: string }): JSX.Element {
  const { t, lang } = useLang();
  const { data, loading, errorCode, reload } = useOutline(slug);
  if (loading) return <Loading text={t.loading} />;
  if (errorCode || !data) {
    return (
      <ErrorBlock
        message={
          lang === 'ar'
            ? 'ما قدرناش نحمّل محتوى الكورس دلوقتي. اتأكد من اشتراكك وجرّب تاني.'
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
