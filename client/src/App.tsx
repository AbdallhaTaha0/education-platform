import { Footer } from './components/layout/Footer';
import { FeaturesProvider, useCodingIde } from './features';
import { usePublicData } from './seo/publicData';
import { updateDocumentMetadata } from './seo/metadata';
import { publicHref } from './seo/paths';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './auth';
import { Container } from './components/ui/Card';
import { FeedbackProvider } from './components/ui/ErrorFeedback';
import {
  UnsavedChangesProvider,
  useConfirmNavigation,
  useHasUnsavedChanges,
} from './components/ui/UnsavedChanges';
import { useLang } from './i18n';
import { ThemeProvider } from './theme';
import { Header } from './components/layout/Header';
import { MobileExperienceBanners } from './components/ui/MobileExperienceBanners';
import { PageErrorBoundary } from './components/ui/PageErrorBoundary';
import {
  adminCourseIdFromHash,
  assessmentIdFromHash,
  examSlugFromHash,
  examTakeIdFromHash,
  learnSlugFromHash,
  learnLessonFromHash,
  learnResumeFromHash,
  normalizeHash,
  parentReportTokenFromHash,
  planIdFromHash,
  packageIdFromHash,
  resolveRoute,
  routeFromHash,
  slugFromHash,
  type Route,
} from './routes';
import { PackagePage } from './features/academic/PackagePage';
import { afterLoginHash } from './features/identity/loginReturn';
import { LegalConsentModal } from './features/identity/components/LegalConsentModal';
const AdminPackagesPage = lazy(() => import('./features/academic/AdminPackagesPage').then(module => ({ default: module.AdminPackagesPage })));
const AdminSummaryPage = lazy(() => import('./features/academic/AdminSummaryPage').then(module => ({ default: module.AdminSummaryPage })));
const AdminOpsSectionPage = lazy(() => import('./features/academic/AdminOpsPanels').then(module => ({ default: module.AdminOpsSectionPage })));
import { RequireAdminPermission } from './components/ui/RequireAdminPermission';
import { getDefaultAdminRoute } from './features/identity/permissions';
const AdminTeamPage = lazy(() => import('./features/identity/pages/AdminTeamPage').then(module => ({ default: module.AdminTeamPage })));
const LoginScreen = lazy(() => import('./screens').then(module => ({ default: module.LoginScreen })));
const RegisterScreen = lazy(() => import('./screens').then(module => ({ default: module.RegisterScreen })));
const ForgotPasswordPage = lazy(() => import('./screens').then(module => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./screens').then(module => ({ default: module.ResetPasswordPage })));
const ForceChangePasswordPage = lazy(() => import('./screens').then(module => ({ default: module.ForceChangePasswordPage })));
const AccountWorkspace = lazy(() => import('./features/identity/pages/AccountWorkspace').then(module => ({ default: module.AccountWorkspace })));
const AccountOverview = lazy(() => import('./features/identity/pages/AccountOverview').then(module => ({ default: module.AccountOverview })));
const AccountProfile = lazy(() => import('./features/identity/pages/AccountProfile').then(module => ({ default: module.AccountProfile })));
import { PublicCatalogPage } from './features/catalog/pages/PublicCatalogPage';
import { OfferPage } from './features/catalog/pages/OfferPage';
const AdminListPage = lazy(() => import('./features/catalog/pages/AdminListPage').then(module => ({ default: module.AdminListPage })));
const AdminDetailPage = lazy(() => import('./features/catalog/pages/AdminDetailPage').then(module => ({ default: module.AdminDetailPage })));
const AdminPendingReviewsPage = lazy(() => import('./features/assessments/AdminPendingReviewsPage').then(module => ({ default: module.AdminPendingReviewsPage })));
import { HomePage } from './features/home/pages/HomePage';
const WalletPage = lazy(() => import('./features/wallet/pages/WalletPage').then(module => ({ default: module.WalletPage })));
const RechargePage = lazy(() => import('./features/wallet/pages/RechargePage').then(module => ({ default: module.RechargePage })));
const AdminRechargePage = lazy(() => import('./features/wallet/pages/AdminRechargePage').then(module => ({ default: module.AdminRechargePage })));
const PurchasePage = lazy(() => import('./features/purchase/pages/PurchasePage').then(module => ({ default: module.PurchasePage })));
const PurchaseHistoryPage = lazy(() => import('./features/purchase/pages/PurchaseHistoryPage').then(module => ({ default: module.PurchaseHistoryPage })));
const DashboardPage = lazy(() => import('./features/learning/pages/DashboardPage').then(module => ({ default: module.DashboardPage })));
const PublicParentReportPage = lazy(() => import('./features/parent-reports/PublicParentReportPage').then(module => ({ default: module.PublicParentReportPage })));
import { Loading } from './components/ui/Notice';
const AdminCommandPalette = lazy(() =>
  import('./components/ui/AdminCommandPalette').then((m) => ({ default: m.AdminCommandPalette })),
);
const CourseLearningPage = lazy(() =>
  import('./features/learning/pages/CourseLearningPage').then((module) => ({
    default: module.CourseLearningPage,
  })),
);
import { NotificationsProvider } from './features/notifications/context';
const NotificationsPage = lazy(() => import('./features/notifications/pages/NotificationsPage').then(module => ({ default: module.NotificationsPage })));
const StudentDirectoryPage = lazy(() => import('./features/identity/pages/StudentDirectoryPage').then(module => ({ default: module.StudentDirectoryPage })));
import { SupportPage, AboutPage, PolicyPage, NotFoundPage } from './features/identity/pages/HelpPages';
const SupportSettings = lazy(() => import('./features/identity/pages/SupportSettings').then(module => ({ default: module.SupportSettings })));
const PracticePage = lazy(() => import('./features/ide/PracticePage').then((m) => ({ default: m.PracticePage })));
const AssessmentPage = lazy(() => import('./features/assessments/AssessmentPage').then((m) => ({ default: m.AssessmentPage })));
const AdminQuotaPage = lazy(() => import('./features/assessments/AdminQuotaPage').then((m) => ({ default: m.AdminQuotaPage })));
const ExamDetailPage = lazy(() => import('./features/exams/pages/ExamDetailPage').then((m) => ({ default: m.ExamDetailPage })));
const ExamTakePage = lazy(() => import('./features/exams/pages/ExamTakePage').then((m) => ({ default: m.ExamTakePage })));
const AdminExamsPage = lazy(() => import('./features/exams/pages/AdminExamsPage').then((m) => ({ default: m.AdminExamsPage })));

function Shell(): JSX.Element {
  const codingEnabled = useCodingIde();
  const confirmNavigation = useConfirmNavigation();
  const hasUnsavedChanges = useHasUnsavedChanges();
  const allowHashChangeRef = useRef(false);
  const { lang, t, setLang } = useLang();
  const { status, user, reload } = useAuth();
  const publicData = usePublicData();
  const [route, setRoute] = useState<Route>(() =>
    typeof window === 'undefined'
      ? (publicData?.page ?? 'home')
      : publicData && !window.location.hash && publicData.page === 'not-found'
        ? 'not-found'
        : routeFromHash(),
  );
  const [hash, setHash] = useState(() => typeof window === "undefined" ? "" : window.location.hash);
  const mustAcceptLegal = user?.role === 'STUDENT' && !user.legalConsentAt;
  const readingPolicy = ['about', 'delivery', 'privacy', 'terms', 'refunds'].includes(route);
  const redirectFromAuth =
    status === 'authenticated' &&
    (route === 'login' || route === 'register') &&
    !user?.mustChangePassword;

  useEffect(() => {
    const onHash = (): void => {
      const nextHash = window.location.hash;
      if (allowHashChangeRef.current) {
        allowHashChangeRef.current = false;
        setHash(nextHash);
        setRoute(routeFromHash());
        window.scrollTo(0, 0);
        return;
      }
      if (nextHash !== hash && hasUnsavedChanges()) {
        window.history.replaceState(window.history.state, '', hash || window.location.pathname);
        void confirmNavigation().then((ok) => {
          if (!ok) return;
          allowHashChangeRef.current = true;
          window.location.hash = nextHash;
        });
        return;
      }
      setHash(nextHash);
      setRoute(routeFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [hash, confirmNavigation, hasUnsavedChanges]);

  // Silently canonicalize matched non-canonical hashes (e.g. #/wallet/ -> #/wallet)
  // and clear stale deep public pathnames beneath private hash routes (e.g. /ar/courses/x#/wallet -> /ar#/wallet).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawHash = window.location.hash;
    if (!rawHash || !normalizeHash(rawHash).startsWith('#/')) return;
    const resolved = resolveRoute(rawHash, window.location.pathname);
    if (resolved.route === 'not-found' || !resolved.canonicalHash) return;
    const isPrivateHash =
      resolved.canonicalHash.startsWith('#/') &&
      publicHref(resolved.canonicalHash, lang) === resolved.canonicalHash;
    const currentPath = window.location.pathname;
    const currentSearch = window.location.search;
    const isStaleDeepPath =
      isPrivateHash && currentPath !== '/' && currentPath !== '/ar' && currentPath !== '/en';
    const targetPath = isStaleDeepPath ? `/${lang}` : currentPath;
    const targetSearch = isStaleDeepPath ? '' : currentSearch;
    const targetUrl = `${targetPath}${targetSearch}${resolved.canonicalHash}`;
    const currentUrl = `${currentPath}${currentSearch}${rawHash}`;
    if (targetUrl !== currentUrl) {
      window.history.replaceState(window.history.state, '', targetUrl);
      if (resolved.canonicalHash !== hash) setHash(resolved.canonicalHash);
    }
  }, [hash, route, lang]);

  // Document title follows the route and the language, always from the
  // centralized FAYQ identity.
  useEffect(() => {
    updateDocumentMetadata(lang, route, publicData);
  }, [lang, route, publicData]);

  const go = useCallback((hash: string) => {
    const href = publicHref(hash, lang);
    if (href !== hash) { window.location.assign(href); return; }
    if (window.location.hash === hash) {
      setRoute(routeFromHash());
      window.scrollTo(0, 0);
    } else {
      window.location.hash = hash;
    }
  }, [lang]);

  useEffect(() => {
    if (!redirectFromAuth) return;
    go(user?.role === 'ADMIN' ? getDefaultAdminRoute(user) : afterLoginHash(window.location.hash));
  }, [redirectFromAuth, user, go]);

  return (
    <div id="top" className="site-shell flex min-h-screen flex-col">
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById('main');
          if (main) {
            main.tabIndex = -1;
            main.focus();
            main.scrollIntoView();
          }
        }}
      >
        {t.skipToContent}
      </a>
      <PageErrorBoundary
        compact
        lang={lang}
        onReload={() => {
          void confirmNavigation().then((ok) => {
            if (ok) window.location.reload();
          });
        }}
      >
        <Header onSwitch={setLang} route={route} locked={Boolean(user?.mustChangePassword)} />
      </PageErrorBoundary>
      <MobileExperienceBanners lang={lang} />
      {user?.role === 'ADMIN' ? (
        <Suspense fallback={null}>
          <AdminCommandPalette />
        </Suspense>
      ) : null}
      <PageErrorBoundary key={`${route}:${lang}`} lang={lang} onReload={() => {
        void confirmNavigation().then((ok) => {
          if (ok) window.location.reload();
        });
      }}>
      <Suspense fallback={<main id="main"><Container><Loading text={t.loading} /></Container></main>}>
      {user?.mustChangePassword ? (
        <ForceChangePasswordPage go={go} />
      ) : mustAcceptLegal && !readingPolicy ? (
        <main id="main" className="min-h-[60vh]">
          <LegalConsentModal open={true} onAccepted={reload} onSignedOut={() => go('#/login')} />
        </main>
      ) : (
      <>
      {route==='admin-students'?<AccountWorkspace route={route}><RequireAdminPermission anyOf={['students.view','students.manage','students.enrollments','parent_reports.manage']}><StudentDirectoryPage/></RequireAdminPermission></AccountWorkspace>:null}
      {route==='support'?<SupportPage/>:null}
      {route==='about'?<AboutPage/>:null}
      {route==='admin-support'?<AccountWorkspace route={route}><RequireAdminPermission anyOf={['support.manage']}><SupportSettings/></RequireAdminPermission></AccountWorkspace>:null}
      {route==='admin-policies'?<AccountWorkspace route={route}><RequireAdminPermission anyOf={['support.manage']}><PolicyPage kind={route} review={true}/></RequireAdminPermission></AccountWorkspace>:null}
      {['terms','privacy','refunds','delivery'].includes(route)?<PolicyPage kind={route} review={false}/>:null}
      {route==='not-found'?<NotFoundPage/>:null}
      {route === 'home' ? (
        <HomePage onSelectCourse={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)} />
      ) : null}
      {route === 'courses' ? (
        <PublicCatalogPage onSelect={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)} />
      ) : null}
      {route === 'course-detail' ? (
        (() => {
          const slug = (typeof window !== 'undefined' ? slugFromHash() : '') || publicData?.course?.slug || '';
          return <OfferPage key={slug} slug={slug} onBack={() => go('#/courses')} />;
        })()
      ) : null}
      {route === 'admin-catalog' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['courses.manage','courses.publish_delete']}><AdminListPage go={go} /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-exams' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['exams.manage','grading.review']}><AdminExamsPage /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-packages' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['packages.manage']}><AdminPackagesPage /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-summary' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['dashboard.view']}><AdminSummaryPage /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-analytics' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['analytics.view','security.manage']}><AdminOpsSectionPage section="analytics" /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-coupons' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['coupons.manage']}><AdminOpsSectionPage section="coupons" /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-announcements' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['announcements.send']}><AdminOpsSectionPage section="announcements" /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-audit' ? <AccountWorkspace route={route}><RequireAdminPermission superAdminOnly><AdminOpsSectionPage section="audit" /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'exam-detail' ? (
        (() => {
          const slug = (typeof window !== 'undefined' ? examSlugFromHash() : '') || publicData?.exam?.slug || '';
          return <ExamDetailPage key={slug} slug={slug} />;
        })()
      ) : null}
      {route === 'exam-take' ? (
        <ExamTakePage key={`${user?.id ?? 'anonymous'}:${examTakeIdFromHash()}`} examId={examTakeIdFromHash()} />
      ) : null}
      {route === 'package' ? (
        (() => {
          const pkgId = (typeof window !== 'undefined' ? packageIdFromHash() : '') || publicData?.pkg?.id || '';
          return <PackagePage key={pkgId} id={pkgId} />;
        })()
      ) : null}
      {route === 'admin-course' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['courses.manage','courses.publish_delete','grading.review','parent_reports.manage','students.enrollments']}><AdminDetailPage key={adminCourseIdFromHash()} courseId={adminCourseIdFromHash()} /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'register' ? (
        redirectFromAuth ? (
          <main id="main"><Container><Loading text={t.loading} /></Container></main>
        ) : (
          <main id="main">
            <section className="py-8 md:max-lg:pb-12">
              <RegisterScreen onDone={() => go(afterLoginHash(window.location.hash))} />
            </section>
          </main>
        )
      ) : null}
      {route === 'login' ? (
        redirectFromAuth ? (
          <main id="main"><Container><Loading text={t.loading} /></Container></main>
        ) : (
          <main id="main">
            <section className="py-8 md:max-lg:pb-12">
              <LoginScreen onDone={() => go(afterLoginHash(window.location.hash))} />
            </section>
          </main>
        )
      ) : null}
      {route === 'forgot-password' ? (
        <main id="main">
          <section className="py-8 md:max-lg:pb-12">
            <ForgotPasswordPage go={go} />
          </section>
        </main>
      ) : null}
      {route === 'reset-password' ? (
        <main id="main">
          <section className="py-8 md:max-lg:pb-12">
            <ResetPasswordPage key={hash} go={go} />
          </section>
        </main>
      ) : null}
      {route === 'account' ? (
        <AccountWorkspace route={route}>
          <AccountOverview key={user?.id ?? 'anonymous'} go={go} />
        </AccountWorkspace>
      ) : null}
      {route === 'account-profile' ? (
        <AccountWorkspace route={route}>
          <AccountProfile go={go} />
        </AccountWorkspace>
      ) : null}
      {route === 'admin' ? (
        <AccountWorkspace route={route}>
          <main id="main">
            <section className="py-8">
              <RequireAdminPermission superAdminOnly>
                <AdminTeamPage />
              </RequireAdminPermission>
            </section>
          </main>
        </AccountWorkspace>
      ) : null}
      {route === 'parent-report' ? (
        <PublicParentReportPage token={parentReportTokenFromHash()} />
      ) : null}
      {route === 'wallet' ? <AccountWorkspace route={route}><WalletPage go={go} /></AccountWorkspace> : null}
      {route === 'wallet-recharge' ? <AccountWorkspace route={route}><RechargePage go={go} /></AccountWorkspace> : null}
      {route === 'purchases' ? <AccountWorkspace route={route}><PurchaseHistoryPage /></AccountWorkspace> : null}
      {route === 'purchase' ? (
        <PurchasePage key={planIdFromHash()} planId={planIdFromHash()} go={go} />
      ) : null}
      {route === 'admin-recharge' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['recharge.review']}><AdminRechargePage /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'admin-reviews' ? <AccountWorkspace route={route}><RequireAdminPermission anyOf={['grading.review']}><AdminPendingReviewsPage /></RequireAdminPermission></AccountWorkspace> : null}
      {route === 'dashboard' ? (
        <AccountWorkspace route={route}>
          <DashboardPage
            onContinue={(slug, lessonId) =>
              go(
                lessonId
                  ? `#/learn/${encodeURIComponent(slug)}?lesson=${encodeURIComponent(lessonId)}`
                  : `#/learn/${encodeURIComponent(slug)}`,
              )
            }
            onOpenAssessment={(assessmentId) => go(`#/assessment/${encodeURIComponent(assessmentId)}`)}
            onRenew={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)}
            onBrowse={() => go('#/courses')}
          />
        </AccountWorkspace>
      ) : null}
      {route === 'notifications' ? <AccountWorkspace route={route}><NotificationsPage /></AccountWorkspace> : null}
      {route === 'admin-practice' && codingEnabled ? (
        <AccountWorkspace route={route}>
          <RequireAdminPermission anyOf={['students.manage']}>
            <Suspense fallback={<main id="main"><Container><Loading text={t.loading} /></Container></main>}>
              <AdminQuotaPage key={user?.id ?? 'anonymous'} />
            </Suspense>
          </RequireAdminPermission>
        </AccountWorkspace>
      ) : null}
      {!codingEnabled && ['practice', 'admin-practice'].includes(route) ? <main id="main"><Container><p className="py-10" role="status">{lang === 'ar' ? 'المحرر متوقف مؤقتًا في هذا الإصدار. أعمالك محفوظة؛ الاختبارات متعددة الخيارات متاحة داخل الدروس.' : 'The IDE is temporarily disabled in this version. Your work is preserved; multiple-choice quizzes remain available in lessons.'}</p></Container></main> : null}
      {(route === 'assessment' || (route === 'practice' && codingEnabled)) ? <Suspense fallback={<main id="main"><Container><Loading text={t.loading} /></Container></main>}>
        {route === 'practice' ? <PracticePage key={user?.id ?? 'anonymous'} /> : <AssessmentPage key={`${user?.id ?? 'anonymous'}:${hash}`} id={assessmentIdFromHash()} />}
      </Suspense> : null}
      {route === 'learn' ? (
        <Suspense
          fallback={
            <main id="main">
              <Container>
                <Loading text={t.loading} />
              </Container>
            </main>
          }
        >
          <CourseLearningPage key={`${user?.id ?? 'anonymous'}:${learnSlugFromHash()}`} courseSlug={learnSlugFromHash()} initialLessonId={learnLessonFromHash()} autoResume={learnResumeFromHash()} onRenew={(slug) => go(`#/courses/${encodeURIComponent(slug)}`)} />
        </Suspense>
      ) : null}
      </>
      )}
      </Suspense>
      </PageErrorBoundary>
      <Footer compact={route.startsWith('admin') && user?.role === 'ADMIN'} />
    </div>
  );
}

export default function App(): JSX.Element {
  const publicData = usePublicData();
  return (
    <ThemeProvider initialTheme={publicData ? "dark" : undefined}>
      <AuthProvider initialLang={publicData?.lang}>
        <NotificationsProvider>
          <FeaturesProvider><FeedbackProvider><UnsavedChangesProvider><Shell /></UnsavedChangesProvider></FeedbackProvider></FeaturesProvider>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
