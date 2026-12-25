/** Course learning header bar: back link, expiry pill, title, mobile progress, warnings. */
import { Button } from '../../../../components/ui/Button';
import { IconAlert, IconArrowStart, IconCheck, IconClock } from '../../../../components/ui/Icons';
import type { LearningCourse, OutlineLesson } from '../../types/models';
import { formatDate } from '../Learning';

export function CourseHeaderBar({
  course,
  lessons,
  expiresOnLabel,
  progressError,
  onRetryProgress,
  onRenew,
  lang,
}: {
  course: LearningCourse;
  lessons: OutlineLesson[];
  expiresOnLabel: string;
  progressError: boolean;
  onRetryProgress: () => void;
  onRenew: (courseSlug: string) => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  const daysLeft = course.expiresAt
    ? Math.ceil((new Date(course.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  const doneCount = lessons.filter((l) => l.completed).length;
  const remainingCount = Math.max(0, lessons.length - doneCount);
  const pct = lessons.length > 0 ? Math.min(100, Math.round((doneCount / lessons.length) * 100)) : 0;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <a
          href="#/dashboard"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-control px-2.5 text-sm font-bold text-primary-strong no-underline transition-colors hover:bg-interactive hover:underline underline-offset-4"
        >
          <IconArrowStart size={16} />
          <span>{lang === 'ar' ? 'العودة إلى دوراتي' : 'Back to my courses'}</span>
        </a>
        {course.expiresAt !== null ? (
          <p
            data-testid="learning-expiry"
            className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold tabular-nums text-ink/80"
          >
            <IconClock size={14} className="shrink-0 text-primary-strong" />
            <span>{expiresOnLabel}</span>
            <span className="inline-flex flex-wrap items-center gap-1">
              <bdi dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                {formatDate(course.expiresAt, lang)}
              </bdi>
              <span>{lang === 'ar' ? 'بتوقيت القاهرة' : '(Cairo)'}</span>
            </span>
          </p>
        ) : (
          <p
            data-testid="learning-expiry"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-ink/80"
          >
            <IconCheck size={14} className="shrink-0 text-success-fg" />
            <span>
              {lang === 'ar'
                ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
                : 'No expiry, until permanent course removal'}
            </span>
          </p>
        )}
      </div>

      <div className="mb-5 border-b border-border/70 pb-4">
        <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">
          {lang === 'ar' ? course.titleAr : course.titleEn}
        </h1>
        <p className="mt-1.5 line-clamp-2 max-w-[70ch] text-sm leading-relaxed text-muted">
          {lang === 'ar' ? course.descriptionAr : course.descriptionEn}
        </p>
        {lessons.length > 0 ? (
          <div
            data-testid="course-progress-summary"
            className="mt-4 max-w-xl rounded-control border border-border bg-surface px-4 py-3 lg:hidden"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
              <span className="text-ink">
                {lang === 'ar'
                  ? `أكملت ${doneCount} من ${lessons.length} دروس${remainingCount > 0 ? ` · متبقي ${remainingCount}` : ' · أكملت الدورة!'}`
                  : `${doneCount} of ${lessons.length} lessons completed${remainingCount > 0 ? ` · ${remainingCount} remaining` : ' · Course complete!'}`}
              </span>
              <span className="text-primary-strong">{pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-field">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {daysLeft !== null && daysLeft > 0 && daysLeft <= 5 ? (
        <div
          role="status"
          data-testid="course-expiry-warning"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-pending-fg/55 bg-pending-bg/65 px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <IconAlert size={18} className="mt-0.5 shrink-0 text-pending-fg" />
            <p className="font-bold text-ink">
              {lang === 'ar'
                ? `ينتهي اشتراكك في هذه الدورة خلال ${daysLeft === 1 ? 'يوم واحد' : `${daysLeft} أيام`}. جدّده مبكرًا للحفاظ على الوصول.`
                : `Your subscription expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Renew early to keep access.`}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onRenew(course.slug)}>
            {lang === 'ar' ? 'تجديد الاشتراك' : 'Renew access'}
          </Button>
        </div>
      ) : null}

      {progressError ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-pending-fg/60 bg-pending-bg/50 px-4 py-3 text-sm font-semibold text-pending-fg"
          data-testid="progress-save-error"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <IconAlert size={18} className="mt-0.5 shrink-0" />
            <p>
              {lang === 'ar'
                ? 'تعذّر حفظ آخر موضع للمشاهدة. يمكنك متابعة المشاهدة والمحاولة مرة أخرى.'
                : 'Your latest progress could not be saved. You can keep watching and retry saving.'}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onRetryProgress}>
            {lang === 'ar' ? 'إعادة حفظ التقدّم' : 'Retry saving progress'}
          </Button>
        </div>
      ) : null}
    </>
  );
}
