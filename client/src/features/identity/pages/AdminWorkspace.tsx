import { useState, type ReactNode } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import type { Route } from '../../../routes';
import { useCodingIde } from '../../../features';
import { FayqSelect } from '../../../components/ui/FayqSelect';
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

const groups = [
  {
    id: 'overview',
    ar: 'نظرة عامة',
    en: 'Overview',
    descriptionAr: 'أرقام المنصة والمهام اللي محتاجة متابعة وتحليلات الإيرادات.',
    descriptionEn: 'Platform totals, pending tasks, and revenue analytics.',
    links: [
      { href: '#/admin/summary', ar: 'ملخص المنصة', en: 'Platform summary', routes: ['admin-summary', 'account'] },
      { href: '#/admin/analytics', ar: 'تحليلات الإيرادات', en: 'Revenue & analytics', routes: ['admin-analytics'] },
    ],
  },
  {
    id: 'content',
    ar: 'الكورسات والباقات',
    en: 'Courses & packages',
    descriptionAr: 'عدّل بيانات الكورسات والدروس والاختبارات والأسعار، ونظّم الباقات والنشر.',
    descriptionEn: 'Edit course details, lessons, assessments and prices; manage packages and publishing.',
    links: [
      { href: '#/admin/catalog', ar: 'إدارة الكورسات', en: 'Manage courses', routes: ['admin-catalog', 'admin-course'] },
      { href: '#/admin/reviews', ar: 'واجبات بانتظار المراجعة', en: 'Pending homework', routes: ['admin-reviews'] },
      { href: '#/admin/packages', ar: 'إدارة الباقات', en: 'Manage packages', routes: ['admin-packages'] },
    ],
  },
  {
    id: 'students',
    ar: 'الطلاب والتدريب',
    en: 'Students & practice',
    descriptionAr: 'راجع بيانات الطلاب واشتراكاتهم وأرسل إعلانات جماعية وتابع التدريب.',
    descriptionEn: 'Review student details, subscriptions, bulk announcements, and practice limits.',
    links: [
      { href: '#/admin/students', ar: 'بيانات الطلاب', en: 'Student details', routes: ['admin-students'] },
      { href: '#/admin/announcements', ar: 'إعلان جماعي للطلاب', en: 'Bulk announcements', routes: ['admin-announcements'] },
      { href: '#/admin/practice', ar: 'حدود تشغيل IDE', en: 'IDE Run limits', routes: ['admin-practice'] },
    ],
  },
  {
    id: 'payments',
    ar: 'الشحن والتحويلات',
    en: 'Recharge & payments',
    descriptionAr: 'راجع صور الإيصالات، واعتمد الشحن، وأدر كوبونات الخصم وطرق الدفع.',
    descriptionEn: 'Review transfer receipts, approve recharges, and manage promo coupons and payment channels.',
    links: [
      { href: '#/admin/recharge', ar: 'الشحن وطرق الدفع', en: 'Recharge & payments', routes: ['admin-recharge'] },
      { href: '#/admin/coupons', ar: 'كوبونات الخصم', en: 'Promo coupons', routes: ['admin-coupons'] },
    ],
  },
  {
    id: 'settings',
    ar: 'إعدادات المنصة',
    en: 'Platform settings',
    descriptionAr: 'عدّل بيانات الدعم، راجع السياسات، وتابع سجل العمليات وحسابات الإدارة.',
    descriptionEn: 'Edit support contacts, review policies, audit admin actions, and create administrators.',
    links: [
      { href: '#/admin/support', ar: 'تعديل بيانات الدعم', en: 'Edit support contacts', routes: ['admin-support'] },
      { href: '#/admin/policies', ar: 'مسودات السياسات', en: 'Policy drafts', routes: ['admin-policies'] },
      { href: '#/admin/audit', ar: 'سجل العمليات', en: 'Audit log', routes: ['admin-audit'] },
      { href: '#/admin', ar: 'إضافة مسؤول', en: 'Create administrator', routes: ['admin'] },
    ],
  },
  {
    id: 'personal',
    ar: 'حسابي والإشعارات',
    en: 'My account & inbox',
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
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const codingEnabled = useCodingIde();
  const confirmLeave = useConfirmNavigation();

  async function signOut(): Promise<void> {
    if (signingOut || !confirmLeave()) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }
  const visibleGroups = groups.map((group) => ({
    ...group,
    ...(group.id === 'students' && !codingEnabled
      ? {
          ar: 'الطلاب',
          en: 'Students',
          descriptionAr: 'راجع بيانات الطلاب والاشتراكات.',
          descriptionEn: 'Review student details and subscriptions.',
        }
      : {}),
    links: group.links.filter((link) => codingEnabled || link.href !== '#/admin/practice'),
  }));
  const current =
    visibleGroups.find((group) => group.links.some((link) => link.routes.includes(route))) ??
    visibleGroups[0];
  const compact = route === 'admin-course';

  return (
    <div className="mx-auto w-full max-w-[1360px] px-4 pb-6 sm:px-6" data-testid="admin-workspace">
      <header className="mt-4 rounded-2xl border border-admin-border bg-admin-surface p-3.5 text-start sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconShield size={18} />
            </span>
            <p className="text-base font-extrabold text-ink sm:text-lg">
              {ar ? 'لوحة الإدارة' : 'Admin dashboard'}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="md:hidden"
            data-testid="admin-logout-mobile"
            disabled={signingOut}
            onClick={() => void signOut()}
          >
            {signingOut ? t.loading : t.logout}
          </Button>
          {!compact ? (
            <p className="hidden truncate text-xs text-muted md:block sm:text-sm">
              {ar ? current.descriptionAr : current.descriptionEn}
            </p>
          ) : null}
        </div>

        <div className="mt-3 block text-xs font-bold text-muted sm:hidden">
          <label htmlFor="admin-mobile-destination" className="mb-1.5 block">
            {ar ? 'الانتقال إلى' : 'Go to'}
          </label>
          <FayqSelect
            id="admin-mobile-destination"
            ariaLabel={ar ? 'الانتقال إلى' : 'Go to'}
            value={(current.links.find((link) => link.routes.includes(route)) ?? current.links[0]).href}
            onChange={(nextHash) => {
              if (confirmLeave()) window.location.hash = nextHash;
            }}
            options={visibleGroups.flatMap((group) =>
              group.links.map((link) => ({
                value: link.href,
                label: `${ar ? group.ar : group.en} — ${ar ? link.ar : link.en}`,
              })),
            )}
          />
        </div>

        <nav
          aria-label={ar ? 'تبويبات لوحة الإدارة' : 'Admin dashboard tabs'}
          className="mt-3.5 hidden gap-1.5 rounded-xl border border-admin-border/60 bg-field p-1.5 sm:grid sm:grid-cols-3 lg:grid-cols-6"
          data-testid="admin-dashboard-tabs"
        >
          {visibleGroups.map((group) => {
            const active = group.id === current.id;
            return (
              <a
                key={group.id}
                href={group.links[0].href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2.5 py-1.5 text-center text-xs font-bold no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus sm:text-sm ${
                  active
                    ? 'bg-admin text-admin-ink'
                    : 'text-muted hover:bg-elevated hover:text-ink'
                }`}
              >
                <GroupIcon id={group.id} />
                <span className="truncate">{ar ? group.ar : group.en}</span>
              </a>
            );
          })}
        </nav>

        <nav
          aria-label={ar ? 'أقسام لوحة الإدارة' : 'Management sections'}
          className="mt-3 hidden flex-wrap items-center gap-2 sm:flex"
          data-testid="admin-section-links"
        >
          {current.links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              aria-current={link.routes.includes(route) ? 'page' : undefined}
              className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-field/60 px-3.5 py-1.5 text-xs font-bold text-muted no-underline transition-colors hover:border-border-strong hover:text-ink aria-[current=page]:border-admin/60 aria-[current=page]:bg-admin-selected aria-[current=page]:text-admin focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus sm:text-sm"
            >
              {ar ? link.ar : link.en}
            </a>
          ))}
        </nav>
      </header>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
