import { useEffect, useState } from 'react';
import { useLang } from '../../../../i18n';
import { Card } from '../../../../components/ui/Card';
import { IconBook, IconClock, IconPlay } from '../../../../components/ui/Icons';
import { fetchPublicCourseOutline, type PublicCourseOutlineSection } from '../../api/client';
import { CoursePlan } from '../../../learning/components/CoursePlan';
import { useOutline } from '../../../learning/hooks/useLearning';
import { formatClock, isKnownDuration } from '../../../learning/materials/duration';
import { ErrorBlock } from '../../../learning/components/Learning';
import { pluralAr } from '../../../../utils/format';

/** Read-only syllabus outline shown to visitors who are not enrolled. */
export function PublicCurriculumOutline({
  slug,
  onSelectPreview,
  activePreviewLessonId,
}: {
  slug: string;
  onSelectPreview?: (lessonId: string) => void;
  activePreviewLessonId?: string | null;
}): JSX.Element | null {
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
      <Card
        className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6"
        aria-busy="true"
      >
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
            ? `${pluralAr(sections.length, 'قسم واحد', 'قسمان', 'أقسام', 'قسمًا')} · ${pluralAr(totalLessons, 'درس واحد', 'درسان', 'دروس', 'درسًا')}`
            : `${sections.length} section${sections.length === 1 ? '' : 's'} · ${totalLessons} lesson${totalLessons === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="space-y-4">
        {sections.map((section, sIdx) => (
          <div
            key={section.id}
            className="overflow-hidden rounded-xl border border-border bg-field/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-elevated/70 px-4 py-3">
              <h3 className="flex min-w-0 items-center gap-2.5 text-sm font-extrabold text-ink sm:text-base">
                <span
                  dir="ltr"
                  className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border border-primary-strong/30 bg-selected px-1.5 text-xs font-extrabold tabular-nums text-primary-strong"
                >
                  {sIdx + 1}
                </span>
                <span className="min-w-0">{ar ? section.titleAr : section.titleEn}</span>
              </h3>
              <span className="text-xs font-semibold tabular-nums text-muted">
                {ar
                  ? pluralAr(section.lessons.length, 'درس واحد', 'درسان', 'دروس', 'درسًا')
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
                      onSelectPreview ? (
                        <button
                          type="button"
                          onClick={() => onSelectPreview(lesson.id)}
                          aria-pressed={activePreviewLessonId === lesson.id}
                          className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                            activePreviewLessonId === lesson.id
                              ? 'border-primary bg-primary text-primary-ink'
                              : 'border-primary/40 bg-selected text-primary-strong hover:border-primary-strong'
                          }`}
                        >
                          <IconPlay size={11} />
                          <span>{ar ? 'معاينة مجانية' : 'Free preview'}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-selected px-2 py-0.5 text-[11px] font-bold text-primary-strong">
                          <IconPlay size={11} />
                          <span>{ar ? 'معاينة مجانية' : 'Free preview'}</span>
                        </span>
                      )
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
export function OwnedCurriculum({ slug }: { slug: string }): JSX.Element {
  const { t, lang } = useLang();
  const { data, loading, errorCode, reload } = useOutline(slug);
  if (loading) {
    return (
      <Card
        className="rounded-2xl border-border bg-surface !p-5 sm:!p-6"
        aria-busy="true"
        role="status"
      >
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
