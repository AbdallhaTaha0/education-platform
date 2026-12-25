/** Previous / next lesson navigation controls below the player. */
import { Button } from '../../../../components/ui/Button';
import { IconArrowEnd, IconArrowStart, IconLock } from '../../../../components/ui/Icons';
import type { OutlineLesson } from '../../types/models';

export function LessonNavigationBar({
  previousLesson,
  nextLesson,
  requesting,
  onSelectLesson,
  lang,
}: {
  previousLesson: OutlineLesson | undefined;
  nextLesson: OutlineLesson | undefined;
  requesting: boolean;
  onSelectLesson: (lessonId: string) => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  return (
    <div
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface p-3.5"
      aria-label={lang === 'ar' ? 'التنقل بين الدروس' : 'Lesson navigation'}
    >
      <Button
        variant="secondary"
        size="sm"
        data-testid="previous-lesson"
        disabled={!previousLesson?.playable || requesting}
        disabledReason={
          requesting
            ? undefined
            : !previousLesson
              ? {
                  ar: 'هذا هو الدرس الأول؛ لا يوجد درس سابق.',
                  en: 'You are at the first lesson; there is no previous lesson.',
                }
              : previousLesson.locked
                ? {
                    ar: 'أتمّ الاختبارات المطلوبة أولًا لفتح هذا الدرس.',
                    en: 'Pass the required assessments to unlock this lesson.',
                  }
                : {
                    ar: 'فيديو هذا الدرس غير متاح حاليًا.',
                    en: 'This lesson video is currently unavailable.',
                  }
        }
        onClick={() => previousLesson && onSelectLesson(previousLesson.lessonId)}
      >
        <IconArrowStart size={16} />
        <span>{lang === 'ar' ? 'الدرس السابق' : 'Previous lesson'}</span>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        data-testid="next-lesson"
        disabled={!nextLesson?.playable || nextLesson?.locked || requesting}
        className={nextLesson?.locked ? 'opacity-55' : undefined}
        disabledReason={
          requesting
            ? undefined
            : !nextLesson
              ? {
                  ar: 'هذا هو الدرس الأخير؛ لا يوجد درس تالٍ.',
                  en: 'You are at the last lesson; there is no next lesson.',
                }
              : nextLesson.locked
                ? {
                    ar: 'أتمّ الاختبارات المطلوبة أولًا لفتح الدرس التالي.',
                    en: 'Pass the required assessments to unlock the next lesson.',
                  }
                : {
                    ar: 'فيديو هذا الدرس غير متاح حاليًا.',
                    en: 'This lesson video is currently unavailable.',
                  }
        }
        onClick={() => nextLesson && !nextLesson.locked && onSelectLesson(nextLesson.lessonId)}
      >
        {nextLesson?.locked ? <IconLock size={14} /> : null}
        <span>{lang === 'ar' ? 'الدرس التالي' : 'Next lesson'}</span>
        <IconArrowEnd size={16} />
      </Button>
      {nextLesson?.locked ? (
        <p className="flex w-full items-center gap-2 rounded-control border border-pending-fg/40 bg-pending-bg/40 px-3 py-2 text-xs font-semibold text-pending-fg sm:text-sm">
          <IconLock size={15} className="shrink-0" />
          <span>
            {lang === 'ar'
              ? 'أتمّ الاختبارات المطلوبة أدناه أولًا لفتح الدرس التالي.'
              : 'Pass the required assessments below before moving to the next lesson.'}
          </span>
        </p>
      ) : null}
    </div>
  );
}
