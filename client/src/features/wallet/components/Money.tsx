import { useLang } from '../../../i18n';
import { formatEgp } from '../types/models';

/** Localized integer-EGP amount with guaranteed tabular numeral alignment. Piastres in, formatted string out. */
export function Money({
  piastres,
  className = '',
}: {
  piastres: number;
  className?: string;
}): JSX.Element {
  const { lang } = useLang();
  return (
    <span className={`tabular-nums ${className}`.trim()} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {formatEgp(piastres, lang)}
    </span>
  );
}
