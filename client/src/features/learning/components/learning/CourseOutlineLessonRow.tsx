/** Single lesson row within a CourseOutline section. */
import {
  IconArrowEnd,
  IconCheck,
  IconClock,
  IconLock,
  IconPlay,
} from '../../../../components/ui/Icons';
import { formatDuration } from '../../materials/duration';
import type { OutlineLesson } from '../../types/models';
import { formatResumeClock, type LearningLabels } from './helpers';

export function CourseOutlineLessonRow({
  lesson,
  selected,
  onSelect,
  labels,
  lang,
  disabled,
  bookmarked,
  onToggleBookmark,
}: {
  lesson: OutlineLesson;
  selected: boolean;
  onSelect: (lessonId: string) => void;
  labels: LearningLabels;
  lang: 'ar' | 'en';
  disabled?: boolean;
  bookmarked: boolean;
  onToggleBookmark?: (lessonId: string) => void;
}): JSX.Element {
  const state = lesson.completed
    ? 'completed'
    : lesson.resumePositionSeconds > 0
      ? 'current'
      : 'not-started';
  const durationLabel = formatDuration(lesson.durationSeconds ?? null);
  const statusText = disabled
    ? lang === 'ar'
      ? 'انتظر حتى يجهز الفيديو…'
      : 'Wait for the playback request to finish.'
    : lesson.locked
      ? lang === 'ar'
        ? 'مغلق — أتمّ الاختبار المطلوب أولًا'
        : 'Pass required assessments'
      : !lesson.playable
        ? lang === 'ar'
          ? 'الفيديو غير متاح حاليًا'
          : 'Video currently unavailable'
        : state === 'completed'
          ? labels.completed
          : lang === 'ar'
            ? selected
              ? 'قيد المشاهدة'
              : state === 'current'
                ? 'استئناف من حيث توقفت'
                : labels.notStarted
            : state === 'current'
              ? labels.resume
              : labels.notStarted;
  const resumeClock =
    !lesson.completed && lesson.resumePositionSeconds > 0
      ? formatResumeClock(lesson.resumePositionSeconds)
      : null;

  return (
    <li>
      <div className="flex items-stretch gap-1.5">
        <button
          type="button"
          data-testid="lesson-row"
          data-lesson-state={state}
          data-playable={lesson.playable ? 'true' : 'false'}
          aria-current={selected ? 'true' : undefined}
          disabled={disabled === true || !lesson.playable}
          aria-describedby={`lesson-status-${lesson.lessonId}`}
          onClick={() => onSelect(lesson.lessonId)}
          className={`group/row flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-control border px-3 py-2.5 text-start text-sm transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
            selected
              ? 'border-primary-strong/40 bg-selected font-bold text-primary-strong'
              : 'border-border bg-field/60 font-medium text-ink enabled:hover:border-border-strong enabled:hover:bg-elevated/80'
          } ${lesson.playable ? 'enabled:cursor-pointer' : 'cursor-not-allowed opacity-65'}`}
        >
          <span
            aria-hidden="true"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors ${
              selected
                ? 'border-primary-strong/40 bg-primary text-primary-ink'
                : lesson.locked
                  ? 'border-pending-fg/40 bg-pending-bg/70 text-pending-fg'
                  : lesson.completed
                    ? 'border-success-fg/50 bg-success-bg text-success-fg'
                    : 'border-border-strong bg-surface text-muted group-hover/row:border-primary-strong/50 group-hover/row:text-ink'
            }`}
          >
            {lesson.locked ? (
              <IconLock size={14} />
            ) : lesson.completed ? (
              <IconCheck size={15} />
            ) : selected ? (
              <IconPlay size={14} />
            ) : (
              lesson.position
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={`block break-words text-sm leading-snug ${
                selected ? 'font-extrabold text-primary-strong' : 'font-semibold text-ink'
              }`}
            >
              {lang === 'ar' ? lesson.titleAr : lesson.titleEn}
            </span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span
                id={`lesson-status-${lesson.lessonId}`}
                className={`text-xs ${
                  selected
                    ? 'font-semibold text-primary-strong/90'
                    : lesson.locked
                      ? 'font-semibold text-pending-fg'
                      : lesson.completed
                        ? 'font-semibold text-success-fg'
                        : 'text-muted'
                }`}
              >
                {statusText}
              </span>
              {resumeClock ? (
                <span
                  data-testid={`lesson-resume-badge-${lesson.lessonId}`}
                  dir="ltr"
                  className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-primary-strong"
                >
                  {resumeClock}
                </span>
              ) : null}
              <span
                data-testid="lesson-duration"
                dir="ltr"
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                  selected
                    ? 'border-primary-strong/30 bg-surface/80 text-primary-strong'
                    : 'border-border bg-surface text-ink/80'
                }`}
              >
                <IconClock size={11} />
                <span>
                  {durationLabel ?? (lang === 'ar' ? 'المدة غير معروفة' : 'Duration unknown')}
                </span>
              </span>
            </span>
          </span>
        </button>
        {onToggleBookmark ? (
          <button
            type="button"
            data-testid={`lesson-bookmark-${lesson.lessonId}`}
            aria-pressed={bookmarked}
            aria-label={
              bookmarked
                ? lang === 'ar'
                  ? 'إزالة من المحفوظات'
                  : 'Remove bookmark'
                : lang === 'ar'
                  ? 'حفظ الدرس للمراجعة'
                  : 'Bookmark lesson for review'
            }
            title={
              bookmarked
                ? lang === 'ar'
                  ? 'محفوظ للمراجعة'
                  : 'Bookmarked'
                : lang === 'ar'
                  ? 'حفظ للمراجعة'
                  : 'Bookmark'
            }
            onClick={() => onToggleBookmark(lesson.lessonId)}
            className={`inline-flex min-h-[44px] w-11 shrink-0 cursor-pointer items-center justify-center rounded-control border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
              bookmarked
                ? 'border-primary-strong/50 bg-primary/15 text-primary-strong'
                : 'border-border bg-field/60 text-muted hover:border-border-strong hover:text-ink'
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill={bookmarked ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        ) : null}
      </div>
      {lesson.locked && !disabled ? (
        <ul className="mt-2 space-y-1.5">
          {lesson.blockingAssessmentIds?.map((id, i) => (
            <li key={id}>
              <a
                href={`#/assessment/${id}`}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-control border border-pending-fg/40 bg-pending-bg/40 px-3 py-2 text-xs font-bold leading-snug text-pending-fg no-underline transition-colors hover:bg-pending-bg/70"
              >
                <span className="flex min-w-0 flex-1 items-start gap-2">
                  <IconLock size={13} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 break-words">
                    {lang === 'ar'
                      ? 'أتمّ الاختبار المطلوب لفتح الدرس · رقم'
                      : 'Solve the required assessment to unlock this lesson'}{' '}
                    <span className="tabular-nums">{i + 1}</span>
                  </span>
                </span>
                <IconArrowEnd size={13} className="shrink-0" />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
