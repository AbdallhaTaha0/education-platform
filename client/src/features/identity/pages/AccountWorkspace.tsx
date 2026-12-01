import type { ReactNode } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import type { Route } from '../../../routes';
import { AdminWorkspace } from './AdminWorkspace';
import { useCodingIde } from '../../../features';
import { Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconBell,
  IconBook,
  IconReceipt,
  IconShield,
  IconSpark,
  IconUser,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';

type LinkIcon = 'account' | 'learning' | 'ide' | 'wallet' | 'purchases' | 'notifications' | 'profile';

interface WorkspaceLink {
  href: string;
  ar: string;
  en: string;
  active: boolean;
  icon: LinkIcon;
}

function WorkspaceLinkIcon({ kind, size = 17 }: { kind: LinkIcon; size?: number }): JSX.Element {
  switch (kind) {
    case 'account':
      return <IconUser size={size} />;
    case 'learning':
      return <IconBook size={size} />;
    case 'ide':
      return <IconSpark size={size} />;
    case 'wallet':
      return <IconWallet size={size} />;
    case 'purchases':
      return <IconReceipt size={size} />;
    case 'notifications':
      return <IconBell size={size} />;
    case 'profile':
      return <IconShield size={size} />;
  }
}

function StudentLinks(route: Route): WorkspaceLink[] {
  const r = route as string;
  return [
    { href: '#/account', ar: 'حسابي', en: 'My account', active: r === 'account', icon: 'account' },
    {
      href: '#/dashboard',
      ar: 'كورساتي',
      en: 'My learning',
      active: r === 'dashboard' || r === 'learn',
      icon: 'learning',
    },
    {
      href: '#/practice',
      ar: 'IDE',
      en: 'IDE',
      active: r === 'practice' || r === 'assessment',
      icon: 'ide',
    },
    {
      href: '#/wallet',
      ar: 'المحفظة',
      en: 'Wallet',
      active: r === 'wallet' || r === 'wallet-recharge',
      icon: 'wallet',
    },
    {
      href: '#/purchases',
      ar: 'مشترياتي',
      en: 'My purchases',
      active: r === 'purchases',
      icon: 'purchases',
    },
    {
      href: '#/notifications',
      ar: 'الإشعارات',
      en: 'Notifications',
      active: r === 'notifications',
      icon: 'notifications',
    },
    {
      href: '#/account/profile',
      ar: 'الملف والأمان',
      en: 'Profile & security',
      active: r === 'account-profile',
      icon: 'profile',
    },
  ];
}

/**
 * Shared role-aware account workspace shell.
 *
 * Sticky sidebar on Desktop (>=1024px), always-visible 1-tap horizontal
 * scrollable pill strip on Tablet & Mobile (<1024px) so 15-18 students never
 * hit a hidden dropdown trap. This shell provides NO <main> landmark itself;
 * inner pages keep their single <main>.
 */
export function AccountWorkspace({
  route,
  children,
}: {
  route: Route;
  children: ReactNode;
}): JSX.Element {
  const { status, user } = useAuth();
  const { lang, t } = useLang();
  const codingEnabled = useCodingIde();
  const ar = lang === 'ar';

  if (route.startsWith('admin') && status !== 'authenticated') {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            {status === 'loading' ? (
              <Loading text={t.loading} />
            ) : (
              <>
                <Notice kind="info">{t.needLogin}</Notice>
                <a
                  href="#/login"
                  className="mt-4 inline-flex min-h-[48px] items-center gap-2 rounded-control bg-primary px-5 py-3 font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
                >
                  <span>{ar ? 'تسجيل الدخول' : 'Log in'}</span>
                  <IconArrowEnd size={17} />
                </a>
              </>
            )}
          </Container>
        </section>
      </main>
    );
  }

  if (status !== 'authenticated' || !user) {
    return <>{children}</>;
  }

  if (user.role === 'ADMIN') return <AdminWorkspace route={route}>{children}</AdminWorkspace>;

  const links = StudentLinks(route).filter((l) => codingEnabled || l.href !== '#/practice');
  const menuLabel = ar ? 'أقسام الحساب' : 'Account sections';
  const sidebarTitle = ar ? 'حسابي وكورساتي' : 'My account and learning';

  return (
    <div className="account-workspace" data-testid="account-workspace">
      <aside className="workspace-sidebar" aria-label={sidebarTitle}>
        <div className="workspace-sidebar__card">
          <p className="workspace-sidebar__title">{sidebarTitle}</p>
          <nav aria-label={menuLabel}>
            <ul>
              {links.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    aria-current={link.active ? 'page' : undefined}
                    className="gap-2.5"
                  >
                    <WorkspaceLinkIcon kind={link.icon} size={17} />
                    <span>{ar ? link.ar : link.en}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </aside>
      <nav
        className="workspace-mobile-menu"
        aria-label={menuLabel}
        data-testid="workspace-section-menu"
      >
        <ul className="workspace-mobile-menu__strip">
          {links.map((link) => (
            <li key={link.href} className="shrink-0">
              <a
                href={link.href}
                aria-current={link.active ? 'page' : undefined}
                className="gap-2"
              >
                <WorkspaceLinkIcon kind={link.icon} size={15} />
                <span>{ar ? link.ar : link.en}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="workspace-content">{children}</div>
    </div>
  );
}
