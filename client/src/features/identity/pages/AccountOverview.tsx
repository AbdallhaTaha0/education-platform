import { lazy, Suspense, useState } from 'react';
import { useAuth } from '../../../auth';
import { getDefaultAdminRoute, hasAdminPermission } from '../permissions';
import { useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import { Loading, Notice } from '../../../components/ui/Notice';
import { FormActions } from '../../../components/ui/FormActions';
import { Button } from '../../../components/ui/Button';
import {
  IconBook,
  IconClock,
  IconPlay,
  IconUser,
  IconWallet,
} from '../../../components/ui/Icons';
import { useDashboard } from '../../learning/hooks/useLearning';
import { Money } from '../../wallet/components/Money';
import { displayDeadline } from '../../academic/model';
import { ProgressBar } from '../../../components/ui/ProgressBar';

const AdminSummaryPage = lazy(() =>
  import('../../academic/AdminSummaryPage').then((module) => ({
    default: module.AdminSummaryPage,
  })),
);

/**
 * Authenticated role-aware overview for #/account.
 * STUDENT reuses the existing learning dashboard payload (progress, expiry,
 * wallet availability). ADMIN reuses the existing catalog summary endpoint.
 * No protected fetch runs while authentication is unresolved; anonymous
 * access keeps the existing sign-in prompt.
 */
export function AccountOverview({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  if (status === 'loading') {
    return (
      <main id="main">
        <section className="py-10">
          <Container>
            <Loading text={t.authChecking} />
          </Container>
        </section>
      </main>
    );
  }

  if (status === 'anonymous' || !user) {
    return (
      <main id="main">
        <section className="py-10 sm:py-14">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start sm:!p-8">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong">
                  <IconUser size={20} />
                </span>
                <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{t.accountTitle}</h1>
              </div>
              <div className="mt-4">
                <Notice kind="info">
                  {lastAuthCode === 'SESSION_EXPIRED' ? t.sessionExpiredNotice : t.needLogin}
                </Notice>
              </div>
              <FormActions className="mt-5">
                <Button variant="primary" onClick={() => go('#/login')}>
                  {t.navLogin}
                </Button>
                <Button variant="secondary" onClick={() => go('#/register')}>
                  {ar ? 'إنشاء حساب جديد' : 'Create an account'}
                </Button>
              </FormActions>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  if (user.role === 'ADMIN') {
    if (!hasAdminPermission(user, 'dashboard.view')) {
      const nextHref = getDefaultAdminRoute(user);
      return (
        <main id="main">
          <section className="py-10">
            <Container>
              <Card tone="admin" className="mx-auto max-w-[640px]">
                <h2 className="text-lg font-bold text-ink">
                  {ar ? 'مرحبًا بك في لوحة الإدارة' : 'Welcome to the admin workspace'}
                </h2>
                <p className="mt-2 text-sm text-muted">
                  {ar
                    ? 'اختر أحد الأقسام المتاحة لك من التبويبات أعلاه أو اضغط للمتابعة.'
                    : 'Choose one of your permitted sections from the tabs above or continue below.'}
                </p>
                <div className="mt-4">
                  <Button variant="admin" onClick={() => go(nextHref)}>
                    {ar ? 'فتح القسم المتاح' : 'Open permitted section'}
                  </Button>
                </div>
              </Card>
            </Container>
          </section>
        </main>
      );
    }
    return (
      <Suspense
        fallback={
          <main id="main">
            <section className="py-10">
              <Container>
                <Loading text={t.loading} />
              </Container>
            </section>
          </main>
        }
      >
        <AdminSummaryPage accountOverview />
      </Suspense>
    );
  }
  return <StudentAccountOverview go={go} />;
}

function StudentAccountOverview({ go }: { go: (hash: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { logout } = useAuth();
  const { data, loading, errorCode, reload } = useDashboard();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);

  async function signOut(): Promise<void> {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutFailed(false);
    try {
      setLogoutFailed((await logout()) !== null);
    } finally {
      setSigningOut(false);
    }
  }

  const activeCount = data?.active.length ?? 0;
  const expiredCount = data?.expired.length ?? 0;
  const wallet = data?.walletBalancePiastres ?? null;
  const resume =
    data?.active
      .filter((s) => s.availableForLearning !== false)
      .sort(
        (a, b) =>
          (b.lastAccessedAt ? Date.parse(b.lastAccessedAt) : 0) -
          (a.lastAccessedAt ? Date.parse(a.lastAccessedAt) : 0),
      )[0] ?? null;

  return (
    <main id="main">
      <Container>
        <div className="mx-auto max-w-3xl space-y-6 text-start">
          <div>
            <h1 className="page-title text-ink">
              {ar ? 'مرحبًا بك في حسابك' : 'Welcome to your account'}
            </h1>
            <p className="mt-1.5 text-sm text-muted sm:text-base">
              {ar
                ? 'دوراتك ومحفظتك وإشعاراتك وبياناتك في مكان واحد.'
                : 'Your learning, wallet, notifications and profile in one workspace.'}
            </p>
          </div>

          {loading ? <Loading text={t.loading} /> : null}

          {!loading && errorCode !== null ? (
            <div>
              <Notice kind="error">{t.learningLoadError}</Notice>
              <FormActions>
                <Button variant="secondary" onClick={() => reload()}>
                  {t.retry}
                </Button>
              </FormActions>
            </div>
          ) : null}

          {!loading && errorCode === null && data !== null ? (
            <>
              {/* Elevated Resume Learning Hero Card at the very top for 1-tap teen ergonomics */}
              {resume ? (
                <Card
                  tone="elevated"
                  elevated
                  className="rounded-2xl border-primary/45 !p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-2 text-sm font-extrabold text-primary-strong">
                      <IconPlay size={16} />
                      <span>{ar ? 'استأنف التعلّم من حيث توقفت' : 'Continue where you left off'}</span>
                    </p>
                    <span className="inline-flex rounded-full border border-border-strong bg-surface px-3 py-0.5 text-xs font-extrabold tabular-nums text-ink">
                      {resume.percentComplete}%
                    </span>
                  </div>
                  <h2 className="mt-2.5 text-xl font-extrabold text-ink sm:text-2xl">
                    {ar ? resume.titleAr : resume.titleEn}
                  </h2>
                  <p className="mt-2 text-sm text-muted tabular-nums">
                    {ar ? 'الدروس المكتملة' : 'Completed lessons'}: {resume.completedLessons}/
                    {resume.totalLessons}
                  </p>
                  <ProgressBar
                    value={resume.percentComplete}
                    label={ar ? 'نسبة إنجازك في الكورس' : 'Course progress'}
                    className="mt-2.5"
                  />
                  <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted sm:text-sm">
                    <IconClock size={15} />
                    {resume.expiresAt ? (
                      <>
                        <span>{ar ? 'صالح حتى:' : 'Access until:'}</span>
                        <span dir={ar ? 'rtl' : 'ltr'} className="inline-block font-semibold text-ink/90">
                          {displayDeadline(resume.expiresAt, lang)}
                        </span>
                      </>
                    ) : (
                      <span>
                        {ar
                          ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
                          : 'No expiry, until permanent course removal'}
                      </span>
                    )}
                  </p>
                  <FormActions className="mt-5">
                    <Button onClick={() => go(`#/learn/${encodeURIComponent(resume.slug)}`)}>
                      <IconPlay size={16} />
                      <span>{t.learningContinue}</span>
                    </Button>
                    <Button variant="secondary" onClick={() => go('#/dashboard')}>
                      <IconBook size={16} />
                      <span>{ar ? 'جميع دوراتي' : 'All my learning'}</span>
                    </Button>
                  </FormActions>
                </Card>
              ) : (
                <Card className="rounded-2xl !p-6 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-1">
                    <p className="text-sm leading-relaxed text-ink/90 sm:text-base">
                      {activeCount > 0
                        ? ar
                          ? 'دوراتك غير متاحة للمشاهدة حاليًا. افتح «دوراتي» للاطلاع على التفاصيل.'
                          : 'Your courses are not available to watch yet. Check your learning details.'
                        : t.learningEmptyActive}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <Button onClick={() => go(activeCount > 0 ? '#/dashboard' : '#/courses')}>
                        <IconBook size={16} />
                        <span>{activeCount > 0 ? (ar ? 'دوراتي' : 'My learning') : t.learningBrowse}</span>
                      </Button>
                      <Button variant="secondary" onClick={() => go('#/wallet')}>
                        <IconWallet size={16} />
                        <span>{ar ? 'شحن المحفظة' : 'Recharge wallet'}</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              )}

              <dl className="grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-3 sm:gap-4">
                <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
                  <dt className="flex items-center gap-2 text-xs font-bold text-ink/75">
                    <IconBook size={15} className="shrink-0 text-primary-strong" />
                    <span>{ar ? 'دورات نشطة' : 'Active courses'}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl">
                    {activeCount.toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}
                  </dd>
                </div>
                <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
                  <dt className="flex items-center gap-2 text-xs font-bold text-ink/75">
                    <IconClock size={15} className="shrink-0 text-muted" />
                    <span>{ar ? 'اشتراكات منتهية' : 'Expired'}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl">
                    {expiredCount.toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}
                  </dd>
                </div>
                <div className="col-span-2 rounded-2xl border border-border bg-surface p-4 sm:col-span-1 sm:p-5">
                  <dt className="flex items-center gap-2 text-xs font-bold text-ink/75">
                    <IconWallet size={15} className="shrink-0 text-primary-strong" />
                    <span>{t.walletBalance}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-primary-strong sm:text-3xl">
                    <Money piastres={wallet ?? 0} />
                  </dd>
                </div>
              </dl>

              <div className="md:hidden">
                {logoutFailed ? (
                  <Notice kind="error">
                    {ar ? 'تعذّر تسجيل الخروج حاليًا. يرجى المحاولة مرة أخرى.' : 'Could not log out. Please retry.'}
                  </Notice>
                ) : null}
                <Button
                  variant="secondary"
                  className="w-full"
                  data-testid="account-logout-mobile"
                  disabled={signingOut}
                  onClick={() => void signOut()}
                >
                  {signingOut ? t.loading : t.logout}
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </Container>
    </main>
  );
}
