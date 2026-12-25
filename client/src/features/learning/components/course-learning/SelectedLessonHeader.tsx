/** Header card showing the currently selected lesson metadata and mobile plan button. */
import type { RefObject } from 'react';
import { StatusBadge } from '../../../../components/ui/Badge';
import { IconBook, IconCheck, IconClock, IconCourses } from '../../../../components/ui/Icons';
import type { OutlineLesson } from '../../types/models';

export function SelectedLessonHeader({
  lesson,
  index,
  totalLessons,
  duration,
  planJumpRef,
  planSheetOpen,
  onOpenPlanSheet,
  lang,
}: {
  lesson: OutlineLesson;
  index: number;
  totalLessons: number;
  duration: string | null;
  planJumpRef: RefObject<HTMLButtonElement>;
  planSheetOpen: boolean;
  onOpenPlanSheet: () => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-strong/30 bg-selected px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-primary-strong">
            <IconBook size={13} />
            <span>
              {lang === 'ar'
                ? `الدرس ${index + 1} من ${totalLessons}`
                : `Lesson ${index + 1} of ${totalLessons}`}
            </span>
          </span>
          {lesson.completed ? (
            <StatusBadge
              tone="success"
              testId="lesson-completed-badge"
              icon={<IconCheck size={12} />}
              className="font-extrabold"
            >
              {lang === 'ar' ? 'مكتمل' : 'Completed'}
            </StatusBadge>
          ) : null}
          {duration ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted"
            >
              <IconClock size={12} />
              <span>{duration}</span>
            </span>
          ) : null}
        </div>
        <h2 className="mt-1.5 break-words text-base font-extrabold text-ink sm:text-lg">
          {lang === 'ar' ? lesson.titleAr : lesson.titleEn}
        </h2>
      </div>
      <button
        ref={planJumpRef}
        type="button"
        data-testid="course-plan-jump"
        aria-expanded={planSheetOpen}
        onClick={onOpenPlanSheet}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border-strong bg-elevated px-3.5 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:bg-interactive lg:hidden"
      >
        <IconCourses size={16} />
        <span>{lang === 'ar' ? 'عرض دروس الدورة' : 'View course lessons'}</span>
      </button>
    </div>
  );
}
