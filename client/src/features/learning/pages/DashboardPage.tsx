/** Student learning dashboard (M5). Active and expired subscriptions. */
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconBook, IconCourses } from '../../../components/ui/Icons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { useLang, useTranslate } from '../../../i18n';
import { BookmarkedLessonsCard } from '../components/dashboard/BookmarkedLessonsCard';
import { ContinueWatchingCard } from '../components/dashboard/ContinueWatchingCard';
import { ExpiryWarningBanner } from '../components/dashboard/ExpiryWarningBanner';
import { StudySummaryGrid } from '../components/dashboard/StudySummaryGrid';
import { UpcomingPackageSlotsSection } from '../components/dashboard/UpcomingPackageSlotsSection';
import { GradebookCard } from '../components/GradebookCard';
import {
  ErrorBlock,
  LoadingBlock,
  SectionHeading,
  SignInRequired,
  SubscriptionCard,
  type LearningLabels,
} from '../components/Learning';
import { useDashboard } from '../hooks/useLearning';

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
            <BookmarkedLessonsCard onContinue={onContinue} />
            <ExpiryWarningBanner
              active={data.active}
              lang={lang}
              renewLabel={labels.renew}
              onRenew={onRenew}
              onBrowse={onBrowse}
            />
            <ContinueWatchingCard
              active={data.active}
              lang={lang}
              continueLabel={labels.continueLearning}
              onContinue={onContinue}
              onOpenAssessment={onOpenAssessment}
            />
            {data.studySummary && (data.active.length > 0 || data.expired.length > 0) ? (
              <StudySummaryGrid summary={data.studySummary} lang={lang} />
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
                    aria-controls={
                      id === 'active' ? 'dashboard-panel-active' : 'dashboard-panel-expired'
                    }
                    tabIndex={dashTab === id ? 0 : -1}
                    onClick={() => setDashTab(id)}
                    onKeyDown={(e) => {
                      const rtl = lang === 'ar';
                      let nextIdx: number | null = null;
                      if (e.key === 'ArrowRight')
                        nextIdx = (idx + (rtl ? -1 : 1) + list.length) % list.length;
                      else if (e.key === 'ArrowLeft')
                        nextIdx = (idx + (rtl ? 1 : -1) + list.length) % list.length;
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
                className={
                  data.expired.length > 0 && dashTab !== 'active' ? 'max-md:hidden' : undefined
                }
              >
                <SectionHeading count={data.active.length}>
                  <span id="active-heading">{t('learningActiveHeading')}</span>
                </SectionHeading>
                {data.active.length === 0 ? (
                  <div className="rounded-card border border-dashed border-border-strong bg-surface/60 px-5 py-6 text-start">
                    <p
                      data-testid="learning-empty-active"
                      className="text-sm font-medium text-muted"
                    >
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

            <UpcomingPackageSlotsSection slots={data.upcomingPackageSlots ?? []} lang={lang} />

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
