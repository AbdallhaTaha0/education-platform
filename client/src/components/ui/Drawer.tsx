import { useRef, type ReactNode } from 'react';
import { IconClose } from './Icons';
import { useModalKeyboard } from './useModalKeyboard';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  header: ReactNode;
  subHeader?: ReactNode;
  closeLabel: string;
  closeOnEscape?: boolean;
  maxWidthClass?: string;
  children: ReactNode;
}

/** Accessible RTL/LTR-aware slide-over drawer using logical CSS and useModalKeyboard. */
export function Drawer({
  open,
  onClose,
  titleId,
  header,
  subHeader,
  closeLabel,
  closeOnEscape = true,
  maxWidthClass = 'sm:max-w-[540px]',
  children,
}: DrawerProps): JSX.Element | null {
  const drawerRef = useRef<HTMLDivElement>(null);
  useModalKeyboard(open, onClose, drawerRef, { closeOnEscape });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div
        className="fayq-fade-in fixed inset-0 bg-scrim backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        ref={drawerRef}
        tabIndex={-1}
        className={`fixed inset-y-0 end-0 flex w-full flex-col border-s border-border-strong bg-elevated text-start shadow-lift focus-visible:outline-none ${maxWidthClass}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4 sm:p-5">
          <div className="min-w-0 flex-1">{header}</div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-control border border-border bg-field text-ink transition-colors hover:border-border-strong hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <IconClose size={18} />
          </button>
        </div>
        {subHeader}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {children}
        </div>
      </div>
    </div>
  );
}
