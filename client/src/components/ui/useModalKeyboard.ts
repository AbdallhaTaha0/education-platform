import { useEffect, useRef, type RefObject } from 'react';

export interface UseModalKeyboardOptions {
  /** Whether pressing Escape invokes `onClose`. Defaults to `true`. */
  closeOnEscape?: boolean;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Shared accessible modal keyboard behavior:
 * locks body scroll, moves initial focus inside the container, traps Tab focus,
 * optionally closes on Escape, and restores focus to the triggering element on close.
 */
export function useModalKeyboard(
  open: boolean,
  onClose: () => void,
  container: RefObject<HTMLElement>,
  options: UseModalKeyboardOptions = {},
): void {
  const closeOnEscape = options.closeOnEscape ?? true;
  const close = useRef(onClose);
  close.current = onClose;
  const escapeEnabled = useRef(closeOnEscape);
  escapeEnabled.current = closeOnEscape;

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const root = container.current;
    (root?.querySelector<HTMLElement>('[data-dialog-initial]') ?? root)?.focus();

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && escapeEnabled.current) {
        event.preventDefault();
        close.current();
      }
      if (event.key !== 'Tab' || !container.current) return;
      const controls = [...container.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (element) => element.getClientRects().length > 0,
      );
      if (!controls.length) {
        event.preventDefault();
        container.current.focus();
        return;
      }
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!container.current.contains(document.activeElement)) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, container]);
}
