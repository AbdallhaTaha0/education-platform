import { useCodingIde } from '../../features';
import { usePublicData } from '../../seo/publicData';
import { alternatePublicHref, publicHref } from '../../seo/paths';
import { useState } from 'react';
import { useAuth } from '../../auth';
import { hasAdminPermission, isSuperAdmin } from '../../features/identity/permissions';
import { useLang, type Lang } from '../../i18n';
import { useTheme } from '../../theme';
import { Container } from '../ui/Card';
import type { Route } from '../../routes';
import { Wordmark } from '../ui/Wordmark';
import { NotificationEntry } from '../../features/notifications/components/NotificationEntry';
import { loginHashWithReturn } from '../../features/identity/loginReturn';
import { Button, buttonClasses } from '../ui/Button';
import {
  IconBook,
  IconCourses,
  IconHome,
  IconMoon,
  IconShield,
  IconSun,
  IconUser,
  IconWallet,
} from '../ui/Icons';
import { Notice } from '../ui/Notice';
import { useConfirmNavigation } from '../ui/UnsavedChanges';

type Icon = 'home' | 'discover' | 'learning' | 'account' | 'courses' | 'recharge';
function NavIcon({ kind }: { kind: Icon }): JSX.Element {
  switch (kind) {
    case 'home':
      return <IconHome size={21} />;
    case 'discover':
      return <IconCourses size={21} />;
    case 'learning':
      return <IconBook size={21} />;
    case 'account':
      return <IconUser size={21} />;
    case 'courses':
      return <IconCourses size={21} />;
    case 'recharge':
      return <IconWallet size={21} />;
  }
}
export function Header({
  onSwitch,
  route,
  locked = false,
}: {
  onSwitch: (lang: Lang) => void;
  route: Route;
  locked?: boolean;
}): JSX.Element {
  const { lang, t } = useLang();
  const publicData = usePublicData();
  const alternateHref =
    publicData &&
    ['home', 'courses', 'course-detail', 'package', 'exam-detail', 'support', 'about', 'delivery', 'terms', 'privacy', 'refunds'].includes(
      route,
    )
      ? alternatePublicHref(publicData.path, lang, typeof window === 'undefined' ? '' : window.location.hash)
      : undefined;
  const { theme, toggleTheme } = useTheme();
  const { status, user, logout } = useAuth();
  const confirmLeave = useConfirmNavigation();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  async function signOut(): Promise<void> {
    if (signingOut || !(await confirmLeave())) return;
    setSigningOut(true);
    setLogoutError(false);
    try { setLogoutError((await logout()) !== null); }
    finally { setSigningOut(false); }
  }
  const signedIn = status === 'authenticated' && user !== null;
  const admin = signedIn && user?.role === 'ADMIN';
  const codingEnabled = useCodingIde();
  const label = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  // Desktop keeps the full top navbar (including practice + wallet shortcuts).
  // Mobile uses exactly four dock destinations per the owner reference; practice
  // lives in the account workspace while preserving its entitlement behavior.
  const desktopEntries: { href: string; label: string; icon: Icon; active: boolean }[] = [
    ...(signedIn && codingEnabled ? [{ href: '#/practice', label: label('IDE', 'IDE'), icon: 'learning' as const, active: route === 'practice' }] : []),
    { href: '#/', label: t.navHome, icon: 'home', active: route === 'home' },
    {
      href: '#/courses',
      label: label('الدورات', 'Discover'),
      icon: 'discover',
      active: ['courses', 'course-detail', 'purchase', 'package', 'exam-detail'].includes(route),
    },
    {
      href: signedIn ? '#/dashboard' : loginHashWithReturn('#/dashboard'),
      label: label('دوراتي', 'My learning'),
      icon: 'learning',
      active: route === 'dashboard' || route === 'learn' || route === 'assessment' || route === 'exam-take',
    },
    {
      href: '#/account',
      label: label('حسابي', 'Profile'),
      icon: 'account',
      active: [
        'account',
        'account-profile',
        'login',
        'register',
      ].includes(route as string),
    },
  ];
  // Mobile dock: exactly four evenly spaced destinations, icon above label.
  // Anonymous protected destinations lead through the existing login flow.
  const mobileEntries: { href: string; label: string; icon: Icon; active: boolean }[] = admin
    ? [
        ...(hasAdminPermission(user, 'dashboard.view')
          ? [{
              href: '#/admin/summary',
              label: label('نظرة عامة', 'Overview'),
              icon: 'home' as const,
              active: route === 'admin-summary',
            }]
          : []),
        ...(hasAdminPermission(user, ['courses.manage', 'courses.publish_delete'])
          ? [{
              href: '#/admin/catalog',
              label: label('الكورسات', 'Courses'),
              icon: 'courses' as const,
              active:
                route === 'admin-catalog' ||
                route === 'admin-course' ||
                route === 'admin-packages' ||
                route === 'admin-exams',
            }]
          : []),
        ...(hasAdminPermission(user, 'recharge.review')
          ? [{
              href: '#/admin/recharge',
              label: label('الشحن', 'Recharge'),
              icon: 'recharge' as const,
              active: route === 'admin-recharge',
            }]
          : []),
        ...(!hasAdminPermission(user, 'recharge.review') && hasAdminPermission(user, 'grading.review')
          ? [{
              href: '#/admin/reviews',
              label: label('المراجعة', 'Reviews'),
              icon: 'learning' as const,
              active: route === 'admin-reviews',
            }]
          : []),
        {
          href: '#/account',
          label: t.navAccount,
          icon: 'account',
          active: ((): boolean => {
            const r = route as string;
            return [
              'account',
              'account-profile',
              'admin-practice',
              'admin-students',
              'admin',
              'admin-policies',
              'admin-support',
              'admin-analytics',
              'admin-coupons',
              'admin-announcements',
              'admin-audit',
              'admin-reviews',
              'notifications',
              'register',
            ].includes(r);
          })(),
        },
      ]
    : [
        { href: '#/', label: t.navHome, icon: 'home', active: route === 'home' },
        {
          href: '#/courses',
          label: label('الدورات', 'Discover'),
          icon: 'discover',
          active: ['courses', 'course-detail', 'purchase', 'package', 'exam-detail'].includes(route),
        },
        {
          href: signedIn ? '#/dashboard' : loginHashWithReturn('#/dashboard'),
          label: label('دوراتي', 'My learning'),
          icon: 'learning',
          active: signedIn && ['dashboard', 'learn', 'practice', 'assessment', 'exam-take'].includes(route),
        },
        {
          href: '#/account',
          label: t.navAccount,
          icon: 'account',
          active: [
            'account',
            'account-profile',
            'login',
            'register',
            'wallet',
            'wallet-recharge',
            'purchases',
            'notifications',
          ].includes(route as string),
        },
      ];
  return (
    <>
      <header className={`site-header${admin ? ' site-header--admin' : ''}`}>
        <Container>
          <div className="site-header__inner">
            <div className="site-brand-group">
              {locked ? (
                <span className="site-brand" aria-label={`${t.brand} — ${t.slogan}`}>
                  <Wordmark variant="compact" markSize={36} />
                </span>
              ) : (
                <a className="site-brand" href={publicHref("#/", lang)} aria-label={`${t.brand} — ${t.slogan}`}>
                  <Wordmark variant="compact" markSize={36} />
                </a>
              )}
              {admin && !locked ? (
                <span
                  className="hidden items-center gap-1 rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-extrabold text-admin lg:inline-flex"
                  data-testid="header-admin-badge"
                >
                  <IconShield size={13} />
                  <span>
                    {isSuperAdmin(user)
                      ? label('مسؤول رئيسي', 'Super Admin')
                      : user?.adminTitle?.trim() || label('مسؤول فرعي', 'Sub-Admin')}
                  </span>
                </span>
              ) : null}
            </div>
            {!admin && !locked ? (
              <nav
                className="desktop-navigation"
                aria-label={label('القائمة الرئيسية', 'Main navigation')}
              >
                {desktopEntries.map((entry) => (
                  <a
                    key={entry.href}
                    href={publicHref(entry.href, lang)}
                    aria-current={entry.active ? 'page' : undefined}
                  >
                    {entry.label}
                  </a>
                ))}
                {signedIn ? (
                  <a
                    href="#/wallet"
                    aria-current={
                      route === 'wallet' || route === 'wallet-recharge' ? 'page' : undefined
                    }
                  >
                    {t.navWallet}
                  </a>
                ) : null}
              </nav>
            ) : null}
            <div className="site-header__tools">
              {signedIn && !locked ? <NotificationEntry current={route === 'notifications'} compact /> : null}
              {!locked ? (
                <div className="header-auth-actions">
                  {status === 'anonymous' ? <a href="#/login" data-testid="header-login"
                    className={buttonClasses({ variant: 'primary', size: 'sm', className: 'whitespace-nowrap' })}>
                    <span className="hidden lg:inline">{t.navLogin}</span><span className="lg:hidden">{label('دخول', t.navLogin)}</span>
                  </a> : signedIn ? <Button variant="secondary" className="max-md:hidden min-h-[44px] rounded-xl border-border/80 bg-transparent px-3.5 text-sm text-muted hover:border-border-strong hover:bg-elevated hover:text-ink whitespace-nowrap"
                    data-testid="header-logout" disabled={signingOut} onClick={() => void signOut()}>
                    <span className="hidden lg:inline">{signingOut ? t.loading : t.logout}</span><span className="lg:hidden">{label('خروج', 'Exit')}</span>
                  </Button> : (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none inline-flex min-h-[44px] select-none items-center justify-center rounded-control px-4 py-2 font-bold whitespace-nowrap opacity-0"
                    >
                      <span className="hidden lg:inline">{t.navLogin}</span>
                      <span className="lg:hidden">{label('دخول', t.navLogin)}</span>
                    </span>
                  )}
                </div>
              ) : null}
              {!locked ? (
                <button
                  type="button"
                  className="header-tool"
                  onClick={toggleTheme}
                  aria-pressed={theme === 'dark'}
                  aria-label={t.themeToggle}
                  title={t.themeToggle}
                >
                  <span key={theme} className="fayq-icon-swap" aria-hidden="true">{theme === 'dark' ? <IconMoon size={19} /> : <IconSun size={19} />}</span>
                </button>
              ) : null}
              {alternateHref && !locked ? <a className="header-tool language-tool" href={alternateHref} hrefLang={lang === "ar" ? "en" : "ar"}
                lang={lang === "ar" ? "en" : "ar"} aria-label={lang === "ar" ? "EN — Switch to English" : "ع — التبديل إلى العربية"}>{lang === "ar" ? "EN" : "ع"}</a> : <button
                type="button"
                className="header-tool language-tool"
                onClick={() => onSwitch(lang === 'ar' ? 'en' : 'ar')}
                aria-label={lang === 'ar' ? 'EN — Switch to English' : 'ع — التبديل إلى العربية'}
                lang={lang === 'ar' ? 'en' : 'ar'}
              >
                {lang === 'ar' ? 'EN' : 'ع'}
              </button>}
            </div>
          </div>
          {logoutError ? <Notice kind="error">{label('ما قدرناش نسجّل خروجك دلوقتي. جرّب تاني.', 'Could not log out. Please retry.')}</Notice> : null}
        </Container>
      </header>
      {!locked ? (
        <nav
          className={`mobile-dock md:hidden${admin ? ' mobile-dock--admin' : ''}`}
          style={{ gridTemplateColumns: `repeat(${mobileEntries.length}, minmax(0, 1fr))` }}
          aria-label={label('التنقل السفلي', 'Mobile navigation')}
          data-testid="mobile-dock"
        >
          {mobileEntries.map((entry) => (
            <a key={entry.href} href={publicHref(entry.href, lang)} aria-current={entry.active ? 'page' : undefined}>
              <span className="mobile-dock__icon">
                <NavIcon kind={entry.icon} />
              </span>
              <span>{entry.label}</span>
            </a>
          ))}
        </nav>
      ) : null}
    </>
  );
}
