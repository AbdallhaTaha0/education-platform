/** Course outline accordion listing sections and lesson rows. */
import { IconChevronDown, IconClock } from '../../../../components/ui/Icons';
import { formatDurationTotal, sumDurations } from '../../materials/duration';
import type { OutlineSection } from '../../types/models';
import { CourseOutlineLessonRow } from './CourseOutlineLessonRow';
import type { LearningLabels } from './helpers';

export function CourseOutline({
  sections,
  selectedLessonId,
  onSelect,
  labels,
  lang,
  disabled,
  expanded,
  onToggleSection,
  bookmarkedIds,
  onToggleBookmark,
}: {
  sections: OutlineSection[];
  selectedLessonId: string | null;
  onSelect: (lessonId: string) => void;
  labels: LearningLabels;
  lang: 'ar' | 'en';
  disabled?: boolean;
  expanded?: Record<string, boolean>;
  onToggleSection?: (sectionId: string, open: boolean) => void;
  bookmarkedIds?: Set<string>;
  onToggleBookmark?: (lessonId: string) => void;
}): JSX.Element {
  return (
    <div className="space-y-3.5" data-testid="course-outline">
      {sections.length === 0 ? (
        <p className="text-sm text-muted">
          {lang === 'ar' ? 'لم تُنشر دروس في هذه الدورة بعد.' : 'No lessons published yet.'}
        </p>
      ) : null}
      {sections.map((section) => {
        const controlled = expanded?.[section.sectionId];
        const open = controlled ?? true;
        const sectionTotal = sumDurations(section.lessons.map((l) => l.durationSeconds));
        const completedCount = section.lessons.filter((l) => l.completed).length;
        return (
          <details
            key={section.sectionId}
            open={open}
            onToggle={(e) =>
              onToggleSection?.(section.sectionId, (e.target as HTMLDetailsElement).open)
            }
            className="group rounded-card border border-border bg-surface p-3.5 sm:p-4"
          >
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 rounded-control px-1 py-1.5 font-bold text-ink transition-colors hover:text-primary-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-extrabold sm:text-base">
                  {lang === 'ar' ? section.titleAr : section.titleEn}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium text-ink/75">
                  <span className="tabular-nums">
                    {completedCount}/{section.lessons.length} {labels.completed}
                  </span>
                  <span
                    data-testid="section-duration"
                    dir="ltr"
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-field px-2 py-0.5 text-xs font-semibold tabular-nums text-ink/80"
                  >
                    <IconClock size={12} />
                    <span>{formatDurationTotal(sectionTotal, lang)}</span>
                  </span>
                </span>
              </span>
              <IconChevronDown
                size={18}
                className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
              />
            </summary>
            <ol className="mt-3 space-y-2.5 border-t border-border/70 pt-3">
              {section.lessons.map((lesson) => (
                <CourseOutlineLessonRow
                  key={lesson.lessonId}
                  lesson={lesson}
                  selected={lesson.lessonId === selectedLessonId}
                  onSelect={onSelect}
                  labels={labels}
                  lang={lang}
                  disabled={disabled}
                  bookmarked={bookmarkedIds?.has(lesson.lessonId) === true}
                  onToggleBookmark={onToggleBookmark}
                />
              ))}
            </ol>
          </details>
        );
      })}
    </div>
  );
}
