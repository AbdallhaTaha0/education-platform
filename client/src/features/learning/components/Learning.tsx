/** Small presentational pieces shared by the learning pages (M5). */
import type { ReactNode } from 'react';
import { BrandMark } from '../../../components/ui/BrandMark';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Dialog';
import {
  IconAlert,
  IconArrowEnd,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconLock,
  IconPlay,
} from '../../../components/ui/Icons';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import { LearningDashboardSkeleton } from '../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { formatDuration, formatDurationTotal, sumDurations } from '../materials/duration';
import type { DashboardSubscription, OutlineSection } from '../types/models';

export interface LearningLabels {
  active: string;
  expired: string;
  continueLearning: string;
  renew: string;
  expiresOn: string;
  progress: string;
  completed: string;
  notStarted: string;
  resume: string;
  lessonCount: string;
  emptyActive: string;
  emptyExpired: string;
  noSubscription: string;
  browseCourses: string;
}

export function formatResumeClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatDailyPace(
  remainingDurationSeconds: number | null | undefined,
  expiresAt: string | null,
  lang: 'ar' | 'en',
): string | null {
  if (!remainingDurationSeconds || remainingDurationSeconds <= 0 || !expiresAt) return null;
  const daysLeft = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (!Number.isFinite(daysLeft) || daysLeft <= 0 || daysLeft > 60) return null;
  const minsPerDay = Math.max(1, Math.ceil(remainingDurationSeconds / 60 / daysLeft));
  if (minsPerDay >= 60) {
    const hours = Math.floor(minsPerDay / 60);
    const remMins = minsPerDay % 60;
    return lang === 'ar'
      ? `~${hours} س${remMins > 0 ? ` ${remMins} د` : ''}/يوم قبل الانتهاء`
      : `~${hours}h${remMins > 0 ? ` ${remMins}m` : ''}/day to finish on time`;
  }
  return lang === 'ar'
    ? `~${minsPerDay} د/يوم قبل الانتهاء`
    : `~${minsPerDay}m/day to finish on time`;
}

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
  const paceText = isActive ? formatDailyPace(item.remainingDurationSeconds, item.expiresAt, lang) : null;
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
            {isActive ? <IconClock size={14} className="shrink-0" /> : <IconAlert size={14} className="shrink-0" />}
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
                <IconCheck size={12} className={reqPassed >= reqTotal ? 'text-success-fg' : 'text-muted'} />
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
                <span>
                  {lang === 'ar' ? `متبقي ${remainingText}` : `${remainingText} left`}
                </span>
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
                  {lang === 'ar'
                    ? `${needsRetry} يحتاج إعادة حل`
                    : `${needsRetry} needs retry`}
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
            onToggle={(e) => onToggleSection?.(section.sectionId, (e.target as HTMLDetailsElement).open)}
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
              {section.lessons.map((lesson) => {
                const selected = lesson.lessonId === selectedLessonId;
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
                    ? `${Math.floor(lesson.resumePositionSeconds / 60)}:${String(Math.floor(lesson.resumePositionSeconds % 60)).padStart(2, '0')}`
                    : null;
                const bookmarked = bookmarkedIds?.has(lesson.lessonId) === true;
                return (
                  <li key={lesson.lessonId}>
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
              })}
            </ol>
          </details>
        );
      })}
    </div>
  );
}

export function RenewalRequired({
  message,
  action,
  actionLabel,
}: {
  message: string;
  action?: () => void;
  actionLabel?: string;
}): JSX.Element {
  return (
    <div
      data-testid="renewal-required"
      className="flex flex-col gap-4 rounded-card border border-error-fg/70 bg-error-bg p-5 text-error-fg"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current/30 bg-canvas/20"
        >
          <IconAlert size={16} />
        </span>
        <p className="min-w-0 flex-1 text-base font-bold leading-relaxed">{message}</p>
      </div>
      {action && actionLabel ? (
        <div>
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-error-fg bg-surface/90 px-4 py-2 text-sm font-bold text-error-fg transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            onClick={action}
          >
            <span>{actionLabel}</span>
            <IconArrowEnd size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }): JSX.Element {
  return <LearningDashboardSkeleton label={label} />;
}

export function SignInRequired({ lang }: { lang: 'ar' | 'en' }): JSX.Element {
  const loginHref = loginHashWithReturn(
    typeof window !== 'undefined' ? window.location.hash : '#/dashboard',
    true,
  );
  return (
    <div className="space-y-4">
      <ErrorBlock
        message={
          lang === 'ar'
            ? 'انتهت جلسة الدخول لحماية حسابك. سجّل الدخول مرة أخرى للعودة إلى الدرس نفسه.'
            : 'Your sign-in session has ended for security. Sign in again to return right where you left off.'
        }
      />
      <a
        href="#/login"
        onClick={(event) => {
          event.preventDefault();
          window.location.hash = loginHref;
        }}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
      >
        <span>{lang === 'ar' ? 'تسجيل الدخول' : 'Sign in'}</span>
        <IconArrowEnd size={16} />
      </a>
    </div>
  );
}

export function ErrorBlock({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}): JSX.Element {
  return (
    <div
      data-testid="learning-error"
      className="flex flex-col gap-3 rounded-card border border-error-fg/70 bg-error-bg p-5 text-error-fg"
      role="alert"
    >
      <div className="flex items-center gap-3">
        <BrandMark size="sm" withSlogan={false} />
      </div>
      <div className="flex items-start gap-2.5">
        <IconAlert size={18} className="mt-0.5 shrink-0" />
        <p className="font-bold leading-relaxed text-error-fg">{message}</p>
      </div>
      {onRetry && retryLabel ? (
        <div>
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center rounded-control border border-error-fg bg-surface/90 px-4 py-2 text-sm font-bold text-error-fg transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            onClick={onRetry}
          >
            {retryLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function formatDate(value: string, lang: 'ar' | 'en'): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Cairo',
  }).format(date);
}

export function SectionHeading({
  children,
  count,
}: {
  children: ReactNode;
  count?: number;
}): JSX.Element {
  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <h2 className="section-title text-ink">{children}</h2>
      {count !== undefined ? (
        <span className="inline-flex min-w-[28px] items-center justify-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-muted">
          {count}
        </span>
      ) : null}
    </div>
  );
}
