import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n';
import { ThemeProvider } from '../../theme';

const mockState = vi.hoisted(() => ({
  authStatus: 'anonymous' as 'anonymous' | 'authenticated',
  role: 'STUDENT' as 'STUDENT' | 'ADMIN',
  unreadCount: 2,
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    status: mockState.authStatus,
    user:
      mockState.authStatus === 'authenticated'
        ? {
            id: 'user-1',
            email: 'user@example.com',
            phone: '01000000000',
            displayName: 'Test User',
            role: mockState.role,
            createdAt: '2026-01-01T00:00:00.000Z',
          }
        : null,
    logout: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('../../features/notifications/context', () => ({
  useNotifications: () => ({
    state: { unreadCount: mockState.unreadCount, countError: false },
  }),
}));

import * as Icons from './Icons';
import { Card } from './Card';
import { Breadcrumb } from './Breadcrumb';
import { Button, buttonClasses } from './Button';
import { Field, textInputClassName } from './Field';
import { EmptyState, Loading, Notice } from './Notice';
import {
  CourseGridSkeleton,
  LearningDashboardSkeleton,
  NotificationsSkeleton,
  RechargeInstructionsSkeleton,
  WalletRowsSkeleton,
  WalletSkeleton,
} from './Skeletons';
import { ErrorFeedback, SuccessFeedback } from './ErrorFeedback';
import { StatusBadge } from './Dialog';
import { ProgressBar } from './ProgressBar';
import { SectionPanel, SectionTabs } from './SectionTabs';
import { Pagination } from './Pagination';
import { FayqMark, Wordmark } from './Wordmark';
import { Header } from '../layout/Header';
import { Footer } from '../layout/Footer';

function renderWithProviders(
  node: JSX.Element,
  { lang = 'ar', theme = 'dark' }: { lang?: 'ar' | 'en'; theme?: 'dark' | 'light' } = {},
): string {
  return renderToStaticMarkup(
    createElement(
      ThemeProvider,
      {
        initialTheme: theme,
        children: createElement(LanguageProvider, { initialLang: lang, children: node }),
      },
    ),
  );
}

describe('Phase 1 SVG Icon System', () => {
  const iconEntries = Object.entries(Icons).filter(([name]) => name.startsWith('Icon'));

  it('exports all required UI icons with consistent stroke and aria-hidden attributes', () => {
    const required = [
      'IconSun',
      'IconMoon',
      'IconArrowStart',
      'IconArrowEnd',
      'IconChevronDown',
      'IconCheck',
      'IconAlert',
      'IconInfo',
      'IconClock',
      'IconClose',
      'IconSearch',
      'IconFilter',
      'IconBook',
      'IconPlay',
      'IconLock',
      'IconShield',
      'IconWallet',
      'IconReceipt',
      'IconBell',
      'IconUser',
      'IconUsers',
      'IconSettings',
      'IconPackage',
      'IconSpark',
      'IconUpload',
      'IconDownload',
      'IconEdit',
      'IconTrash',
      'IconPlus',
      'IconExternalLink',
      'IconEye',
      'IconEyeOff',
    ];
    for (const name of required) {
      expect(Icons, `missing ${name}`).toHaveProperty(name);
    }

    for (const [name, IconComponent] of iconEntries) {
      const html = renderToStaticMarkup(createElement(IconComponent as React.ComponentType<Icons.IconProps>));
      expect(html, `${name} svg tag`).toContain('<svg');
      expect(html, `${name} stroke-width`).toContain('stroke-width="1.75"');
      expect(html, `${name} stroke-linecap`).toContain('stroke-linecap="round"');
      expect(html, `${name} stroke-linejoin`).toContain('stroke-linejoin="round"');
      expect(html, `${name} aria-hidden`).toContain('aria-hidden="true"');
    }
  });

  it('applies RTL mirror utilities on directional icons', () => {
    expect(renderToStaticMarkup(createElement(Icons.IconArrowStart))).toContain('rtl:rotate-180');
    expect(renderToStaticMarkup(createElement(Icons.IconArrowEnd))).toContain('rtl:rotate-180');
    expect(renderToStaticMarkup(createElement(Icons.IconExternalLink))).toContain('rtl:-scale-x-100');
  });
});

describe('Phase 1 Shared UI Primitives', () => {
  it('renders Card without ghost shadow-rest by default and supports elevated/admin tones', () => {
    const baseHtml = renderToStaticMarkup(createElement(Card, { children: 'Base card' }));
    expect(baseHtml).toContain('border-border bg-surface');
    expect(baseHtml).not.toContain('shadow-rest');

    const adminHtml = renderToStaticMarkup(
      createElement(Card, { tone: 'admin', elevated: true, children: 'Admin card' }),
    );
    expect(adminHtml).toContain('border-admin-border bg-admin-surface');
    expect(adminHtml).toContain('shadow-lift');
  });

  it('renders Button variants, sizes, and disabledReason accessibility attributes', () => {
    const adminBtn = renderWithProviders(
      createElement(Button, { variant: 'admin', size: 'sm', children: 'Approve' }),
    );
    expect(adminBtn).toContain('bg-admin text-admin-ink');
    expect(adminBtn).toContain('min-h-[44px]');

    const ghostBtn = renderWithProviders(
      createElement(Button, {
        variant: 'ghost',
        disabled: true,
        disabledReason: { ar: 'سبب التعطيل', en: 'Disabled reason' },
        children: 'Ghost',
      }),
      { lang: 'en' },
    );
    expect(ghostBtn).toContain('data-disabled-reason="true"');
    expect(ghostBtn).toContain('Disabled reason');
    expect(ghostBtn).toContain('aria-describedby=');
  });

  it('renders Field focus ring, invalid states, hints, and error markup', () => {
    const html = renderToStaticMarkup(
      createElement(Field, {
        id: 'email-field',
        label: 'Email',
        hint: 'Use your registered email',
        error: 'Invalid email',
        startAdornment: createElement(Icons.IconUser, { size: 16 }),
        children: createElement('input', {
          id: 'email-field',
          className: textInputClassName(true),
          'aria-invalid': true,
        }),
      }),
    );
    expect(html).toContain('focus-within:ring-2');
    expect(html).toContain('id="email-field-hint"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('id="email-field-error"');
    expect(html).toContain('border-error-fg');
  });

  it('replaces Unicode glyphs in Notice, ErrorFeedback, and StatusBadge with SVG icons', () => {
    const infoHtml = renderToStaticMarkup(createElement(Notice, { kind: 'info', children: 'Heads up' }));
    const pendingHtml = renderToStaticMarkup(createElement(Notice, { kind: 'pending', children: 'Waiting' }));
    const successHtml = renderToStaticMarkup(
      createElement(Notice, { kind: 'success', inline: true, children: 'Saved' }),
    );
    for (const html of [infoHtml, pendingHtml, successHtml]) {
      expect(html).toContain('<svg');
      expect(html).not.toContain('✓');
      expect(html).not.toContain('…');
    }

    const isolatedError = renderToStaticMarkup(createElement(ErrorFeedback, { children: 'Failed' }));
    const isolatedSuccess = renderToStaticMarkup(createElement(SuccessFeedback, { children: 'Done' }));
    expect(isolatedError).toContain('role="alert"');
    expect(isolatedError).toContain('<svg');
    expect(isolatedSuccess).toContain('role="status"');
    expect(isolatedSuccess).toContain('<svg');

    const badge = renderToStaticMarkup(createElement(StatusBadge, { text: 'Active', tone: 'success' }));
    expect(badge).toContain('<svg');
    expect(badge).toContain('<span>Active</span>');
  });

  it('renders Loading with accessible shimmer skeleton and EmptyState with centered card framing', () => {
    const loadingHtml = renderWithProviders(createElement(Loading, { text: 'Loading content' }));
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('aria-live="polite"');
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain('fayq-skeleton');
    expect(loadingHtml).toContain('data-testid="fayq-wordmark"');

    const emptyHtml = renderWithProviders(createElement(EmptyState, { text: 'No items yet' }));
    expect(emptyHtml).toContain('border-dashed');
    expect(emptyHtml).toContain('text-center');
    expect(emptyHtml).toContain('data-testid="fayq-wordmark"');

    const actionableEmptyHtml = renderWithProviders(
      createElement(EmptyState, {
        title: 'Nothing here',
        text: 'Try browsing courses.',
        action: createElement(Button, { variant: 'secondary', children: 'Browse courses' }),
      }),
    );
    expect(actionableEmptyHtml).toContain('Nothing here');
    expect(actionableEmptyHtml).toContain('Browse courses');

    for (const Skeleton of [
      WalletSkeleton,
      WalletRowsSkeleton,
      RechargeInstructionsSkeleton,
      NotificationsSkeleton,
      LearningDashboardSkeleton,
    ]) {
      const html = renderToStaticMarkup(createElement(Skeleton, { label: 'Loading' }));
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('fayq-skeleton');
    }
  });

  it('renders ProgressBar, SectionTabs, and Pagination with high-contrast tokens and SVG navigation icons', () => {
    const barHtml = renderToStaticMarkup(createElement(ProgressBar, { value: 65, label: 'Progress' }));
    expect(barHtml).toContain('role="progressbar"');
    expect(barHtml).toContain('bg-primary-strong');
    expect(barHtml).toContain('width:65%');

    const tabs = [
      { id: 'one', ar: 'الأول', en: 'First', descriptionAr: 'وصف ١', descriptionEn: 'Desc 1' },
      { id: 'two', ar: 'الثاني', en: 'Second', descriptionAr: 'وصف ٢', descriptionEn: 'Desc 2' },
    ];
    const tabsHtml = renderWithProviders(
      createElement('div', null, [
        createElement(SectionTabs, {
          key: 'tabs',
          tabs,
          value: 'one',
          onChange: vi.fn(),
          prefix: 'demo',
          label: 'Sections',
          compactMobile: true,
        }),
        createElement(SectionPanel, {
          key: 'panel',
          tab: tabs[0]!,
          prefix: 'demo',
          active: true,
          children: 'Panel body',
        }),
      ]),
      { lang: 'en' },
    );
    expect(tabsHtml).toContain('data-testid="demo-tabs"');
    expect(tabsHtml).toContain('aria-selected="true"');
    expect(tabsHtml).toContain('role="tabpanel"');

    const pageHtml = renderWithProviders(
      createElement(Pagination, {
        id: 'courses',
        page: 2,
        pageSize: 10,
        total: 35,
        onPage: vi.fn(),
        onSize: vi.fn(),
      }),
      { lang: 'en' },
    );
    expect(pageHtml).toContain('data-testid="pagination-courses"');
    expect(pageHtml).toContain('tabular-nums');
    expect(pageHtml).toContain('rtl:rotate-180');
  });

  it('renders FayqMark and Wordmark with Cyan + Black/White semantic tokens and zero legacy lime/amber', () => {
    const monogramHtml = renderToStaticMarkup(createElement(FayqMark, { size: 40 }));
    const compactHtml = renderWithProviders(createElement(Wordmark, { variant: 'compact' }), { lang: 'en' });
    const fullHtml = renderWithProviders(createElement(Wordmark, { variant: 'full' }), { lang: 'ar' });

    for (const html of [monogramHtml, compactHtml, fullHtml]) {
      expect(html).toContain('stroke="var(--color-primary-strong)"');
      expect(html).toContain('fill="var(--color-primary)"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).not.toContain('--fayq-lime');
      expect(html).not.toContain('--fayq-amber');
      expect(html).not.toContain('--fayq-forest');
    }

    expect(compactHtml).toContain('data-testid="fayq-wordmark"');
    expect(compactHtml).toContain('FAYQ');
    expect(fullHtml).toContain('اتعلمها. برمجها. اعملها.');
  });
});

describe('Phase 1 Header and Footer Shell', () => {
  beforeEach(() => {
    mockState.authStatus = 'anonymous';
    mockState.role = 'STUDENT';
    mockState.unreadCount = 2;
  });

  it('uses SVG theme icons instead of Unicode symbols and preserves login/dock testids', () => {
    const darkHtml = renderWithProviders(
      createElement(Header, { onSwitch: vi.fn(), route: 'home' }),
      { lang: 'ar', theme: 'dark' },
    );
    expect(darkHtml).not.toContain('☾');
    expect(darkHtml).not.toContain('☀');
    expect(darkHtml).toContain('data-testid="header-login"');
    expect(darkHtml).toContain('data-testid="mobile-dock"');
    expect(darkHtml).not.toContain('site-header--admin');
    expect(darkHtml).not.toContain('header-admin-badge');

    const lightHtml = renderWithProviders(
      createElement(Header, { onSwitch: vi.fn(), route: 'home' }),
      { lang: 'en', theme: 'light' },
    );
    expect(lightHtml).not.toContain('☾');
    expect(lightHtml).not.toContain('☀');
    expect(lightHtml).toContain('<svg');
  });

  it('applies admin accent classes and badge only when an ADMIN is signed in', () => {
    mockState.authStatus = 'authenticated';
    mockState.role = 'STUDENT';
    const studentHtml = renderWithProviders(
      createElement(Header, { onSwitch: vi.fn(), route: 'dashboard' }),
      { lang: 'en' },
    );
    expect(studentHtml).toContain('data-testid="header-logout"');
    expect(studentHtml).not.toContain('site-header--admin');
    expect(studentHtml).not.toContain('mobile-dock--admin');
    expect(studentHtml).not.toContain('header-admin-badge');

    mockState.role = 'ADMIN';
    const adminArHtml = renderWithProviders(
      createElement(Header, { onSwitch: vi.fn(), route: 'admin-summary' }),
      { lang: 'ar' },
    );
    expect(adminArHtml).toContain('site-header--admin');
    expect(adminArHtml).toContain('mobile-dock--admin');
    expect(adminArHtml).toContain('data-testid="header-admin-badge"');
    expect(adminArHtml).toContain('مسؤول فرعي');

    const adminEnHtml = renderWithProviders(
      createElement(Header, { onSwitch: vi.fn(), route: 'admin-summary' }),
      { lang: 'en' },
    );
    expect(adminEnHtml).toContain('Sub-Admin');
  });

  it('renders Footer with preserved bilingual FAYQ identity and navigation links', () => {
    const arFooter = renderWithProviders(createElement(Footer), { lang: 'ar' });
    expect(arFooter).toContain('اتعلمها. برمجها. اعملها.');
    expect(arFooter).toContain('FAYQ');
    expect(arFooter).toContain('/ar/courses');
    expect(arFooter).toContain('/ar/support');
    expect(arFooter).toContain('/ar/terms');
    expect(arFooter).toContain('/ar/privacy');
    expect(arFooter).toContain('/ar/refunds');

    const enFooter = renderWithProviders(createElement(Footer), { lang: 'en' });
    expect(enFooter).toContain('Learn It. Code It. Get It.');
    expect(enFooter).toContain('FAYQ');
    expect(enFooter).toContain('/en/courses');
    expect(enFooter).toContain('/en/support');
  });

  it('exports buttonClasses, Card padding variants, Breadcrumb semantics, and CourseGridSkeleton', () => {
    const primaryLinkCls = buttonClasses({ variant: 'primary', size: 'sm', className: 'w-full' });
    expect(primaryLinkCls).toContain('bg-primary');
    expect(primaryLinkCls).toContain('text-primary-ink');
    expect(primaryLinkCls).toContain('min-h-[44px]');
    expect(primaryLinkCls).toContain('w-full');

    const smCard = renderWithProviders(
      createElement(Card, { padding: 'sm', children: 'Compact' }),
    );
    expect(smCard).toContain('p-3.5 sm:p-4');

    const crumbHtml = renderWithProviders(
      createElement(Breadcrumb, {
        items: [
          { label: 'الرئيسية', href: '#/' },
          { label: 'الدورات', href: '#/courses' },
          { label: 'بايثون' },
        ],
      }),
      { lang: 'ar' },
    );
    expect(crumbHtml).toContain('aria-label="مسار الصفحة"');
    expect(crumbHtml).toContain('<ol');
    expect(crumbHtml).toContain('aria-current="page"');
    expect(crumbHtml).toContain('/ar/courses');

    const skeletonHtml = renderWithProviders(
      createElement(CourseGridSkeleton, { count: 2, label: 'جاري التحميل' }),
    );
    expect(skeletonHtml).toContain('aria-busy="true"');
    expect(skeletonHtml).toContain('fayq-skeleton');
  });
});
