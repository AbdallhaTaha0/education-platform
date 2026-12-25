/** Banner warning students about subscriptions expiring within 5 days. */
import { Button } from '../../../../components/ui/Button';
import { IconAlert, IconClock, IconPackage } from '../../../../components/ui/Icons';
import { useTranslate } from '../../../../i18n';
import { formatArabicDays } from '../../../../utils/arabicPlural';
import type { DashboardSubscription } from '../../types/models';

export function ExpiryWarningBanner({
  active,
  lang,
  renewLabel,
  onRenew,
  onBrowse,
}: {
  active: DashboardSubscription[];
  lang: 'ar' | 'en';
  renewLabel: string;
  onRenew: (courseSlug: string) => void;
  onBrowse: () => void;
}): JSX.Element | null {
  const t = useTranslate();
  const expiringSoon = active
    .map((item) => {
      if (!item.expiresAt) return null;
      const diffMs = new Date(item.expiresAt).getTime() - Date.now();
      const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
      return daysLeft > 0 && daysLeft <= 5 ? { item, daysLeft } : null;
    })
    .filter((x): x is { item: DashboardSubscription; daysLeft: number } => x !== null)
    .sort((a, b) => a.daysLeft - b.daysLeft);

  if (expiringSoon.length === 0) return null;

  return (
    <div
      role="status"
      data-testid="dashboard-expiry-warning"
      className="space-y-3 rounded-2xl border border-pending-fg/55 bg-pending-bg/70 px-4 py-3.5 text-start"
    >
      <div className="flex items-start gap-3">
        <IconAlert size={20} className="mt-0.5 shrink-0 text-pending-fg" />
        <p className="text-xs text-muted sm:text-sm">{t('learningExpiryWarningHint')}</p>
      </div>
      <ul className="space-y-2.5">
        {expiringSoon.map(({ item, daysLeft }) => (
          <li
            key={item.courseId}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-pending-fg/20 pt-2.5 first:border-t-0 first:pt-0"
          >
            <p className="min-w-0 flex-1 text-sm font-extrabold text-ink sm:text-base">
              {t('learningExpiryWarningCourse').replace(
                /\{(course|days)\}/g,
                (_match, token: string) =>
                  token === 'course'
                    ? lang === 'ar'
                      ? item.titleAr
                      : item.titleEn
                    : lang === 'ar'
                      ? formatArabicDays(daysLeft, 'genitive')
                      : `${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => onRenew(item.slug)}>
                <IconClock size={15} />
                <span>{renewLabel}</span>
              </Button>
              <Button size="sm" variant="secondary" onClick={onBrowse}>
                <IconPackage size={15} />
                <span>{lang === 'ar' ? 'الباقات' : 'Packages'}</span>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
