/** Student learning dashboard (M5). Active and expired subscriptions. */
import { useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconAlert, IconBook, IconCheck, IconClock, IconCourses, IconLock, IconPlay } from '../../../components/ui/Icons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { formatDuration } from '../materials/duration';
import { useDashboard } from '../hooks/useLearning';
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

  const errorMessage =
    errorCode === null
      ? ''
      : lang === 'ar'
        ? 'ما قدرناش نحمّل كورساتك دلوقتي. جرّب تاني.'
        : t('learningLoadError');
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
                {lang === 'ar' ? 'متابعة دروسك' : 'Learning workspace'}
              </p>
              <h1 className="page-title mt-1 text-ink">{t('learningDashboardTitle')}</h1>
              <p className="mt-1.5 text-sm text-muted sm:text-base">
                {t('learningDashboardSubtitle')}
              </p>
            </div>
          </div>
          {!loading && errorCode === null && data !== null && (data.active.length > 0 || data.expired.length > 0) ? (
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-success-fg/40 bg-success-bg px-3 py-1 text-xs font-bold text-success-fg">
                <span>{labels.active}:</span>
                <strong className="font-extrabold">{data.active.length}</strong>
              </span>
              {data.expired.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-error-fg/40 bg-error-bg px-3 py-1 text-xs font-bold text-error-fg">
                  <span>{labels.expired}:</span>
                  <strong className="font-extrabold">{data.expired.length}</strong>
                </span>
              ) : null}
            </div>
          ) : null}
        </header>

        {loading ? <LoadingBlock label={t('learningLoading')} /> : null}
        {!loading && errorCode !== null ? (
          signInLost ? (
            <SignInRequired lang={lang} />
          ) : (
            <ErrorBlock
              message={errorMessage}
              retryLabel={lang === 'ar' ? 'إعادة المحاولة' : t('retry')}
              onRetry={reload}
            />
          )
        ) : null}

        {!loading && errorCode === null && data !== null ? (
          <div className="fayq-fade-in space-y-8">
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
              const first = expiringSoon[0];
              return (
                <div
                  role="status"
                  data-testid="dashboard-expiry-warning"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-pending-fg/55 bg-pending-bg/70 px-4 py-3.5 text-start"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <IconAlert size={20} className="mt-0.5 shrink-0 text-pending-fg" />
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-ink sm:text-base">
                        {lang === 'ar'
                          ? `اشتراكك في «${first.item.titleAr}» هيخلص خلال ${first.daysLeft === 1 ? 'يوم واحد' : `${first.daysLeft} أيام`}`
                          : `Your access to "${first.item.titleEn}" expires in ${first.daysLeft} day${first.daysLeft === 1 ? '' : 's'}`}
                      </p>
                      <p className="mt-0.5 text-xs text-muted sm:text-sm">
                        {lang === 'ar'
                          ? 'جدّد اشتراكك أو اشحن محفظتك بدري عشان ما تفوتش دروسك.'
                          : 'Renew or top up your wallet early so your lessons stay uninterrupted.'}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onRenew(first.item.slug)}
                  >
                    <IconClock size={15} />
                    <span>{labels.renew}</span>
                  </Button>
                </div>
              );
            })()}

            {data.studySummary && (data.active.length > 0 || data.expired.length > 0) ? (
              <section
                data-testid="dashboard-study-summary"
                aria-label={lang === 'ar' ? 'ملخص مذاكرتك هذا الأسبوع' : 'Your weekly study summary'}
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {lang === 'ar' ? 'سلسلة المذاكرة' : 'Study streak'}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {lang === 'ar'
                      ? `${data.studySummary.streakDays} ${data.studySummary.streakDays === 1 ? 'يوم' : 'أيام'}`
                      : `${data.studySummary.streakDays} day${data.studySummary.streakDays === 1 ? '' : 's'}`}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {lang === 'ar' ? 'وقت المشاهدة (7 أيام)' : 'Watch time (7d)'}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.watchSecondsLast7Days > 0
                      ? (formatDuration(data.studySummary.watchSecondsLast7Days) ?? (lang === 'ar' ? '0 د' : '0m'))
                      : lang === 'ar'
                        ? '0 د'
                        : '0m'}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {lang === 'ar' ? 'دروس مكتملة (7 أيام)' : 'Lessons done (7d)'}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.lessonsCompletedLast7Days}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-4 py-3 tabular-nums">
                  <p className="text-[11px] font-bold text-muted">
                    {lang === 'ar' ? 'اختبارات ناجحة (7 أيام)' : 'Assessments passed (7d)'}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-ink">
                    {data.studySummary.assessmentsPassedLast7Days}
                  </p>
                </div>
              </section>
            ) : null}

            {(() => {
              if (data.active.length === 0) return null;
              const featured =
                data.active.find(
                  (c) =>
                    c.availableForLearning !== false &&
                    c.nextAction !== null &&
                    c.nextAction !== undefined &&
                    c.nextAction.kind !== 'COMPLETED',
                ) ??
                data.active.find(
                  (c) =>
                    c.totalLessons > 0 &&
                    c.completedLessons < c.totalLessons &&
                    (c.completedLessons > 0 || c.lastLessonId !== null),
                ) ??
                data.active[0];
              const pct =
                featured.totalLessons > 0
                  ? Math.min(100, Math.round((featured.completedLessons / featured.totalLessons) * 100))
                  : 0;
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
                  aria-label={lang === 'ar' ? 'كمّل من مكان ما وقفت' : 'Continue watching'}
                  className="rounded-2xl border border-primary/45 bg-elevated p-5 shadow-rest sm:p-6"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-primary-strong">
                        {lang === 'ar' ? 'كمّل من مكان ما وقفت' : 'Continue watching'}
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
                              ? `خلصت ${featured.completedLessons} من ${featured.totalLessons} دروس`
                              : `${featured.completedLessons} of ${featured.totalLessons} lessons completed`}
                            {(featured.requiredAssessmentsTotal ?? 0) > 0
                              ? lang === 'ar'
                                ? ` · اختبارات ${featured.requiredAssessmentsPassed ?? 0}/${featured.requiredAssessmentsTotal}`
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
                          {lang === 'ar' ? 'حل الاختبار المطلوب' : 'Complete assessment'}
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
                            ? lang === 'ar'
                              ? 'مراجعة الكورس'
                              : 'Review course'
                            : lang === 'ar'
                              ? 'كمّل مذاكرة'
                              : labels.continueLearning}
                        </span>
                      </Button>
                    )}
                  </div>
                </section>
              );
            })()}

            {data.expired.length > 0 ? (
              <div
                role="tablist"
                aria-label={lang === 'ar' ? 'أقسام الكورسات' : 'Course sections'}
                className="flex gap-1 rounded-xl border border-border bg-field p-1 md:hidden"
              >
                {(
                  [
                    ['active', lang === 'ar' ? 'الكورسات الحالية' : 'Current courses', data.active.length],
                    ['expired', lang === 'ar' ? 'المنتهية' : 'Expired', data.expired.length],
                  ] as const
                ).map(([id, label, tabCount]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`dashboard-tab-${id}`}
                    aria-selected={dashTab === id}
                    aria-controls={id === 'active' ? 'dashboard-panel-active' : 'dashboard-panel-expired'}
                    onClick={() => setDashTab(id)}
                    className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 text-sm font-bold tabular-nums transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                      dashTab === id ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label} ({tabCount})
                  </button>
                ))}
              </div>
            ) : null}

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

            {data.active.length === 0 && data.expired.length === 0 ? (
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
