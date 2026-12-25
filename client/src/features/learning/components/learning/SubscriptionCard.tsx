/** Student course subscription card for the learning dashboard. */
import { StatusBadge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import {
  IconAlert,
  IconArrowEnd,
  IconCheck,
  IconClock,
  IconLock,
  IconPlay,
} from '../../../../components/ui/Icons';
import { ProgressBar } from '../../../../components/ui/ProgressBar';
import { formatDuration } from '../../materials/duration';
import type { DashboardSubscription } from '../../types/models';
import {
  formatDailyPace,
  formatDate,
  formatResumeClock,
  type LearningLabels,
} from './helpers';

export function SubscriptionCard({
  item,
  labels,
  onContinue,
  onOpenAssessment,
  onRenew,
  lang,
}: {
  item: DashboardSubscription;
  labels: LearningLabels;
  onContinue?: (courseRef: string, lessonId?: string) => void;
  onOpenAssessment?: (assessmentId: string) => void;
  onRenew?: (courseRef: string) => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  const title = lang === 'ar' ? item.titleAr : item.titleEn;
  const isActive = item.state === 'ACTIVE';
  const expiryDateText = item.expiresAt ? formatDate(item.expiresAt, lang) : null;
  const reqTotal = item.requiredAssessmentsTotal ?? 0;
  const reqPassed = item.requiredAssessmentsPassed ?? 0;
  const pendingReview = item.pendingReviewAssessments ?? 0;
  const needsRetry = item.needsRetryAssessments ?? 0;
  const remainingText =
    item.remainingDurationSeconds != null && item.remainingDurationSeconds > 0
      ? formatDuration(item.remainingDurationSeconds)
      : null;
  const paceText = isActive
    ? formatDailyPace(item.remainingDurationSeconds, item.expiresAt, lang)
    : null;
  const next = item.nextAction ?? null;

  return (
    <li
      data-testid={`subscription-${item.state.toLowerCase()}`}
      className={`group flex min-w-0 flex-col rounded-2xl border p-5 text-start transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift ${
        isActive
          ? 'border-border bg-surface hover:border-primary/70'
          : 'border-border bg-surface/85 hover:border-border-strong'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-lg font-extrabold leading-snug text-ink">{title}</h3>
          <p
            className={`mt-2 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums ${
              isActive
                ? 'border-border bg-field text-ink/80'
                : 'border-error-fg/40 bg-error-bg/40 text-error-fg'
            }`}
          >
            {isActive ? (
              <IconClock size={14} className="shrink-0" />
            ) : (
              <IconAlert size={14} className="shrink-0" />
            )}
            {expiryDateText ? (
              <span>
                {labels.expiresOn}{' '}
                <span dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                  {expiryDateText} ({lang === 'ar' ? 'القاهرة' : 'Cairo'})
                </span>
              </span>
            ) : (
              <span>
                {lang === 'ar'
                  ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
                  : 'No expiry, until permanent removal'}
              </span>
            )}
          </p>
        </div>
        <StatusBadge
          text={isActive ? labels.active : labels.expired}
          tone={isActive ? 'success' : 'error'}
        />
      </div>

      <div className="mt-4 rounded-xl border border-border/80 bg-field/70 p-3.5 tabular-nums">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-muted">
            {labels.lessonCount}:{' '}
            <strong className="font-bold text-ink">
              {item.completedLessons}/{item.totalLessons}
            </strong>
          </span>
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-extrabold text-primary-strong">
            {item.percentComplete}%
          </span>
        </div>
        <ProgressBar
          value={item.percentComplete}
          label={`${title} — ${labels.progress}`}
          className="mt-2.5"
        />
        {reqTotal > 0 || remainingText || paceText || pendingReview > 0 || needsRetry > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            {reqTotal > 0 ? (
              <span
                data-testid="course-assessments-progress"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink/85"
              >
                <IconCheck
                  size={12}
                  className={reqPassed >= reqTotal ? 'text-success-fg' : 'text-muted'}
                />
                <span>
                  {lang === 'ar'
                    ? `الاختبارات: ${reqPassed}/${reqTotal}`
                    : `Assessments: ${reqPassed}/${reqTotal}`}
                </span>
              </span>
            ) : null}
            {remainingText ? (
              <span
                data-testid="course-remaining-time"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink/85"
              >
                <IconClock size={12} />
                <span>{lang === 'ar' ? `متبقي ${remainingText}` : `${remainingText} left`}</span>
              </span>
            ) : null}
            {paceText ? (
              <span
                data-testid="course-pace-hint"
                className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-0.5 text-primary-strong"
              >
                <span>{paceText}</span>
              </span>
            ) : null}
            {pendingReview > 0 ? (
              <span
                data-testid="course-pending-review"
                className="inline-flex items-center gap-1 rounded-full border border-pending-fg/40 bg-pending-bg/60 px-2 py-0.5 text-pending-fg"
              >
                <span>
                  {lang === 'ar'
                    ? `${pendingReview} بانتظار المراجعة`
                    : `${pendingReview} pending review`}
                </span>
              </span>
            ) : null}
            {needsRetry > 0 ? (
              <span
                data-testid="course-needs-retry"
                className="inline-flex items-center gap-1 rounded-full border border-error-fg/40 bg-error-bg/50 px-2 py-0.5 text-error-fg"
              >
                <span>
                  {lang === 'ar' ? `${needsRetry} يحتاج إعادة حل` : `${needsRetry} needs retry`}
                </span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-auto flex flex-col gap-2 pt-4">
        {isActive && item.availableForLearning === false ? (
          <p className="flex items-start gap-2 rounded-control border border-pending-fg/40 bg-pending-bg/50 px-3 py-2.5 text-sm font-medium text-pending-fg">
            <IconClock size={16} className="mt-0.5 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'المشاهدة غير متاحة حاليًا؛ ستُفتح الدورة فور نشرها.'
                : 'Viewing is currently unavailable; it opens when the course is published.'}
            </span>
          </p>
        ) : null}
        {isActive && item.availableForLearning !== false && onContinue ? (
          next?.kind === 'COMPLETE_ASSESSMENT' && onOpenAssessment ? (
            <Button
              variant="primary"
              className="w-full font-extrabold"
              data-testid="course-action-assessment"
              onClick={() => onOpenAssessment(next.assessmentId)}
            >
              <IconLock size={15} />
              <span>
                {lang === 'ar' ? 'حل الاختبار المطلوب للمتابعة' : 'Complete required assessment'}
              </span>
            </Button>
          ) : (
            <Button
              variant="primary"
              className="w-full font-extrabold"
              onClick={() =>
                onContinue(
                  item.slug,
                  next && (next.kind === 'RESUME_LESSON' || next.kind === 'START_LESSON')
                    ? next.lessonId
                    : undefined,
                )
              }
            >
              <IconPlay size={16} />
              <span>
                {next?.kind === 'RESUME_LESSON'
                  ? lang === 'ar'
                    ? `استئناف من ${formatResumeClock(next.positionSeconds)}`
                    : `Resume at ${formatResumeClock(next.positionSeconds)}`
                  : next?.kind === 'COMPLETED'
                    ? lang === 'ar'
                      ? 'مراجعة الدورة'
                      : 'Review course'
                    : item.lastLessonId
                      ? labels.resume
                      : labels.continueLearning}
              </span>
            </Button>
          )
        ) : null}
        {!isActive && onRenew ? (
          <Button
            variant="secondary"
            className="w-full border-primary-strong/50 text-primary-strong hover:border-primary-strong"
            onClick={() => onRenew(item.slug)}
          >
            <span>{labels.renew}</span>
            <IconArrowEnd size={16} />
          </Button>
        ) : null}
      </div>
    </li>
  );
}
