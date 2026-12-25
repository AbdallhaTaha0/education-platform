import { useEffect, useState } from 'react';
import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { activeCourseIdsFromSubscriptions } from '../hooks/useOwnedCourseIds';
import { fetchMySubscriptions } from '../../purchase/api/client';
import { localizeCode, useLang } from '../../../i18n';
import { Container } from '../../../components/ui/Card';
import { Notice } from '../../../components/ui/Notice';
import { CourseDetailSkeleton } from '../../../components/ui/Skeletons';
import type { PublicCourse, PublicPlan } from '../types/models';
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
      <section className="py-7 md:py-10">
        <Container>
          <nav aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'} className="mb-4 text-sm text-muted">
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
                  <PublicCurriculumOutline key={course.slug} slug={course.slug} />
                )}
              </div>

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
              />
            </div>
          ) : null}
        </Container>
      </section>
    </main>
  );
}
