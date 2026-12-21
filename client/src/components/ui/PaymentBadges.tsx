import { useLang } from '../../i18n';

/** Inline SVG trust badges for Paymob-supported Egyptian payment methods. */
export function PaymentBadges({ compact = false }: { compact?: boolean } = {}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const badgeClass = compact
    ? 'inline-flex h-7 items-center justify-center rounded border border-border bg-white px-2 text-[#111827] shadow-sm'
    : 'inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-2.5 text-[#111827] shadow-sm';

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={ar ? 'وسائل الدفع المقبولة' : 'Accepted payment methods'}
    >
      <span className={badgeClass} aria-label="Visa">
        <svg viewBox="0 0 48 16" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <text
            x="24"
            y="13"
            textAnchor="middle"
            fill="#1434CB"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="14"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="0.5"
          >
            VISA
          </text>
        </svg>
      </span>
      <span className={badgeClass} aria-label="Mastercard">
        <svg viewBox="0 0 38 22" className={compact ? 'h-4 w-auto' : 'h-5 w-auto'} aria-hidden="true">
          <circle cx="14" cy="11" r="8" fill="#EB001B" />
          <circle cx="24" cy="11" r="8" fill="#F79E1B" fillOpacity="0.9" />
        </svg>
      </span>
      <span className={badgeClass} aria-label="Meeza">
        <svg viewBox="0 0 56 18" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <circle cx="7" cy="9" r="4" fill="#F26522" />
          <text
            x="33"
            y="13"
            textAnchor="middle"
            fill="#4B2E83"
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="12"
            fontWeight="800"
          >
            meeza
          </text>
        </svg>
      </span>
      <span
        className={`${badgeClass} gap-1.5 text-[11px] font-bold tracking-tight`}
        aria-label={ar ? 'المحافظ الإلكترونية' : 'Mobile Wallets'}
      >
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="2.5" y="4" width="13" height="10" rx="2" />
          <path d="M11.5 9h4" strokeLinecap="round" />
        </svg>
        <span>{ar ? 'المحافظ الإلكترونية' : 'Wallets'}</span>
      </span>
    </div>
  );
}
