import type { ReactNode } from 'react';
import { useAuth } from '../../auth';
import { useLang } from '../../i18n';
import {
  getDefaultAdminRoute,
  hasAdminPermission,
  isSuperAdmin,
  type AdminPermission,
} from '../../features/identity/permissions';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';

export interface RequireAdminPermissionProps {
  anyOf?: readonly AdminPermission[];
  superAdminOnly?: boolean;
  children: ReactNode;
}

export function RequireAdminPermission({
  anyOf,
  superAdminOnly = false,
  children,
}: RequireAdminPermissionProps) {
  const { user } = useAuth();
  const { lang, t } = useLang();
  const ar = lang === 'ar';

  const allowed =
    user?.role === 'ADMIN' &&
    (superAdminOnly
      ? isSuperAdmin(user)
      : !anyOf || anyOf.length === 0 || hasAdminPermission(user, anyOf));

  if (allowed) return <>{children}</>;

  const fallbackHref = user?.role === 'ADMIN' ? getDefaultAdminRoute(user) : '#/dashboard';

  return (
    <Card tone="admin" className="mx-auto max-w-[640px]">
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-ink">{t.forbiddenTitle}</h2>
        <Notice kind="error">
          {superAdminOnly
            ? ar
              ? 'هذه الصفحة مخصصة للمسؤول الرئيسي (Super Admin) فقط.'
              : 'This page is restricted to Super Administrators only.'
            : ar
              ? 'لا تملك الصلاحية المطلوبة للوصول إلى هذه الصفحة. تواصل مع المسؤول الرئيسي إذا كنت تحتاج إليها.'
              : 'You do not have the required permission to access this page. Contact a Super Administrator if you need access.'}
        </Notice>
        <div>
          <a href={fallbackHref}>
            <Button variant="secondary" size="sm">
              {ar ? 'العودة إلى القسم المتاح' : 'Go to available section'}
            </Button>
          </a>
        </div>
      </div>
    </Card>
  );
}
