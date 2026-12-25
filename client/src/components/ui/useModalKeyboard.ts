import { useEffect, useRef, type RefObject } from 'react';

export interface UseModalKeyboardOptions {
  /** Whether pressing Escape invokes `onClose`. Defaults to `true`. */
  closeOnEscape?: boolean;
}

export interface HandleModalKeydownOptions {
  /** Called when Escape is pressed and `closeOnEscape` is not `false`. */
  onClose: () => void;
  /** Whether pressing Escape invokes `onClose`. Defaults to `true`. */
  closeOnEscape?: boolean;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Pure keydown handler for modal dialogs:
 * optionally closes on Escape and traps Tab / Shift+Tab focus within `container`,
 * including when focus starts on the container or a non-tabbable element (`tabIndex={-1}`).
 */
export function handleModalKeydown(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  container: HTMLElement | null,
  options: HandleModalKeydownOptions,
): void {
  if (event.key === 'Escape' && options.closeOnEscape !== false) {
    event.preventDefault();
    options.onClose();
    return;
  }
  if (event.key !== 'Tab' || !container) return;
  const controls = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => element.getClientRects().length > 0,
  );
  if (controls.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = controls[0];
  const last = controls[controls.length - 1];
  const active = container.ownerDocument.activeElement;
  const activeIdx = controls.indexOf(active as HTMLElement);
  if (activeIdx === -1) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  } else if (event.shiftKey && activeIdx === 0) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && activeIdx === controls.length - 1) {
    event.preventDefault();
    first?.focus();
  }
}

const modalStack: symbol[] = [];
let savedBodyOverflow: string | null = null;

/** Test/internal helpers for deterministic stack inspection. */
export function getActiveModalStackDepth(): number {
  return modalStack.length;
}

/**
 * Shared accessible modal keyboard behavior (stack-aware):
 * locks body scroll via refcount, moves initial focus inside the container,
 * ensures only the topmost modal handles Tab/Escape, and restores focus on close.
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
    const token = Symbol('modal');
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (modalStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    modalStack.push(token);
    const root = container.current;
    (root?.querySelector<HTMLElement>('[data-dialog-initial]') ?? root)?.focus();

    const onKey = (event: KeyboardEvent): void => {
      if (modalStack[modalStack.length - 1] !== token) return;
      handleModalKeydown(event, container.current, {
        onClose: () => close.current(),
        closeOnEscape: escapeEnabled.current,
      });
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const idx = modalStack.indexOf(token);
      if (idx !== -1) modalStack.splice(idx, 1);
      if (modalStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, container]);
}
