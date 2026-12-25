/** Upcoming package slots section on the student learning dashboard. */
import { StatusBadge } from '../../../../components/ui/Badge';
import { IconClock, IconPackage } from '../../../../components/ui/Icons';
import { useTranslate } from '../../../../i18n';
import { displayDeadline, localizeTeachingMonth } from '../../../academic/model';
import type { UpcomingPackageSlot } from '../../types/models';
import { SectionHeading } from '../Learning';

export function UpcomingPackageSlotsSection({
  slots,
  lang,
}: {
  slots: UpcomingPackageSlot[];
  lang: 'ar' | 'en';
}): JSX.Element | null {
  const t = useTranslate();
  if (slots.length === 0) return null;

  return (
    <section
      aria-labelledby="upcoming-package-slots-heading"
      data-testid="dashboard-upcoming-package-slots"
    >
      <SectionHeading count={slots.length}>
        <span id="upcoming-package-slots-heading">{t('upcomingPackageSlotsHeading')}</span>
      </SectionHeading>
      <p className="mb-3 text-xs text-muted sm:text-sm">{t('upcomingPackageSlotsHint')}</p>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {slots.map((slot) => {
          const monthLabel =
            localizeTeachingMonth(slot.teachingMonth, lang) ??
            slot.teachingMonth ??
            (lang === 'ar' ? `الشهر ${slot.position}` : `Month ${slot.position}`);
          const metaParts = [
            slot.subject ? (lang === 'ar' ? slot.subject.nameAr : slot.subject.nameEn) : null,
            slot.teacher ? (lang === 'ar' ? slot.teacher.nameAr : slot.teacher.nameEn) : null,
          ].filter(Boolean);

          return (
            <li
              key={`${slot.purchaseId}:${slot.position}`}
              className="flex flex-col gap-2.5 rounded-2xl border border-dashed border-pending-fg/45 bg-surface p-4 text-start"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-bold text-ink">
                  <IconPackage size={13} className="text-primary-strong" />
                  <span>{monthLabel}</span>
                </span>
                <StatusBadge tone="pending">{t('packageSlotComingSoon')}</StatusBadge>
              </div>
              <div>
                <h3 className="text-base font-extrabold text-ink">
                  <a
                    href={`#/package/${encodeURIComponent(slot.packageId)}`}
                    className="text-ink no-underline transition-colors hover:text-primary-strong hover:underline underline-offset-4"
                  >
                    {lang === 'ar' ? slot.packageTitleAr : slot.packageTitleEn}
                  </a>
                </h3>
                {metaParts.length > 0 ? (
                  <p className="mt-0.5 text-xs font-semibold text-muted">
                    {metaParts.join(' · ')}
                  </p>
                ) : null}
              </div>
              <p className="mt-auto inline-flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-xs font-semibold tabular-nums text-muted">
                <IconClock size={13} className="shrink-0" />
                <span>
                  {t('validUntil')}:{' '}
                  <span dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                    {displayDeadline(slot.endsAt, lang)} ({lang === 'ar' ? 'بتوقيت القاهرة' : 'Cairo'})
                  </span>
                </span>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
