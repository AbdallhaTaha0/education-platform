import type { ReactNode } from 'react';
import { IconAlert, IconCheck, IconClock, IconInfo } from './Icons';

export type BadgeTone =
  | 'success'
  | 'error'
  | 'warning'
  | 'pending'
  | 'info'
  | 'neutral'
  | 'admin';

const TONE_CLASS: Record<BadgeTone, string> = {
  success: 'border-success-fg/40 bg-success-bg text-success-fg',
  error: 'border-error-fg/50 bg-error-bg text-error-fg',
  warning: 'border-pending-fg/40 bg-pending-bg text-pending-fg',
  pending: 'border-pending-fg/40 bg-pending-bg text-pending-fg',
  info: 'border-info-fg/40 bg-info-bg text-info-fg',
  neutral: 'border-border bg-field text-muted',
  admin: 'border-admin-border bg-admin-selected text-admin',
};

const DOT_CLASS: Record<BadgeTone, string> = {
  success: 'bg-success-fg',
  error: 'bg-error-fg',
  warning: 'bg-pending-fg',
  pending: 'bg-pending-fg',
  info: 'bg-info-fg',
  neutral: 'bg-muted',
  admin: 'bg-admin',
};

function defaultToneIcon(tone: BadgeTone): ReactNode {
  if (tone === 'success') return <IconCheck size={14} />;
  if (tone === 'pending' || tone === 'warning') return <IconClock size={14} />;
  if (tone === 'error') return <IconAlert size={14} />;
  if (tone === 'info') return <IconInfo size={14} />;
  return null;
}

interface StatusBadgeProps {
  tone: BadgeTone;
  text?: string;
  dot?: boolean;
  icon?: ReactNode;
  testId?: string;
  className?: string;
  children?: ReactNode;
}

/**
 * Single canonical StatusBadge pairing color with text and SVG icon/dot (WCAG 1.4.1).
 * Supports both `children` and legacy `text` prop for seamless reuse across the app.
 */
export function StatusBadge({
  tone,
  text,
  dot = false,
  icon,
  testId,
  className = '',
  children,
}: StatusBadgeProps): JSX.Element {
  const content = children ?? text;
  const indicator =
    icon ??
    (dot ? (
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT_CLASS[tone]}`} />
    ) : text !== undefined ? (
      defaultToneIcon(tone)
    ) : null);

  return (
    <span
      data-testid={testId}
      className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${TONE_CLASS[tone]} ${className}`}
    >
      {indicator}
      <span>{content}</span>
    </span>
  );
}
