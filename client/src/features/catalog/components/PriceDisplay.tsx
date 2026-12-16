import { useLang } from '../../../i18n';
import { IconClock } from '../../../components/ui/Icons';
import { formatEgp } from '../types/models';
import { displayDeadline } from '../../academic/model';

export function PriceDisplay({
  current,
  previous,
  durationDays,
  accessEndsAt,
  accessMode,
}: {
  current: number;
  previous: number | null;
  durationDays: number | null;
  accessEndsAt?: string | null;
  accessMode?: string;
}): JSX.Element {
  const { t, lang } = useLang();
  const formattedCurrent =
    current === 0 ? (lang === 'ar' ? 'مجاني' : 'Free') : formatEgp(current, lang);

  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 tabular-nums">
      <div className="flex flex-wrap items-baseline gap-2">
        <span
          className="text-xl font-extrabold text-ink tabular-nums"
          aria-label={`${t.priceLabel}: ${formattedCurrent}`}
        >
          {formattedCurrent}
        </span>
        {previous !== null ? (
          <s
            className="text-sm font-medium text-muted tabular-nums"
            aria-label={`${t.previousPriceLabel}: ${formatEgp(previous, lang)}`}
          >
            {formatEgp(previous, lang)}
          </s>
        ) : null}
      </div>
      {previous !== null ? (
        <span className="inline-flex items-center rounded-full border border-success-fg/50 bg-success-bg px-2.5 py-0.5 text-xs font-bold text-success-fg">
          {t.offerBadge}
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1 text-xs font-bold text-ink tabular-nums sm:text-sm">
        <IconClock size={14} className="shrink-0 text-muted" />
        <span>
          {accessMode === 'UNTIL_REMOVAL'
            ? lang === 'ar'
              ? 'مفتوح دون تاريخ انتهاء • حتى الحذف النهائي'
              : 'No expiry • until permanent removal'
            : durationDays !== null
              ? `${durationDays} ${t.daysUnit}`
              : accessEndsAt ? (
                <>
                  {t.validUntil}:{' '}
                  <span dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                    {displayDeadline(accessEndsAt, lang)} ({lang === 'ar' ? 'بتوقيت القاهرة' : 'Cairo'})
                  </span>
                </>
              ) : (
                t.planUnavailable
              )}
        </span>
      </span>
    </div>
  );
}
