import { useEffect, useState, type ReactNode } from 'react';
import {
  buildAdminAccessEntryUrl,
  isAdminAccessRequired,
  subscribeAdminAccessRequired,
  useAuth,
} from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import type { Route } from '../../../routes';
import { useCodingIde } from '../../../features';
import { hasAdminPermission, isSuperAdmin, type AdminPermission } from '../permissions';
import { useConfirmNavigation } from '../../../components/ui/UnsavedChanges';
import {
  IconCourses,
  IconHome,
  IconSettings,
  IconShield,
  IconUser,
  IconUsers,
  IconWallet,
} from '../../../components/ui/Icons';

interface AdminNavLink {
  href: string;
  ar: string;
  en: string;
  routes: string[];
  superAdminOnly?: boolean;
  anyOf?: readonly AdminPermission[];
}

interface AdminNavGroup {
  id: string;
  ar: string;
  en: string;
  shortAr: string;
  shortEn: string;
  descriptionAr: string;
  descriptionEn: string;
  links: AdminNavLink[];
}

const groups: AdminNavGroup[] = [
  {
    id: 'overview',
    ar: 'نظرة عامة',
    en: 'Overview',
    shortAr: 'نظرة عامة',
    shortEn: 'Overview',
    descriptionAr: 'أرقام المنصة والمهام اللي محتاجة متابعة وتحليلات الإيرادات.',
    descriptionEn: 'Platform totals, pending tasks, and revenue analytics.',
    links: [
      { href: '#/admin/summary', ar: 'ملخص المنصة', en: 'Platform summary', routes: ['admin-summary', 'account'], anyOf: ['dashboard.view'] },
      { href: '#/admin/analytics', ar: 'التحليلات والرادارات', en: 'Analytics & radars', routes: ['admin-analytics'], anyOf: ['analytics.view'] },
      { href: '#/admin/analytics?tab=security', ar: 'الأمان ومشاركة الحسابات', en: 'Security radar', routes: ['admin-analytics'], anyOf: ['security.manage'] },
    ],
  },
  {
    id: 'content',
    ar: 'الكورسات والباقات',
    en: 'Courses & packages',
    shortAr: 'الكورسات',
    shortEn: 'Courses',
    descriptionAr: 'عدّل بيانات الكورسات والدروس والاختبارات والأسعار، ونظّم الباقات والنشر.',
    descriptionEn: 'Edit course details, lessons, assessments and prices; manage packages and publishing.',
    links: [
      { href: '#/admin/catalog', ar: 'إدارة الكورسات', en: 'Manage courses', routes: ['admin-catalog', 'admin-course'], anyOf: ['courses.manage', 'courses.publish_delete'] },
      { href: '#/admin/exams', ar: 'الامتحانات الشاملة', en: 'Comprehensive exams', routes: ['admin-exams'], anyOf: ['exams.manage', 'grading.review'] },
      { href: '#/admin/reviews', ar: 'واجبات بانتظار المراجعة', en: 'Pending homework', routes: ['admin-reviews'], anyOf: ['grading.review'] },
      { href: '#/admin/packages', ar: 'إدارة الباقات', en: 'Manage packages', routes: ['admin-packages'], anyOf: ['packages.manage'] },
    ],
  },
  {
    id: 'students',
    ar: 'الطلاب والتدريب',
    en: 'Students & practice',
    shortAr: 'الطلاب',
    shortEn: 'Students',
    descriptionAr: 'راجع بيانات الطلاب واشتراكاتهم وأرسل إعلانات جماعية وتابع التدريب.',
    descriptionEn: 'Review student details, subscriptions, bulk announcements, and practice limits.',
    links: [
      { href: '#/admin/students', ar: 'بيانات الطلاب', en: 'Student details', routes: ['admin-students'], anyOf: ['students.view', 'students.manage', 'students.enrollments', 'parent_reports.manage'] },
      { href: '#/admin/announcements', ar: 'إعلان جماعي للطلاب', en: 'Bulk announcements', routes: ['admin-announcements'], anyOf: ['announcements.send'] },
      { href: '#/admin/practice', ar: 'حدود تشغيل IDE', en: 'IDE Run limits', routes: ['admin-practice'], anyOf: ['students.manage'] },
    ],
  },
  {
    id: 'payments',
    ar: 'الشحن والتحويلات',
    en: 'Recharge & payments',
    shortAr: 'الشحن',
    shortEn: 'Recharge',
    descriptionAr: 'راجع صور الإيصالات، واعتمد الشحن، وأدر كوبونات الخصم وطرق الدفع.',
    descriptionEn: 'Review transfer receipts, approve recharges, and manage promo coupons and payment channels.',
    links: [
      { href: '#/admin/recharge', ar: 'الشحن وطرق الدفع', en: 'Recharge & payments', routes: ['admin-recharge'], anyOf: ['recharge.review'] },
      { href: '#/admin/coupons', ar: 'كوبونات الخصم', en: 'Promo coupons', routes: ['admin-coupons'], anyOf: ['coupons.manage'] },
    ],
  },
  {
    id: 'settings',
    ar: 'إعدادات المنصة',
    en: 'Platform settings',
    shortAr: 'الإعدادات',
    shortEn: 'Settings',
    descriptionAr: 'عدّل بيانات الدعم، راجع السياسات، وتابع سجل العمليات وفريق الإدارة.',
    descriptionEn: 'Edit support contacts, review policies, audit admin actions, and manage the admin team.',
    links: [
      { href: '#/admin/support', ar: 'تعديل بيانات الدعم', en: 'Edit support contacts', routes: ['admin-support'], anyOf: ['support.manage'] },
      { href: '#/admin/policies', ar: 'مسودات السياسات', en: 'Policy drafts', routes: ['admin-policies'], anyOf: ['support.manage'] },
      { href: '#/admin/audit', ar: 'سجل العمليات', en: 'Audit log', routes: ['admin-audit'], superAdminOnly: true },
      { href: '#/admin', ar: 'فريق الإدارة والصلاحيات', en: 'Admin team & roles', routes: ['admin'], superAdminOnly: true },
    ],
  },
  {
    id: 'personal',
    ar: 'حسابي والإشعارات',
    en: 'My account & inbox',
    shortAr: 'حسابي',
    shortEn: 'Account',
    descriptionAr: 'عدّل بيانات حسابك وكلمة المرور وتابع إشعارات الإدارة.',
    descriptionEn: 'Edit your profile and password, and review your administrator notifications.',
    links: [
      { href: '#/account/profile', ar: 'الملف وكلمة المرور', en: 'Profile & password', routes: ['account-profile'] },
      { href: '#/notifications', ar: 'صندوق الإشعارات', en: 'Notification inbox', routes: ['notifications'] },
    ],
  },
];

function GroupIcon({ id }: { id: string }): JSX.Element {
  switch (id) {
    case 'overview':
      return <IconHome size={16} />;
    case 'content':
      return <IconCourses size={16} />;
    case 'students':
      return <IconUsers size={16} />;
    case 'payments':
      return <IconWallet size={16} />;
    case 'settings':
      return <IconSettings size={16} />;
    default:
      return <IconUser size={16} />;
  }
}

export function AdminWorkspace({
  route,
  children,
}: {
  route: Route;
  children: ReactNode;
}): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const { logout, user } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [accessRequired, setAccessRequired] = useState<boolean>(() => isAdminAccessRequired());
  const [currentHash, setCurrentHash] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash || '' : '',
  );
  const codingEnabled = useCodingIde();
  const confirmLeave = useConfirmNavigation();

  useEffect(() => {
    setAccessRequired(isAdminAccessRequired());
    return subscribeAdminAccessRequired(() => setAccessRequired(isAdminAccessRequired()));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHash = () => setCurrentHash(window.location.hash || '');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const isSecuritySubtab =
    route === 'admin-analytics' &&
    (/[?&](?:tab|focus)=security(?:&|$)/i.test(currentHash) ||
      /[?&]anomalyStudent=[0-9a-f-]{36}(?:&|$)/i.test(currentHash));

  async function signOut(): Promise<void> {
    if (signingOut || !(await confirmLeave())) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      ...(group.id === 'students' && !codingEnabled
        ? {
            ar: 'الطلاب',
            en: 'Students',
            descriptionAr: 'راجع بيانات الطلاب والاشتراكات.',
            descriptionEn: 'Review student details and subscriptions.',
          }
        : {}),
      links: group.links.filter((link) => {
        if (!codingEnabled && link.href === '#/admin/practice') return false;
        if (link.superAdminOnly) return isSuperAdmin(user);
        if (link.anyOf && link.anyOf.length > 0) return hasAdminPermission(user, link.anyOf);
        return true;
      }),
    }))
    .filter((group) => group.links.length > 0);
  const current =
    visibleGroups.find((group) => group.links.some((link) => link.routes.includes(route))) ??
    visibleGroups[0];

  return (
    <div className="mx-auto w-full max-w-[1360px] px-4 pb-6 sm:px-6" data-testid="admin-workspace">
      <header className="mt-4 rounded-2xl border border-admin-border bg-admin-surface p-3.5 text-start sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:hidden">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconShield size={18} />
            </span>
            <p className="text-base font-extrabold text-ink">
              {ar ? 'لوحة الإدارة' : 'Admin dashboard'}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            data-testid="admin-logout-mobile"
            disabled={signingOut}
            onClick={() => void signOut()}
          >
            {signingOut ? t.loading : t.logout}
          </Button>
        </div>

        <nav
          aria-label={ar ? 'تبويبات لوحة الإدارة' : 'Admin dashboard tabs'}
          className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-admin-border/60 bg-field p-1.5 sm:mt-0 sm:grid-cols-3 lg:grid-cols-6"
          data-testid="admin-dashboard-tabs"
        >
          {visibleGroups.map((group) => {
            const active = group.id === current.id;
            return (
              <a
                key={group.id}
                href={group.links[0].href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center text-xs font-bold no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus sm:gap-2 sm:px-2.5 sm:text-sm ${
                  active
                    ? 'bg-admin text-admin-ink'
                    : 'text-muted hover:bg-elevated hover:text-ink'
                }`}
              >
                <GroupIcon id={group.id} />
                <span className="sm:hidden">{ar ? group.shortAr : group.shortEn}</span>
                <span className="hidden truncate sm:inline">{ar ? group.ar : group.en}</span>
              </a>
            );
          })}
        </nav>

        <nav
          aria-label={ar ? 'أقسام لوحة الإدارة' : 'Management sections'}
          className="mt-2.5 flex flex-wrap items-center gap-2 sm:mt-3"
          data-testid="admin-section-links"
        >
          {current.links.map((link) => {
            const isActive =
              link.href === '#/admin/analytics?tab=security'
                ? isSecuritySubtab
                : link.href === '#/admin/analytics'
                  ? route === 'admin-analytics' && !isSecuritySubtab
                  : link.routes.includes(route);
            return (
              <a
                key={link.href}
                href={link.href}
                aria-current={isActive ? 'page' : undefined}
                className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-field/60 px-3.5 py-1.5 text-xs font-bold text-muted no-underline transition-colors hover:border-border-strong hover:text-ink aria-[current=page]:border-admin/60 aria-[current=page]:bg-admin-selected aria-[current=page]:text-admin focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus sm:text-sm"
              >
                {ar ? link.ar : link.en}
              </a>
            );
          })}
        </nav>
      </header>
      {accessRequired ? (
        <div
          role="alert"
          data-testid="admin-cloudflare-access-banner"
          className="mt-4 flex flex-col gap-3 rounded-2xl border border-pending-fg/70 bg-pending-bg p-4 text-start text-pending-fg sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm font-extrabold sm:text-base">
              {ar
                ? 'يلزم تأكيد دخول الإدارة عبر Cloudflare Access'
                : 'Cloudflare Access verification required'}
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed sm:text-sm">
              {ar
                ? 'انتهت جلسة الحماية على الخادم أو لم يتم تأكيدها في هذا المتصفح. اضغط للتحقق ثم العودة تلقائيًا إلى نفس الصفحة.'
                : 'Your Cloudflare Access admin session is missing or expired in this browser. Verify now to return directly to this page.'}
            </p>
          </div>
          <a
            href={buildAdminAccessEntryUrl(lang)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-admin px-4 py-2 text-center text-xs font-extrabold text-admin-ink no-underline transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus sm:text-sm"
          >
            {ar
              ? 'تأكيد دخول الإدارة (Cloudflare Access)'
              : 'Verify Admin Access (Cloudflare)'}
          </a>
        </div>
      ) : null}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
