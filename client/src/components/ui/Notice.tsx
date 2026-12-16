import type { ReactNode } from 'react';
import { BrandMark } from './BrandMark';
import { AnimatedCheck, ErrorFeedback, SuccessFeedback } from './ErrorFeedback';
import { IconClock, IconInfo } from './Icons';

type Kind = 'error' | 'success' | 'info' | 'pending';

const CLASSES: Record<Kind, string> = {
  error: 'border-error-fg/70 bg-error-bg text-error-fg',
  success: 'border-success-fg/70 bg-success-bg text-success-fg',
  info: 'border-info-fg/60 bg-info-bg text-info-fg',
  pending: 'border-pending-fg/70 bg-pending-bg text-pending-fg',
};

export function Notice({
  kind,
  children,
  inline = false,
  icon,
}: {
  kind: Kind;
  children: ReactNode;
  inline?: boolean;
  icon?: ReactNode;
}): JSX.Element | null {
  if (children === null || children === undefined || children === '') return null;
  if (kind === 'error' && !inline) return <ErrorFeedback>{children}</ErrorFeedback>;
  if (kind === 'success' && !inline) return <SuccessFeedback>{children}</SuccessFeedback>;
  return (
    <div
      className={`mb-4 flex items-start gap-3 rounded-card border px-4 py-3.5 text-sm font-semibold leading-relaxed [&:empty]:hidden ${CLASSES[kind]}`}
      role="status"
    >
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current/30 bg-canvas/30"
      >
        {icon ??
          (kind === 'success' ? (
            <AnimatedCheck size={14} />
          ) : kind === 'pending' ? (
            <IconClock size={14} />
          ) : (
            <IconInfo size={14} />
          ))}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export function Loading({ text }: { text: string }): JSX.Element {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fayq-fade-in flex flex-col gap-3 rounded-card border border-border bg-surface/70 p-5 [button_&]:flex-row [button_&]:items-center [button_&]:gap-2 [button_&]:border-0 [button_&]:bg-transparent [button_&]:p-0"
    >
      <span className="inline-flex items-center [button_&]:hidden">
        <BrandMark size="sm" withSlogan={false} />
      </span>
      <span aria-hidden="true" className="flex flex-col gap-2 [button_&]:hidden">
        <span className="fayq-skeleton block h-3 w-48 max-w-full rounded-full" />
        <span className="fayq-skeleton block h-2.5 w-32 max-w-full rounded-full" />
      </span>
      <span className="text-sm font-medium text-muted [button_&]:text-current">{text}</span>
    </span>
  );
}

export function EmptyState({
  text,
  title,
  action,
}: {
  text: string;
  title?: string;
  action?: ReactNode;
}): JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
      <BrandMark size="sm" withSlogan={false} />
      {title ? <p className="text-base font-extrabold text-ink">{title}</p> : null}
      <p className="max-w-md text-sm font-medium text-muted">{text}</p>
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
