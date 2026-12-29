/** Mobile bottom-sheet portal for player settings. */
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

export function PlayerSettingsSheet({
  sheetRef,
  lang,
  onClose,
  children,
}: {
  sheetRef: RefObject<HTMLDivElement>;
  lang: 'ar' | 'en';
  onClose: () => void;
  children: ReactNode;
}): JSX.Element | null {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[1px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
        data-testid="player-settings-panel"
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="fixed inset-x-0 bottom-0 z-[80] rounded-t-2xl border-t border-border bg-surface p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-2xl"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <p className="text-sm font-extrabold text-ink">
            {lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
          </p>
          <button
            type="button"
            data-dialog-initial
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-control text-xs font-bold text-muted hover:bg-interactive hover:text-ink"
          >
            ✕
          </button>
        </div>
        <div className="space-y-2">{children}</div>
      </div>
    </>,
    document.body,
  );
}
