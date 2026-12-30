import { publicHref } from '../../seo/paths';
import { useLang } from '../../i18n';

export interface BreadcrumbItem {
  label: string;
  href?: string;
  className?: string;
}

interface BreadcrumbProps {
  items: ReadonlyArray<BreadcrumbItem>;
  className?: string;
}

/** Accessible, RTL-safe semantic breadcrumb trail shared across detail pages. */
export function Breadcrumb({ items, className = 'mb-2 sm:mb-4' }: BreadcrumbProps): JSX.Element {
  const { lang } = useLang();
  return (
    <nav
      aria-label={lang === 'ar' ? 'مسار الصفحة' : 'Breadcrumb'}
      className={`text-sm text-muted ${className}`.trim()}
    >
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="contents">
              {idx > 0 ? (
                <span aria-hidden="true" className="text-border-strong">
                  /
                </span>
              ) : null}
              {!isLast && item.href ? (
                <a
                  href={publicHref(item.href, lang)}
                  className={`inline-flex min-h-[44px] items-center font-semibold no-underline transition-colors hover:text-primary-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${item.className ?? ''}`.trim()}
                >
                  {item.label}
                </a>
              ) : (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={`min-w-0 truncate font-bold text-ink ${item.className ?? ''}`.trim()}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
