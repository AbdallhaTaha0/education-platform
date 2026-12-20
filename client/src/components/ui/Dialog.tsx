import { useRef, type ReactNode } from 'react';
import { useLang } from '../../i18n';
import { Button } from './Button';
import { FormActions } from './FormActions';
import { IconAlert, IconCheck, IconClock, IconClose, IconInfo } from './Icons';
import { useModalKeyboard } from './useModalKeyboard';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Keyboard-operable confirmation dialog with visible focus and sane tab order. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalKeyboard(open, onCancel, dialogRef);
  if (!open) return null;
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      className="fayq-fade-in fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="fayq-pop-in max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-card border border-border-strong bg-elevated p-6 shadow-lift">
        <h2 className="mb-2 text-xl font-bold text-ink">{title}</h2>
        <p className="mb-6 text-sm leading-relaxed text-muted">{body}</p>
        <FormActions className="mt-0">
          <Button variant="primary" onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button data-dialog-initial variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
        </FormActions>
      </div>
    </div>
  );
}

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  size?: 'md' | 'lg' | 'xl';
  children: ReactNode;
}

const DIALOG_SIZES = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
} as const;

/** Generic accessible dialog shell with initial focus and Escape-to-close. */
export function Dialog({ open, title, onClose, size = 'md', children }: DialogProps): JSX.Element | null {
  const { t } = useLang();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalKeyboard(open, onClose, dialogRef);
  if (!open) return null;
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fayq-fade-in fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={`fayq-pop-in max-h-[calc(100dvh-2rem)] min-w-0 w-full ${DIALOG_SIZES[size]} overflow-y-auto overscroll-contain rounded-card border border-border-strong bg-elevated p-4 shadow-lift sm:p-6`}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 data-dialog-initial tabIndex={-1} className="m-0 text-xl font-bold text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-control border border-transparent text-muted transition-colors hover:border-border hover:bg-surface hover:text-ink"
          >
            <IconClose size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatusBadge({
  text,
  tone,
}: {
  text: string;
  tone: 'success' | 'pending' | 'error' | 'info';
  label?: string;
}): JSX.Element {
  const tones = {
    success: 'border-success-fg/60 bg-success-bg text-success-fg',
    pending: 'border-pending-fg/60 bg-pending-bg text-pending-fg',
    error: 'border-error-fg/60 bg-error-bg text-error-fg',
    info: 'border-info-fg/60 bg-info-bg text-info-fg',
  } as const;
  const icon =
    tone === 'success' ? (
      <IconCheck size={14} />
    ) : tone === 'pending' ? (
      <IconClock size={14} />
    ) : tone === 'error' ? (
      <IconAlert size={14} />
    ) : (
      <IconInfo size={14} />
    );
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold sm:text-sm ${tones[tone]}`}
    >
      {icon}
      <span>{text as ReactNode}</span>
    </span>
  );
}
