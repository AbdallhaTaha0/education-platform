/** Student learning dashboard (M5). Active and expired subscriptions. */
import { useMemo } from 'react';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconBook, IconCourses } from '../../../components/ui/Icons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { useDashboard } from '../hooks/useLearning';
import {
  ErrorBlock,
  LoadingBlock,
  SectionHeading,
  SignInRequired,
  SubscriptionCard,
} from '../components/Learning';
import { useLang, useTranslate } from '../../../i18n';
import type { LearningLabels } from '../components/Learning';

export interface DashboardPageProps {
  onContinue: (courseSlug: string) => void;
  onRenew: (courseSlug: string) => void;
  onBrowse: () => void;
}

export function DashboardPage({ onContinue, onRenew, onBrowse }: DashboardPageProps): JSX.Element {
  const { data, loading, errorCode, reload } = useDashboard();
  const t = useTranslate();
  const { lang } = useLang();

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
          <div className="space-y-8">
            <section aria-labelledby="active-heading">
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
                  className="grid gap-4 md:grid-cols-2"
                >
                  {data.active.map((item) => (
                    <SubscriptionCard
                      key={item.courseId}
                      item={item}
                      labels={labels}
                      lang={lang}
                      onContinue={onContinue}
                    />
                  ))}
                </PaginatedCollection>
              )}
            </section>

            {data.expired.length > 0 ? (
              <section aria-labelledby="expired-heading">
                <SectionHeading count={data.expired.length}>
                  <span id="expired-heading">{t('learningExpiredHeading')}</span>
                </SectionHeading>
                <PaginatedCollection
                  as="ul"
                  id="expired-courses"
                  className="grid gap-4 md:grid-cols-2"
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
