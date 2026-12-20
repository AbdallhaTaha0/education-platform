import { IconArrowEnd } from '../../components/ui/Icons';
import { useLang } from '../../i18n';
import type { PackageReceiptItem } from './api';
import { deriveReceiptItemState, displayDeadline, localizeTeachingMonth } from './model';

export function PackageReceiptItems({
  items,
  endsAt,
  lang,
}: {
  items: PackageReceiptItem[];
  endsAt: string;
  lang: 'ar' | 'en';
}): JSX.Element {
  const { t } = useLang();
  const ar = lang === 'ar';
  const endsLabel = `${displayDeadline(endsAt, lang)} (${ar ? 'بتوقيت القاهرة' : 'Cairo'})`;

  return (
    <ul className="my-3 divide-y divide-border/60 rounded-control border border-border/70 bg-field px-3.5 text-sm text-ink">
      {[...items]
        .sort((a, b) => a.position - b.position)
        .map((item) => {
          const state = deriveReceiptItemState(item, endsAt);
          const monthLabel =
            localizeTeachingMonth(item.teachingMonth, lang) ?? item.teachingMonth ?? null;
          const metaLabel = [
            ar ? item.subjectNameAr : item.subjectNameEn,
            ar ? item.teacherNameAr : item.teacherNameEn,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <li key={item.position} className="py-1.5">
              {state === 'FULFILLED' && item.courseId ? (
                <a
                  href={`#/learn/${item.courseId}`}
                  className="flex min-h-[44px] items-center justify-between gap-2 text-sm font-semibold text-ink no-underline transition-colors hover:text-primary-strong"
                >
                  <span className="min-w-0">
                    <span className="block">
                      {(ar ? item.titleAr : item.titleEn) ??
                        monthLabel ??
                        (ar ? `الشهر ${item.position}` : `Month ${item.position}`)}
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-success-fg">
                      {t.packageReceiptActiveUntil.replace('{endsAt}', endsLabel)}
                    </span>
                  </span>
                  <IconArrowEnd size={15} className="shrink-0 text-primary-strong" />
                </a>
              ) : (
                <div
                  className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 py-1"
                  aria-disabled="true"
                >
                  <div className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">
                      {monthLabel ?? (ar ? `الشهر ${item.position}` : `Month ${item.position}`)}
                      {metaLabel ? <span className="font-normal text-muted"> · {metaLabel}</span> : null}
                    </span>
                    {state === 'PENDING' ? (
                      <span className="mt-0.5 block text-xs font-medium text-muted">
                        {t.packageReceiptUnlocksHint.replace('{endsAt}', endsLabel)}
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      state === 'PENDING'
                        ? 'border-pending-fg/35 bg-pending-bg text-pending-fg'
                        : 'border-border-strong bg-elevated text-muted'
                    }`}
                  >
                    {state === 'PENDING'
                      ? t.packageSlotComingSoon
                      : t.packageSlotExpired}
                  </span>
                </div>
              )}
            </li>
          );
        })}
    </ul>
  );
}
