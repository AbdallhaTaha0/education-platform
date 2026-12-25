/** 4-stat 7-day study summary grid for the learning dashboard. */
import { useTranslate } from '../../../../i18n';
import { formatArabicDays } from '../../../../utils/arabicPlural';
import { formatDuration } from '../../materials/duration';
import type { DashboardStudySummary } from '../../types/models';

export function StudySummaryGrid({
  summary,
  lang,
}: {
  summary: DashboardStudySummary;
  lang: 'ar' | 'en';
}): JSX.Element {
  const t = useTranslate();
  return (
    <section
      data-testid="dashboard-study-summary"
      aria-label={t('learningStudySummaryLabel')}
      className="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
        <p className="text-[11px] font-bold text-muted">{t('learningStreakLabel')}</p>
        <p className="mt-1 text-lg font-extrabold text-ink">
          {lang === 'ar'
            ? formatArabicDays(summary.streakDays)
            : `${summary.streakDays} day${summary.streakDays === 1 ? '' : 's'}`}
        </p>
      </div>
      <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
        <p className="text-[11px] font-bold text-muted">{t('learningWatchTime7d')}</p>
        <p className="mt-1 text-lg font-extrabold text-ink">
          {summary.watchSecondsLast7Days > 0
            ? (formatDuration(summary.watchSecondsLast7Days) ?? t('learningZeroMinutes'))
            : t('learningZeroMinutes')}
        </p>
      </div>
      <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
        <p className="text-[11px] font-bold text-muted">{t('learningLessonsDone7d')}</p>
        <p className="mt-1 text-lg font-extrabold text-ink">{summary.lessonsCompletedLast7Days}</p>
      </div>
      <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
        <p className="text-[11px] font-bold text-muted">{t('learningAssessmentsPassed7d')}</p>
        <p className="mt-1 text-lg font-extrabold text-ink">
          {summary.assessmentsPassedLast7Days}
        </p>
      </div>
    </section>
  );
}
