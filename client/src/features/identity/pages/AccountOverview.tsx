import { useState } from 'react';
import { AdminSummaryPage } from '../../academic/AdminSummaryPage';
import { useAuth } from '../../../auth';
import { useCodingIde } from '../../../features';
import { useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import { Loading, Notice } from '../../../components/ui/Notice';
import { FormActions } from '../../../components/ui/FormActions';
import { Button } from '../../../components/ui/Button';
import {
  IconBell,
  IconBook,
  IconClock,
  IconPlay,
  IconReceipt,
  IconShield,
  IconSpark,
  IconUser,
  IconWallet,
} from '../../../components/ui/Icons';
import { useDashboard } from '../../learning/hooks/useLearning';
import { Money } from '../../wallet/components/Money';
import { displayDeadline } from '../../academic/model';
import { ProgressBar } from '../../../components/ui/ProgressBar';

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
    return <AdminSummaryPage accountOverview />;
  }
  return <StudentAccountOverview go={go} />;
}

function StudentAccountOverview({ go }: { go: (hash: string) => void }): JSX.Element {
  const codingEnabled = useCodingIde();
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
              {ar ? 'أهلًا بيك في حسابك' : 'Welcome to your account'}
            </h1>
            <p className="mt-1.5 text-sm text-muted sm:text-base">
              {ar
                ? 'كورساتك ومحفظتك وإشعاراتك وبياناتك كلها في مكان واحد.'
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
                      <span>{ar ? 'كمّل من مكان ما وقفت' : 'Continue where you left off'}</span>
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
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted sm:text-sm">
                    <IconClock size={15} />
                    <span>
                      {resume.expiresAt
                        ? `${ar ? 'الاشتراك سارٍ حتى' : 'Access until'}: ${displayDeadline(resume.expiresAt, lang)}`
                        : ar
                          ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للكورس'
                          : 'No expiry, until permanent course removal'}
                    </span>
                  </p>
                  <FormActions className="mt-5">
                    <Button onClick={() => go(`#/learn/${encodeURIComponent(resume.slug)}`)}>
                      <IconPlay size={16} />
                      <span>{t.learningContinue}</span>
                    </Button>
                    <Button variant="secondary" onClick={() => go('#/dashboard')}>
                      <IconBook size={16} />
                      <span>{ar ? 'كل كورساتي' : 'All my learning'}</span>
                    </Button>
                  </FormActions>
                </Card>
              ) : (
                <Card className="rounded-2xl !p-6">
                  <p className="text-sm leading-relaxed text-muted">
                    {activeCount > 0
                      ? ar
                        ? 'كورساتك لسه مش متاحة للمشاهدة دلوقتي. افتح «كورساتي» عشان تشوف التفاصيل.'
                        : 'Your courses are not available to watch yet. Check your learning details.'
                      : t.learningEmptyActive}
                  </p>
                  <FormActions className="mt-4">
                    <Button onClick={() => go(activeCount > 0 ? '#/dashboard' : '#/courses')}>
                      <IconBook size={16} />
                      <span>{activeCount > 0 ? (ar ? 'كورساتي' : 'My learning') : t.learningBrowse}</span>
                    </Button>
                  </FormActions>
                </Card>
              )}

              <dl className="grid grid-cols-2 gap-3 tabular-nums md:grid-cols-3 md:gap-4">
                <div className="rounded-2xl border border-border bg-surface p-5">
                  <dt className="flex items-center gap-2 text-xs font-bold text-muted">
                    <IconBook size={15} className="text-primary-strong" />
                    <span>{ar ? 'كورسات نشطة' : 'Active courses'}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl">
                    {activeCount.toLocaleString(ar ? 'ar-EG' : 'en-GB')}
                  </dd>
                </div>
                <div className="rounded-2xl border border-border bg-surface p-5 max-md:hidden">
                  <dt className="flex items-center gap-2 text-xs font-bold text-muted">
                    <IconClock size={15} className="text-muted" />
                    <span>{ar ? 'اشتراكات منتهية' : 'Expired'}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl">
                    {expiredCount.toLocaleString(ar ? 'ar-EG' : 'en-GB')}
                  </dd>
                </div>
                <div className="rounded-2xl border border-border bg-surface p-5">
                  <dt className="flex items-center gap-2 text-xs font-bold text-muted">
                    <IconWallet size={15} className="text-primary-strong" />
                    <span>{t.walletBalance}</span>
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold text-primary-strong sm:text-3xl">
                    <Money piastres={wallet ?? 0} />
                  </dd>
                </div>
              </dl>

              <nav
                className="account-shortcuts"
                aria-label={ar ? 'أقسام حسابك' : 'Your account sections'}
              >
                <a href="#/dashboard" className="gap-2">
                  <IconBook size={16} />
                  <span>{ar ? 'كورساتي' : 'My learning'}</span>
                </a>
                {codingEnabled ? (
                  <a href="#/practice" className="gap-2">
                    <IconSpark size={16} />
                    <span>IDE</span>
                  </a>
                ) : null}
                <a href="#/wallet" className="gap-2">
                  <IconWallet size={16} />
                  <span>{t.navWallet}</span>
                </a>
                <a href="#/purchases" className="gap-2">
                  <IconReceipt size={16} />
                  <span>{ar ? 'مشترياتي' : 'My purchases'}</span>
                </a>
                <a href="#/notifications" className="gap-2">
                  <IconBell size={16} />
                  <span>{t.navNotifications}</span>
                </a>
                <a href="#/account/profile" className="gap-2">
                  <IconShield size={16} />
                  <span>{ar ? 'الملف والأمان' : 'Profile & security'}</span>
                </a>
              </nav>

              <div className="md:hidden">
                {logoutFailed ? (
                  <Notice kind="error">
                    {ar ? 'ما قدرناش نسجّل خروجك دلوقتي. جرّب تاني.' : 'Could not log out. Please retry.'}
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
