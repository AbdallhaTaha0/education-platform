/** Mobile bottom-sheet dialog displaying the course plan. */
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from '../../../../components/ui/Icons';

export function CoursePlanSheet({
  open,
  sheetRef,
  onClose,
  lang,
  children,
}: {
  open: boolean;
  sheetRef: RefObject<HTMLDivElement>;
  onClose: () => void;
  lang: 'ar' | 'en';
  children: ReactNode;
}): JSX.Element | null {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={sheetRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <button
        type="button"
        aria-label={lang === 'ar' ? 'إغلاق محتوى الكورس' : 'Close course plan'}
        onClick={onClose}
        className="fayq-fade-in absolute inset-0 h-full w-full cursor-default bg-scrim"
      />
      <div className="fayq-sheet-in absolute inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-2xl border border-border bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift">
        <div aria-hidden="true" className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border-strong" />
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-ink">
            {lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}
          </h2>
          <button
            type="button"
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted hover:bg-interactive hover:text-ink"
          >
            <IconClose size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
