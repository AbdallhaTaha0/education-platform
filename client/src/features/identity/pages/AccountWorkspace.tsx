import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  IconCheck,
  IconChevronDown,
  IconClose,
  IconReceipt,
  IconShield,
  IconSpark,
  IconUser,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';

type LinkIcon = 'account' | 'learning' | 'ide' | 'wallet' | 'purchases' | 'notifications' | 'profile';

interface WorkspaceLink {
  href: string;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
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
    {
      href: '#/account',
      ar: 'حسابي',
      en: 'My account',
      hintAr: 'ملخص الحساب',
      hintEn: 'Account summary',
      active: r === 'account',
      icon: 'account',
    },
    {
      href: '#/dashboard',
      ar: 'دوراتي',
      en: 'My learning',
      hintAr: 'الدروس والتقدّم',
      hintEn: 'Lessons & progress',
      active: r === 'dashboard' || r === 'learn',
      icon: 'learning',
    },
    {
      href: '#/practice',
      ar: 'IDE',
      en: 'IDE',
      hintAr: 'محرر الكود',
      hintEn: 'Code playground',
      active: r === 'practice' || r === 'assessment',
      icon: 'ide',
    },
    {
      href: '#/wallet',
      ar: 'المحفظة',
      en: 'Wallet',
      hintAr: 'الرصيد والشحن',
      hintEn: 'Balance & recharge',
      active: r === 'wallet' || r === 'wallet-recharge',
      icon: 'wallet',
    },
    {
      href: '#/purchases',
      ar: 'مشترياتي',
      en: 'My purchases',
      hintAr: 'الفواتير والطلبات',
      hintEn: 'Invoices & orders',
      active: r === 'purchases',
      icon: 'purchases',
    },
    {
      href: '#/notifications',
      ar: 'الإشعارات',
      en: 'Notifications',
      hintAr: 'التنبيهات',
      hintEn: 'Updates & alerts',
      active: r === 'notifications',
      icon: 'notifications',
    },
    {
      href: '#/account/profile',
      ar: 'الملف والأمان',
      en: 'Profile & security',
      hintAr: 'البيانات وكلمة المرور',
      hintEn: 'Details & password',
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
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSheetOpen(false);
  }, [route]);

  useModalKeyboard(sheetOpen, () => setSheetOpen(false), sheetRef);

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

  if (route.startsWith('admin')) {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Notice kind="error">{t.forbiddenBody}</Notice>
            <a
              href="#/dashboard"
              className="mt-4 inline-flex min-h-[48px] items-center gap-2 rounded-control bg-primary px-5 py-3 font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
            >
              <span>{ar ? 'العودة إلى لوحة الطالب' : 'Back to student dashboard'}</span>
              <IconArrowEnd size={17} />
            </a>
          </Container>
        </section>
      </main>
    );
  }

  const links = StudentLinks(route).filter((l) => codingEnabled || l.href !== '#/practice');
  const activeLink = links.find((l) => l.active) ?? links[0];
  const menuLabel = ar ? 'أقسام الحساب' : 'Account sections';
  const sidebarTitle = ar ? 'حسابي ودوراتي' : 'My account and learning';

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
        <button
          type="button"
          aria-expanded={sheetOpen}
          aria-controls="workspace-section-sheet"
          data-testid="workspace-section-trigger"
          onClick={() => setSheetOpen(true)}
          className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-start transition-colors hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-primary/15 text-primary-strong">
              <WorkspaceLinkIcon kind={activeLink.icon} size={17} />
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-muted">
                {ar ? 'القسم الحالي' : 'Current section'}
              </span>
              <span className="block truncate text-sm font-extrabold text-ink">
                {ar ? activeLink.ar : activeLink.en}
              </span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-control border border-border bg-elevated px-2.5 py-1.5 text-xs font-bold text-primary-strong">
            <span>{ar ? 'تبديل القسم' : 'Switch'}</span>
            <IconChevronDown size={15} />
          </span>
        </button>

        {sheetOpen ? (
          <>
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]"
              aria-hidden="true"
              onClick={() => setSheetOpen(false)}
            />
            <div
              ref={sheetRef}
              tabIndex={-1}
              id="workspace-section-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={menuLabel}
              data-testid="workspace-section-sheet"
              className="fixed inset-x-0 bottom-0 z-[51] rounded-t-2xl border-t border-border bg-surface p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <p className="text-sm font-extrabold text-ink">
                  {ar ? 'انتقل إلى قسم' : 'Switch section'}
                </p>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label={ar ? 'إغلاق' : 'Close'}
                  className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-control text-xs font-bold text-muted hover:bg-interactive hover:text-ink"
                >
                  <IconClose size={18} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {links.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    aria-current={link.active ? 'page' : undefined}
                    onClick={() => setSheetOpen(false)}
                    className={`flex min-h-[56px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-start no-underline transition-colors ${
                      link.active
                        ? 'border-2 border-primary-strong bg-selected text-ink'
                        : 'border-border bg-elevated text-ink hover:border-border-strong'
                    }`}
                  >
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
                        link.active ? 'bg-primary text-primary-ink' : 'bg-surface text-muted'
                      }`}
                    >
                      <WorkspaceLinkIcon kind={link.icon} size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-xs font-extrabold text-ink">
                        <span className="truncate">{ar ? link.ar : link.en}</span>
                        {link.active ? <IconCheck size={14} className="text-primary-strong" /> : null}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {ar ? link.hintAr : link.hintEn}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </nav>
      <div className="workspace-content">{children}</div>
    </div>
  );
}
