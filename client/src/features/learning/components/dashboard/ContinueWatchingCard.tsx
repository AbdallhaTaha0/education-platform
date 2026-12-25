/** Featured "continue watching" card on the student learning dashboard. */
import { Button } from '../../../../components/ui/Button';
import { IconCheck, IconLock, IconPlay } from '../../../../components/ui/Icons';
import { useTranslate } from '../../../../i18n';
import type { DashboardSubscription } from '../../types/models';
import { formatDailyPace, formatResumeClock } from '../Learning';

export function ContinueWatchingCard({
  active,
  lang,
  continueLabel,
  onContinue,
  onOpenAssessment,
}: {
  active: DashboardSubscription[];
  lang: 'ar' | 'en';
  continueLabel: string;
  onContinue: (courseSlug: string, lessonId?: string) => void;
  onOpenAssessment?: (assessmentId: string) => void;
}): JSX.Element | null {
  const t = useTranslate();
  const learnable = active.filter((c) => c.availableForLearning !== false);
  if (learnable.length === 0) return null;

  const featured =
    learnable.find(
      (c) =>
        c.nextAction !== null &&
        c.nextAction !== undefined &&
        c.nextAction.kind !== 'COMPLETED',
    ) ??
    learnable.find(
      (c) =>
        c.totalLessons > 0 &&
        c.completedLessons < c.totalLessons &&
        (c.completedLessons > 0 || c.lastLessonId !== null),
    ) ??
    learnable[0];

  const pct = featured.percentComplete;
  const next = featured.nextAction ?? null;
  const paceHint = formatDailyPace(featured.remainingDurationSeconds, featured.expiresAt, lang);
  const nextSubtitle =
    next?.kind === 'RESUME_LESSON'
      ? lang === 'ar'
        ? `الدرس التالي: ${next.lessonTitleAr} (${formatResumeClock(next.positionSeconds)})`
        : `Next up: ${next.lessonTitleEn} (${formatResumeClock(next.positionSeconds)})`
      : next?.kind === 'COMPLETE_ASSESSMENT'
        ? lang === 'ar'
          ? `مطلوب اختبار بعد «${next.lessonTitleAr}» لفتح الدرس التالي`
          : `Required assessment after "${next.lessonTitleEn}" to unlock the next lesson`
        : next?.kind === 'START_LESSON'
          ? lang === 'ar'
            ? `الدرس التالي: ${next.lessonTitleAr}`
            : `Next up: ${next.lessonTitleEn}`
          : null;

  return (
    <section
      data-testid="dashboard-continue-watching"
      aria-label={t('learningContinueWatching')}
      className="rounded-2xl border border-primary/45 bg-elevated p-5 shadow-rest sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-wide text-primary-strong">
            {t('learningContinueWatching')}
          </p>
          <h2 className="mt-1 break-words text-lg font-extrabold text-ink sm:truncate sm:text-xl">
            {lang === 'ar' ? featured.titleAr : featured.titleEn}
          </h2>
          {nextSubtitle ? (
            <p className="mt-1 text-xs font-semibold text-muted sm:text-sm">{nextSubtitle}</p>
          ) : null}
          <div className="mt-3 max-w-md">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold tabular-nums text-muted">
              <span>
                {lang === 'ar'
                  ? `أكملت ${featured.completedLessons} من ${featured.totalLessons} دروس`
                  : `${featured.completedLessons} of ${featured.totalLessons} lessons completed`}
                {(featured.requiredAssessmentsTotal ?? 0) > 0
                  ? lang === 'ar'
                    ? ` · الاختبارات ${featured.requiredAssessmentsPassed ?? 0}/${featured.requiredAssessmentsTotal}`
                    : ` · ${featured.requiredAssessmentsPassed ?? 0}/${featured.requiredAssessmentsTotal} assessments`
                  : ''}
              </span>
              <span className="shrink-0 font-extrabold text-primary-strong">{pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-field">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            {paceHint ? (
              <p className="mt-1.5 text-xs font-semibold text-primary-strong">{paceHint}</p>
            ) : null}
          </div>
        </div>
        {next?.kind === 'COMPLETE_ASSESSMENT' && onOpenAssessment ? (
          <Button
            variant="primary"
            className="w-full sm:w-auto"
            data-testid="dashboard-continue-cta"
            onClick={() => onOpenAssessment(next.assessmentId)}
          >
            <IconLock size={15} />
            <span>{t('learningCompleteRequiredAssessment')}</span>
          </Button>
        ) : (
          <Button
            variant="primary"
            className="w-full sm:w-auto"
            data-testid="dashboard-continue-cta"
            onClick={() =>
              onContinue(
                featured.slug,
                next && (next.kind === 'RESUME_LESSON' || next.kind === 'START_LESSON')
                  ? next.lessonId
                  : undefined,
              )
            }
          >
            {next?.kind === 'COMPLETED' ? <IconCheck size={16} /> : <IconPlay size={16} />}
            <span>
              {next?.kind === 'COMPLETED' ? t('learningReviewCourse') : continueLabel}
            </span>
          </Button>
        )}
      </div>
    </section>
  );
}
