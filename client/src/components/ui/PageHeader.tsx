import type { ReactNode } from 'react';

interface PageHeaderProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  actions?: ReactNode;
  tone?: 'admin' | 'student';
  className?: string;
}

/** Standardized page header for admin and student workspace views. */
export function PageHeader({
  icon,
  title,
  description,
  actions,
  tone = 'admin',
  className = '',
}: PageHeaderProps): JSX.Element {
  const iconTone =
    tone === 'student'
      ? 'border-primary-strong/40 bg-selected text-primary-strong'
      : 'border-admin-border bg-admin-selected text-admin';
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-5 ${className}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon ? (
          <span
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconTone}`}
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <h1 className="page-title text-ink">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
