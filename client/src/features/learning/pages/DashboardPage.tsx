/** Student learning dashboard (M5). Active and expired subscriptions. */
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconAlert, IconBook, IconCheck, IconClock, IconCourses, IconLock, IconPackage, IconPlay } from '../../../components/ui/Icons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { displayDeadline, localizeTeachingMonth } from '../../academic/model';
import { formatDuration } from '../materials/duration';
import { useDashboard } from '../hooks/useLearning';
import { GradebookCard } from '../components/GradebookCard';
import {
  ErrorBlock,
  formatDailyPace,
  formatResumeClock,
  LoadingBlock,
  SectionHeading,
  SignInRequired,
  SubscriptionCard,
} from '../components/Learning';
import { useLang, useTranslate } from '../../../i18n';
import { formatArabicDays } from '../../../utils/arabicPlural';
import type { LearningLabels } from '../components/Learning';

export interface DashboardPageProps {
  onContinue: (courseSlug: string, lessonId?: string) => void;
  onOpenAssessment?: (assessmentId: string) => void;
  onRenew: (courseSlug: string) => void;
  onBrowse: () => void;
}

export function DashboardPage({
  onContinue,
  onOpenAssessment,
  onRenew,
  onBrowse,
}: DashboardPageProps): JSX.Element {
  const { data, loading, errorCode, reload } = useDashboard();
  const t = useTranslate();
  const { lang } = useLang();
  const [dashTab, setDashTab] = useState<'active' | 'expired'>('active');
  const dashTabRefs = useRef<Record<'active' | 'expired', HTMLButtonElement | null>>({
    active: null,
    expired: null,
  });

  const labels = useMemo<LearningLabels>(
    () => ({
      active: t('learningActive'),
      expired: t('learningExpired'),
      continueLearning: t('learningContinue'),
      renew: t('learningRenew'),
      expiresOn: t('learningExpiresOn'),
      progress: t('learningProgress'),
      completed: t('learningCompleted'),
      notStarted: t('learningNotStarted'),
      resume: t('learningResume'),
      lessonCount: t('learningLessonCount'),
      emptyActive: t('learningEmptyActive'),
      emptyExpired: t('learningEmptyExpired'),
      noSubscription: t('learningNoSubscription'),
      browseCourses: t('learningBrowse'),
    }),
    [t],
  );

  const errorMessage = errorCode === null ? '' : t('learningLoadDashboardError');
  const signInLost = [
    'TOKEN_MISSING',
    'TOKEN_INVALID',
    'SESSION_EXPIRED',
    'SESSION_REVOKED',
  ].includes(errorCode ?? '');

  return (
    <Container id="main">
      <main className="py-6 text-start md:py-10">
        <header className="mb-7 flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-6">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card border border-border bg-interactive text-primary-strong"
            >
              <IconBook size={22} />
            </span>
            <div>
              <p className="text-xs font-extrabold text-primary-strong">
                {t('learningWorkspaceLabel')}
              </p>
              <h1 className="page-title mt-1 text-ink">{t('learningDashboardTitle')}</h1>
              <p className="mt-1.5 text-sm text-muted sm:text-base">
                {t('learningDashboardSubtitle')}
              </p>
            </div>
          </div>
        </header>

        {loading ? <LoadingBlock label={t('learningLoading')} /> : null}
        {!loading && errorCode !== null ? (
          signInLost ? (
            <SignInRequired lang={lang} />
          ) : (
            <ErrorBlock
              message={errorMessage}
              retryLabel={t('learningRetry')}
              onRetry={reload}
            />
          )
        ) : null}

        {!loading && errorCode === null && data !== null ? (
          <div className="fayq-fade-in space-y-8">
            <GradebookCard onContinue={onContinue} onOpenAssessment={onOpenAssessment} />
            {(() => {
              const expiringSoon = data.active
                .map((item) => {
                  if (!item.expiresAt) return null;
                  const diffMs = new Date(item.expiresAt).getTime() - Date.now();
                  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
                  return daysLeft > 0 && daysLeft <= 5 ? { item, daysLeft } : null;
                })
                .filter((x): x is { item: (typeof data.active)[number]; daysLeft: number } => x !== null)
                .sort((a, b) => a.daysLeft - b.daysLeft);
              if (expiringSoon.length === 0) return null;
              return (
                <div
                  role="status"
                  data-testid="dashboard-expiry-warning"
                  className="space-y-3 rounded-2xl border border-pending-fg/55 bg-pending-bg/70 px-4 py-3.5 text-start"
                >
                  <div className="flex items-start gap-3">
                    <IconAlert size={20} className="mt-0.5 shrink-0 text-pending-fg" />
                    <p className="text-xs text-muted sm:text-sm">
                      {t('learningExpiryWarningHint')}
                    </p>
                  </div>
                  <ul className="space-y-2.5">
                    {expiringSoon.map(({ item, daysLeft }) => (
                      <li
                        key={item.courseId}
                        className="flex flex-wrap items-center justify-between gap-3 border-t border-pending-fg/20 pt-2.5 first:border-t-0 first:pt-0"
                      >
                        <p className="min-w-0 flex-1 text-sm font-extrabold text-ink sm:text-base">
                          {t('learningExpiryWarningCourse').replace(
                            /\{(course|days)\}/g,
                            (_match, token: string) =>
                              token === 'course'
                                ? lang === 'ar'
                                  ? item.titleAr
                                  : item.titleEn
                                : lang === 'ar'
                                  ? formatArabicDays(daysLeft, 'genitive')
                                  : `${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
                          )}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onRenew(item.slug)}
                          >
                            <IconClock size={15} />
                            <span>{labels.renew}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={onBrowse}
                          >
                            <IconPackage size={15} />
                            <span>{lang === 'ar' ? 'الباقات' : 'Packages'}</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}

            {(() => {
              const learnable = data.active.filter((c) => c.availableForLearning !== false);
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
                        <p className="mt-1 text-xs font-semibold text-muted sm:text-sm">
                          {nextSubtitle}
                        </p>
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
                          <p className="mt-1.5 text-xs font-semibold text-primary-strong">
                            {paceHint}
                          </p>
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
                        <span>
                          {t('learningCompleteRequiredAssessment')}
                        </span>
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
                          {next?.kind === 'COMPLETED'
                            ? t('learningReviewCourse')
                            : labels.continueLearning}
                        </span>
                      </Button>
                    )}
                  </div>
                </section>
              );
            })()}

            {data.studySummary && (data.active.length > 0 || data.expired.length > 0) ? (
              <section
                data-testid="dashboard-study-summary"
                aria-label={t('learningStudySummaryLabel')}
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {t('learningStreakLabel')}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {lang === 'ar'
                      ? formatArabicDays(data.studySummary.streakDays)
                      : `${data.studySummary.streakDays} day${data.studySummary.streakDays === 1 ? '' : 's'}`}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {t('learningWatchTime7d')}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.watchSecondsLast7Days > 0
                      ? (formatDuration(data.studySummary.watchSecondsLast7Days) ?? t('learningZeroMinutes'))
                      : t('learningZeroMinutes')}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {t('learningLessonsDone7d')}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.lessonsCompletedLast7Days}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {t('learningAssessmentsPassed7d')}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.assessmentsPassedLast7Days}
                  </p>
                </div>
              </section>
            ) : null}

            {data.expired.length > 0 ? (
              <div
                role="tablist"
                aria-label={t('learningCourseSectionsLabel')}
                className="flex gap-1 rounded-xl border border-border bg-field p-1 md:hidden"
              >
                {(
                  [
                    ['active', t('learningTabCurrent'), data.active.length],
                    ['expired', t('learningTabExpired'), data.expired.length],
                  ] as const
                ).map(([id, label, tabCount], idx, list) => (
                  <button
                    key={id}
                    ref={(el) => {
                      dashTabRefs.current[id] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`dashboard-tab-${id}`}
                    aria-selected={dashTab === id}
                    aria-controls={id === 'active' ? 'dashboard-panel-active' : 'dashboard-panel-expired'}
                    tabIndex={dashTab === id ? 0 : -1}
                    onClick={() => setDashTab(id)}
                    onKeyDown={(e) => {
                      const rtl = lang === 'ar';
                      let nextIdx: number | null = null;
                      if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + list.length) % list.length;
                      else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + list.length) % list.length;
                      else if (e.key === 'Home') nextIdx = 0;
                      else if (e.key === 'End') nextIdx = list.length - 1;
                      if (nextIdx === null) return;
                      e.preventDefault();
                      const nextId = list[nextIdx][0];
                      setDashTab(nextId);
                      dashTabRefs.current[nextId]?.focus();
                    }}
                    className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 text-sm font-bold tabular-nums transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                      dashTab === id ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label} ({tabCount})
                  </button>
                ))}
              </div>
            ) : null}

            {data.active.length > 0 || data.expired.length > 0 ? (
            <section
              aria-labelledby="active-heading"
              id="dashboard-panel-active"
              role="tabpanel"
              className={data.expired.length > 0 && dashTab !== 'active' ? 'max-md:hidden' : undefined}
            >
              <SectionHeading count={data.active.length}>
                <span id="active-heading">{t('learningActiveHeading')}</span>
              </SectionHeading>
              {data.active.length === 0 ? (
                <div className="rounded-card border border-dashed border-border-strong bg-surface/60 px-5 py-6 text-start">
                  <p data-testid="learning-empty-active" className="text-sm font-medium text-muted">
                    {labels.emptyActive}
                  </p>
                </div>
              ) : (
                <PaginatedCollection
                  as="ul"
                  id="active-courses"
                  className="grid grid-cols-1 gap-4 md:grid-cols-2"
                >
                  {data.active.map((item) => (
                    <SubscriptionCard
                      key={item.courseId}
                      item={item}
                      labels={labels}
                      lang={lang}
                      onContinue={onContinue}
                      onOpenAssessment={onOpenAssessment}
                    />
                  ))}
                </PaginatedCollection>
              )}
            </section>
            ) : null}

            {data.expired.length > 0 ? (
              <section
                aria-labelledby="expired-heading"
                id="dashboard-panel-expired"
                role="tabpanel"
                className={dashTab !== 'expired' ? 'max-md:hidden' : undefined}
              >
                <SectionHeading count={data.expired.length}>
                  <span id="expired-heading">{t('learningExpiredHeading')}</span>
                </SectionHeading>
                <PaginatedCollection
                  as="ul"
                  id="expired-courses"
                  className="grid grid-cols-1 gap-4 md:grid-cols-2"
                >
                  {data.expired.map((item) => (
                    <SubscriptionCard
                      key={item.courseId}
                      item={item}
                      labels={labels}
                      lang={lang}
                      onRenew={onRenew}
                    />
                  ))}
                </PaginatedCollection>
              </section>
            ) : null}

            {(() => {
              const upcomingSlots = data.upcomingPackageSlots ?? [];
              if (upcomingSlots.length === 0) return null;
              return (
                <section
                  aria-labelledby="upcoming-package-slots-heading"
                  data-testid="dashboard-upcoming-package-slots"
                >
                  <SectionHeading count={upcomingSlots.length}>
                    <span id="upcoming-package-slots-heading">
                      {t('upcomingPackageSlotsHeading')}
                    </span>
                  </SectionHeading>
                  <p className="mb-3 text-xs text-muted sm:text-sm">
                    {t('upcomingPackageSlotsHint')}
                  </p>
                  <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {upcomingSlots.map((slot) => {
                      const monthLabel =
                        localizeTeachingMonth(slot.teachingMonth, lang) ??
                        slot.teachingMonth ??
                        (lang === 'ar' ? `الشهر ${slot.position}` : `Month ${slot.position}`);
                      const metaParts = [
                        slot.subject ? (lang === 'ar' ? slot.subject.nameAr : slot.subject.nameEn) : null,
                        slot.teacher ? (lang === 'ar' ? slot.teacher.nameAr : slot.teacher.nameEn) : null,
                      ].filter(Boolean);
                      return (
                        <li
                          key={`${slot.purchaseId}:${slot.position}`}
                          className="flex flex-col gap-2.5 rounded-2xl border border-dashed border-pending-fg/45 bg-surface p-4 text-start"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-bold text-ink">
                              <IconPackage size={13} className="text-primary-strong" />
                              <span>{monthLabel}</span>
                            </span>
                            <span className="inline-flex items-center rounded-full border border-pending-fg/40 bg-pending-bg px-2.5 py-0.5 text-xs font-bold text-pending-fg">
                              {t('packageSlotComingSoon')}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-base font-extrabold text-ink">
                              <a
                                href={`#/package/${encodeURIComponent(slot.packageId)}`}
                                className="text-ink no-underline transition-colors hover:text-primary-strong hover:underline underline-offset-4"
                              >
                                {lang === 'ar' ? slot.packageTitleAr : slot.packageTitleEn}
                              </a>
                            </h3>
                            {metaParts.length > 0 ? (
                              <p className="mt-0.5 text-xs font-semibold text-muted">
                                {metaParts.join(' · ')}
                              </p>
                            ) : null}
                          </div>
                          <p className="mt-auto inline-flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-xs font-semibold tabular-nums text-muted">
                            <IconClock size={13} className="shrink-0" />
                            <span>
                              {t('validUntil')}:{' '}
                              <span dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                                {displayDeadline(slot.endsAt, lang)} ({lang === 'ar' ? 'بتوقيت القاهرة' : 'Cairo'})
                              </span>
                            </span>
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })()}

            {data.active.length === 0 &&
            data.expired.length === 0 &&
            (data.upcomingPackageSlots?.length ?? 0) === 0 ? (
              <div
                data-testid="learning-empty"
                className="flex flex-col items-center rounded-2xl border border-dashed border-border-strong bg-surface/70 px-6 py-8 text-center"
              >
                <span
                  aria-hidden="true"
                  className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-interactive text-primary-strong"
                >
                  <IconCourses size={22} />
                </span>
                <p className="max-w-md text-sm font-medium text-muted sm:text-base">
                  {labels.noSubscription}
                </p>
                <FormActions>
                  <Button variant="primary" onClick={onBrowse}>
                    <IconCourses size={17} />
                    <span>{labels.browseCourses}</span>
                  </Button>
                </FormActions>
              </div>
            ) : null}
          </div>
        ) : null}
      </main>
    </Container>
  );
}
