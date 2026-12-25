/** Placeholder shown before a playback grant is active or when a course has no lessons. */
import { Button } from '../../../../components/ui/Button';
import { IconArrowStart, IconBook, IconPlay } from '../../../../components/ui/Icons';
import { useTranslate } from '../../../../i18n';
import { formatClock } from '../../materials/duration';
import type { OutlineLesson } from '../../types/models';

export function PlayerPlaceholder({
  lessonCount,
  selectedLesson,
  selectedDuration,
  requesting,
  resumeLabel,
  onStart,
  lang,
}: {
  lessonCount: number;
  selectedLesson: OutlineLesson | null;
  selectedDuration: string | null;
  requesting: boolean;
  resumeLabel: string;
  onStart: (lessonId: string) => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  const t = useTranslate();

  if (lessonCount === 0) {
    return (
      <div
        data-testid="player-placeholder"
        className="flex flex-col items-center justify-center gap-3 rounded-card border border-border bg-surface px-6 py-10 text-center"
      >
        <span
          aria-hidden="true"
          className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-elevated text-primary-strong"
        >
          <IconBook size={22} />
        </span>
        <h2 className="text-lg font-extrabold text-ink">
          {lang === 'ar'
            ? 'لم تُنشر دروس في هذه الدورة بعد'
            : 'No lessons have been published yet'}
        </h2>
        <p className="max-w-md text-sm leading-relaxed text-ink/75">
          {lang === 'ar'
            ? 'ستظهر الدروس هنا فور نشرها. يمكنك العودة إلى دوراتك ومتابعة الدورات الأخرى في هذه الأثناء.'
            : 'Lessons will appear here as soon as they are published. You can return to your courses in the meantime.'}
        </p>
        <a
          href="#/dashboard"
          className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
        >
          <IconArrowStart size={16} />
          <span>{lang === 'ar' ? 'العودة إلى دوراتي' : 'Return to my courses'}</span>
        </a>
      </div>
    );
  }

  return (
    <div
      data-testid="player-placeholder"
      className="relative flex aspect-video w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-card border border-player-border/70 learning-video-surface p-6 text-center text-player-text shadow-lift"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgb(0_229_245_/_0.10),transparent_60%)]"
      />
      {selectedLesson?.playable ? (
        <div className="relative flex max-w-md flex-col items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-full border border-primary/45 bg-primary/15 text-primary-strong shadow-lift"
          >
            <IconPlay size={24} />
          </span>
          <div className="space-y-1">
            <p className="text-base font-extrabold text-player-text sm:text-lg">
              {lang === 'ar' ? selectedLesson.titleAr : selectedLesson.titleEn}
            </p>
            <p className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold tabular-nums text-player-muted sm:text-sm">
              {selectedLesson.resumePositionSeconds > 0 ? (
                lang === 'ar' ? (
                  <>
                    <span>متابعة من</span>
                    <bdi dir="ltr" className="inline-block">
                      {formatClock(selectedLesson.resumePositionSeconds)}
                    </bdi>
                    {selectedDuration ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>المدة</span>
                        <bdi dir="ltr" className="inline-block">
                          {selectedDuration}
                        </bdi>
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span>{`Resume at ${formatClock(selectedLesson.resumePositionSeconds)}`}</span>
                    {selectedDuration ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectedDuration}</span>
                      </>
                    ) : null}
                  </>
                )
              ) : selectedDuration ? (
                <bdi dir="ltr" className="inline-block">
                  {selectedDuration}
                </bdi>
              ) : null}
            </p>
          </div>
          <Button
            data-testid="learning-start-playback"
            disabled={requesting}
            className="mt-1 px-6 py-3 text-base"
            onClick={() => onStart(selectedLesson.lessonId)}
          >
            <IconPlay size={18} />
            <span>
              {requesting
                ? t('learningRequesting')
                : selectedLesson.resumePositionSeconds > 0
                  ? lang === 'ar'
                    ? 'استئناف الدرس'
                    : resumeLabel
                  : t('learningStartLesson')}
            </span>
          </Button>
        </div>
      ) : (
        <p className="relative max-w-md text-sm font-semibold text-player-muted sm:text-base">
          {t('learningSelectLesson')}
        </p>
      )}
    </div>
  );
}
