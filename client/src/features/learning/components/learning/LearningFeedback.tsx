/** Shared feedback, loading, error, and heading blocks for learning pages. */
import type { ReactNode } from 'react';
import { BrandMark } from '../../../../components/ui/BrandMark';
import { IconAlert, IconArrowEnd } from '../../../../components/ui/Icons';
import { LearningDashboardSkeleton } from '../../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../../identity/loginReturn';

export function RenewalRequired({
  message,
  action,
  actionLabel,
}: {
  message: string;
  action?: () => void;
  actionLabel?: string;
}): JSX.Element {
  return (
    <div
      data-testid="renewal-required"
      className="flex flex-col gap-4 rounded-card border border-error-fg/70 bg-error-bg p-5 text-error-fg"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current/30 bg-canvas/20"
        >
          <IconAlert size={16} />
        </span>
        <p className="min-w-0 flex-1 text-base font-bold leading-relaxed">{message}</p>
      </div>
      {action && actionLabel ? (
        <div>
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-error-fg bg-surface/90 px-4 py-2 text-sm font-bold text-error-fg transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            onClick={action}
          >
            <span>{actionLabel}</span>
            <IconArrowEnd size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }): JSX.Element {
  return <LearningDashboardSkeleton label={label} />;
}

export function SignInRequired({ lang }: { lang: 'ar' | 'en' }): JSX.Element {
  const loginHref = loginHashWithReturn(
    typeof window !== 'undefined' ? window.location.hash : '#/dashboard',
    true,
  );
  return (
    <div className="space-y-4">
      <ErrorBlock
        message={
          lang === 'ar'
            ? 'انتهت جلسة الدخول لحماية حسابك. سجّل الدخول مرة أخرى للعودة إلى الدرس نفسه.'
            : 'Your sign-in session has ended for security. Sign in again to return right where you left off.'
        }
      />
      <a
        href="#/login"
        onClick={(event) => {
          event.preventDefault();
          window.location.hash = loginHref;
        }}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
      >
        <span>{lang === 'ar' ? 'تسجيل الدخول' : 'Sign in'}</span>
        <IconArrowEnd size={16} />
      </a>
    </div>
  );
}

export function ErrorBlock({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}): JSX.Element {
  return (
    <div
      data-testid="learning-error"
      className="flex flex-col gap-3 rounded-card border border-error-fg/70 bg-error-bg p-5 text-error-fg"
      role="alert"
    >
      <div className="flex items-center gap-3">
        <BrandMark size="sm" withSlogan={false} />
      </div>
      <div className="flex items-start gap-2.5">
        <IconAlert size={18} className="mt-0.5 shrink-0" />
        <p className="font-bold leading-relaxed text-error-fg">{message}</p>
      </div>
      {onRetry && retryLabel ? (
        <div>
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center rounded-control border border-error-fg bg-surface/90 px-4 py-2 text-sm font-bold text-error-fg transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            onClick={onRetry}
          >
            {retryLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function SectionHeading({
  children,
  count,
}: {
  children: ReactNode;
  count?: number;
}): JSX.Element {
  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <h2 className="section-title text-ink">{children}</h2>
      {count !== undefined ? (
        <span className="inline-flex min-w-[28px] items-center justify-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-muted">
          {count}
        </span>
      ) : null}
    </div>
  );
}
