import type { ReactNode } from 'react';
import { SOCIAL_ACCOUNTS, type SocialPlatformId } from '../../brand';
import { useLang } from '../../i18n';
import { IconExternalLink } from './Icons';

function BrandGlyphSvg({ size = 18, children }: { size?: number; children: ReactNode }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

function SocialGlyph({ id, size = 18 }: { id: SocialPlatformId; size?: number }): JSX.Element {
  switch (id) {
    case 'youtube':
      return (
        <BrandGlyphSvg size={size}>
          <path
            fill="#FFFFFF"
            d="M21.8 8.001a2.75 2.75 0 0 0-1.936-1.948C18.155 5.6 12 5.6 12 5.6s-6.155 0-7.864.453A2.75 2.75 0 0 0 2.2 8.001C1.75 9.72 1.75 12 1.75 12s0 2.28.45 3.999a2.75 2.75 0 0 0 1.936 1.948C5.845 18.4 12 18.4 12 18.4s6.155 0 7.864-.453a2.75 2.75 0 0 0 1.936-1.948c.45-1.719.45-3.999.45-3.999s0-2.28-.45-3.999ZM9.9 14.85v-5.7L14.95 12 9.9 14.85Z"
          />
        </BrandGlyphSvg>
      );
    case 'instagram':
      return (
        <BrandGlyphSvg size={size}>
          <path
            fill="#FFFFFF"
            d="M12 5.4c2.15 0 2.404.008 3.253.047.785.036 1.211.167 1.495.277.376.146.644.321.926.602.281.282.456.55.602.926.11.284.241.71.277 1.495.039.849.047 1.103.047 3.253s-.008 2.404-.047 3.253c-.036.785-.167 1.211-.277 1.495a2.49 2.49 0 0 1-.602.926 2.49 2.49 0 0 1-.926.602c-.284.11-.71.241-1.495.277-.849.039-1.103.047-3.253.047s-2.404-.008-3.253-.047c-.785-.036-1.211-.167-1.495-.277a2.49 2.49 0 0 1-.926-.602 2.49 2.49 0 0 1-.602-.926c-.11-.284-.241-.71-.277-1.495C5.408 14.404 5.4 14.15 5.4 12s.008-2.404.047-3.253c.036-.785.167-1.211.277-1.495.146-.376.321-.644.602-.926.282-.281.55-.456.926-.602.284-.11.71-.241 1.495-.277.849-.039 1.103-.047 3.253-.047M12 3.7c-2.254 0-2.537.01-3.422.05-.884.04-1.487.18-2.015.386a4.06 4.06 0 0 0-1.472.959 4.06 4.06 0 0 0-.959 1.472c-.205.528-.346 1.131-.386 2.015-.04.885-.05 1.168-.05 3.422s.01 2.537.05 3.422c.04.884.18 1.487.386 2.015.211.545.494 1.008.959 1.472a4.06 4.06 0 0 0 1.472.959c.528.205 1.131.346 2.015.386.885.04 1.168.05 3.422.05s2.537-.01 3.422-.05c.884-.04 1.487-.18 2.015-.386a4.06 4.06 0 0 0 1.472-.959 4.06 4.06 0 0 0 .959-1.472c.205-.528.346-1.131.386-2.015.04-.885.05-1.168.05-3.422s-.01-2.537-.05-3.422c-.04-.884-.18-1.487-.386-2.015a4.06 4.06 0 0 0-.959-1.472 4.06 4.06 0 0 0-1.472-.959c-.528-.205-1.131-.346-2.015-.386C14.537 3.71 14.254 3.7 12 3.7Zm0 4.04a4.26 4.26 0 1 0 0 8.52 4.26 4.26 0 0 0 0-8.52Zm0 7.026a2.766 2.766 0 1 1 0-5.532 2.766 2.766 0 0 1 0 5.532Zm5.426-7.194a.996.996 0 1 1-1.992 0 .996.996 0 0 1 1.992 0Z"
          />
        </BrandGlyphSvg>
      );
    case 'facebook':
      return (
        <BrandGlyphSvg size={size}>
          <path
            fill="#FFFFFF"
            d="M15.12 13.35l.47-3.06h-2.94V8.31c0-.84.41-1.65 1.73-1.65h1.34V4.05s-1.21-.21-2.37-.21c-2.42 0-4 1.47-4 4.12v2.33H6.66v3.06h2.69V21h3.3v-7.65h2.47Z"
          />
        </BrandGlyphSvg>
      );
    case 'tiktok':
      return (
        <BrandGlyphSvg size={size}>
          <path
            fill="#25F4EE"
            d="M18.35 6.86a4.1 4.1 0 0 1-3.2-3.61V2.9h-2.93v11.6a2.45 2.45 0 0 1-4.41 1.48 2.45 2.45 0 0 1 1.96-3.94c.25 0 .5.04.74.11V9.18a5.8 5.8 0 0 0-.85-.04 5.38 5.38 0 0 0-3.71 9.1 5.38 5.38 0 0 0 9.22-3.76v-5.94a6.93 6.93 0 0 0 4.05 1.29V6.94c-.3 0-.59-.03-.87-.08Z"
          />
          <path
            fill="#FE2C55"
            d="M19.55 8.06a4.1 4.1 0 0 1-3.2-3.61V4.1h-2.93v11.6a2.45 2.45 0 0 1-4.41 1.48 2.45 2.45 0 0 1 1.96-3.94c.25 0 .5.04.74.11v-2.97a5.8 5.8 0 0 0-.85-.04 5.38 5.38 0 0 0-3.71 9.1 5.38 5.38 0 0 0 9.22-3.76v-5.94a6.93 6.93 0 0 0 4.05 1.29V8.14c-.3 0-.59-.03-.87-.08Z"
          />
          <path
            fill="#FFFFFF"
            d="M18.95 7.46a4.1 4.1 0 0 1-3.2-3.61V3.5h-2.93v11.6a2.45 2.45 0 0 1-4.41 1.48 2.45 2.45 0 0 1 1.96-3.94c.25 0 .5.04.74.11V9.78a5.8 5.8 0 0 0-.85-.04 5.38 5.38 0 0 0-3.71 9.1 5.38 5.38 0 0 0 9.22-3.76v-5.94a6.93 6.93 0 0 0 4.05 1.29V7.54c-.3 0-.59-.03-.87-.08Z"
          />
        </BrandGlyphSvg>
      );
  }
}

export interface SocialLinksProps {
  /** Compact 44x44 icon buttons for Footer & About, or labeled 2-column cards for Support. */
  variant?: 'icons' | 'cards';
  /** Optional subtle label above the compact icon row. */
  showLabel?: boolean;
  className?: string;
}

export function SocialLinks({
  variant = 'icons',
  showLabel = false,
  className = '',
}: SocialLinksProps): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';

  if (variant === 'cards') {
    return (
      <ul
        className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${className}`.trim()}
        aria-label={ar ? 'حسابات FAYQ الرسمية على منصات التواصل' : 'Official FAYQ social media accounts'}
        data-testid="social-links-cards"
      >
        {SOCIAL_ACCOUNTS.map((account) => {
          const name = ar ? account.nameAr : account.nameEn;
          return (
            <li key={account.id}>
              <a
                href={account.href}
                target="_blank"
                rel="noopener noreferrer"
                className="fayq-social-link group flex min-h-[60px] items-center justify-between gap-3 rounded-xl border border-border-strong/70 bg-field px-4 py-3 text-start no-underline"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    className={`fayq-social-plate fayq-social-plate--${account.id} inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]`}
                    aria-hidden="true"
                  >
                    <SocialGlyph id={account.id} size={20} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-ink">{name}</span>
                    <span className="block truncate text-xs font-semibold text-muted">
                      <bdi dir="ltr">{account.handle}</bdi>
                    </span>
                  </span>
                </span>
                <IconExternalLink
                  size={16}
                  className="shrink-0 text-muted transition-colors duration-[var(--duration-fast)] group-hover:text-ink group-focus-visible:text-ink"
                />
                <span className="sr-only">
                  {ar ? ' (يفتح في تبويب جديد)' : ' (opens in a new tab)'}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className={className}>
      {showLabel ? (
        <p className="mb-2.5 text-xs font-bold text-muted">
          {ar ? 'تابعنا على' : 'Follow us'}
        </p>
      ) : null}
      <ul
        className="flex flex-wrap items-center gap-2.5"
        aria-label={ar ? 'حسابات FAYQ على منصات التواصل' : 'FAYQ social media accounts'}
        data-testid="social-links-icons"
      >
        {SOCIAL_ACCOUNTS.map((account) => {
          const name = ar ? account.nameAr : account.nameEn;
          const aria = ar ? account.ariaAr : account.ariaEn;
          return (
            <li key={account.id}>
              <a
                href={account.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={aria}
                title={`${name} (\u2066${account.handle}\u2069)`}
                className="fayq-social-link inline-flex h-11 w-11 items-center justify-center rounded-control border border-border-strong/70 bg-elevated no-underline"
              >
                <span
                  className={`fayq-social-plate fayq-social-plate--${account.id} inline-flex h-7 w-7 items-center justify-center rounded-[7px]`}
                  aria-hidden="true"
                >
                  <SocialGlyph id={account.id} size={17} />
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
