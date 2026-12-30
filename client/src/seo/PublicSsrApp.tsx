import { Suspense, useCallback } from 'react';
import { AuthProvider } from '../auth';
import { Footer } from '../components/layout/Footer';
import { Header } from '../components/layout/Header';
import { Container } from '../components/ui/Card';
import { FeedbackProvider } from '../components/ui/ErrorFeedback';
import { MobileExperienceBanners } from '../components/ui/MobileExperienceBanners';
import { Loading } from '../components/ui/Notice';
import { PageErrorBoundary } from '../components/ui/PageErrorBoundary';
import { UnsavedChangesProvider } from '../components/ui/UnsavedChanges';
import { FeaturesProvider } from '../features';
import { PackagePage } from '../features/academic/PackagePage';
import { OfferPage } from '../features/catalog/pages/OfferPage';
import { PublicCatalogPage } from '../features/catalog/pages/PublicCatalogPage';
import { ExamDetailPage } from '../features/exams/pages/ExamDetailPage';
import { HomePage } from '../features/home/pages/HomePage';
import { AboutPage, NotFoundPage, PolicyPage, SupportPage } from '../features/identity/pages/HelpPages';
import { NotificationsProvider } from '../features/notifications/context';
import { useLang } from '../i18n';
import { ThemeProvider } from '../theme';
import { publicHref } from './paths';
import { usePublicData } from './publicData';

/**
 * Slim SSR-only App shell rendering strictly the 9 public SEO routes.
 * Mirrors `App.tsx` markup 1:1 for React hydration while keeping private/admin,
 * learning player, assessment, and WebIDE code out of the Cloudflare Worker bundle.
 */
function PublicSsrShell(): JSX.Element {
  const { lang, t, setLang } = useLang();
  const publicData = usePublicData();
  const route = publicData?.page ?? 'home';
  const noop = useCallback(() => undefined, []);
  const go = useCallback(
    (hash: string) => {
      if (typeof window === 'undefined') return;
      const href = publicHref(hash, lang);
      window.location.assign(href);
    },
    [lang],
  );

  return (
    <div id="top" className="site-shell flex min-h-screen flex-col">
      <a className="skip-link" href="#main">
        {t.skipToContent}
      </a>
      <PageErrorBoundary compact lang={lang} onReload={noop}>
        <Header onSwitch={setLang} route={route} locked={false} />
      </PageErrorBoundary>
      <MobileExperienceBanners lang={lang} />
      <PageErrorBoundary key={`${route}:${lang}`} lang={lang} onReload={noop}>
        <Suspense
          fallback={
            <main id="main">
              <Container>
                <Loading text={t.loading} />
              </Container>
            </main>
          }
        >
          <>
            {route === 'support' ? <SupportPage /> : null}
            {route === 'about' ? <AboutPage /> : null}
            {['terms', 'privacy', 'refunds', 'delivery'].includes(route) ? (
              <PolicyPage kind={route} review={false} />
            ) : null}
            {route === 'not-found' ? <NotFoundPage /> : null}
            {route === 'home' ? (
              <HomePage onSelectCourse={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)} />
            ) : null}
            {route === 'courses' ? (
              <PublicCatalogPage onSelect={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)} />
            ) : null}
            {route === 'course-detail' ? (
              <OfferPage
                key={publicData?.course?.slug || ''}
                slug={publicData?.course?.slug || ''}
                onBack={() => go('#/courses')}
              />
            ) : null}
            {route === 'package' ? (
              <PackagePage key={publicData?.pkg?.id || ''} id={publicData?.pkg?.id || ''} />
            ) : null}
            {route === 'exam-detail' ? (
              <ExamDetailPage key={publicData?.exam?.slug || ''} slug={publicData?.exam?.slug || ''} />
            ) : null}
          </>
        </Suspense>
      </PageErrorBoundary>
      <Footer compact={false} />
    </div>
  );
}

export default function PublicSsrApp(): JSX.Element {
  const publicData = usePublicData();
  return (
    <ThemeProvider initialTheme={publicData ? 'dark' : undefined}>
      <AuthProvider initialLang={publicData?.lang}>
        <NotificationsProvider>
          <FeaturesProvider>
            <FeedbackProvider>
              <UnsavedChangesProvider>
                <PublicSsrShell />
              </UnsavedChangesProvider>
            </FeedbackProvider>
          </FeaturesProvider>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
