import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useLang } from '../../i18n';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'admin';
  size?: 'sm' | 'md';
  children: ReactNode;
  /** Omit only for actions disabled while their current request is in flight. */
  disabledReason?: string | { ar: string; en: string };
  /** Preserve the styling of existing custom controls. */
  unstyled?: boolean;
}

const VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-primary text-primary-ink hover:bg-primary-hover active:bg-primary-pressed border border-transparent shadow-rest hover:shadow-lift',
  secondary:
    'bg-elevated text-ink border border-border-strong hover:border-primary-strong hover:bg-interactive',
  danger: 'bg-error-bg text-error-fg border border-error-fg hover:brightness-95',
  ghost:
    'bg-transparent text-muted border border-transparent hover:bg-elevated hover:text-ink active:bg-interactive',
  admin:
    'bg-admin text-admin-ink hover:bg-admin-hover active:bg-admin-pressed border border-transparent shadow-rest hover:shadow-lift',
};

const SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'min-h-[44px] px-4 py-1.5 text-sm',
  md: 'min-h-[44px] px-6 py-2 text-base',
};

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  className = '',
}: Pick<ButtonProps, 'variant' | 'size' | 'className'> = {}): string {
  return `inline-flex items-center justify-center gap-2 rounded-control font-bold no-underline transition-[background-color,border-color,color,box-shadow,filter,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] cursor-pointer hover:-translate-y-px active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 ${SIZES[size]} ${VARIANTS[variant]} disabled:translate-y-0 disabled:scale-100 disabled:!bg-disabled disabled:!text-muted disabled:!border-border disabled:!shadow-none ${className}`.trim();
}

export function Button({
  variant = 'primary',
  size = 'md',
  children,
  className = '',
  disabledReason,
  unstyled = false,
  ...rest
}: ButtonProps): JSX.Element {
  const { lang } = useLang();
  const id = useId();
  const reason = rest.disabled ? typeof disabledReason === 'string' ? disabledReason
    : disabledReason?.[lang] ?? (lang === 'ar'
      ? 'استنّى العملية الحالية تخلص، وبعدين جرّب تاني.'
      : 'Wait for the current request to finish, then try again.') : undefined;
  return (
    <button
      className={`${unstyled ? '' : buttonClasses({ variant, size, className: 'enabled:cursor-pointer' })} ${className} ${reason ? '!cursor-not-allowed' : ''}`.trim()}
      {...rest}
      aria-labelledby={rest['aria-labelledby'] ?? (rest['aria-label'] ? undefined : `${id}-label`)}
      aria-describedby={[rest['aria-describedby'], reason ? `${id}-reason` : undefined].filter(Boolean).join(' ') || undefined}
      title={reason ?? rest.title}
    >
      <span id={`${id}-label`} className={unstyled ? 'contents' : 'inline-flex min-w-0 max-w-full items-center justify-center gap-2'}>{children}</span>
      {reason ? <span id={`${id}-reason`} data-disabled-reason className="sr-only">{reason}</span> : null}
    </button>
  );
}
