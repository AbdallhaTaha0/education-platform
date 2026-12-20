import { useEffect, useRef, type RefObject } from 'react';
import { scrollSmoothIfAllowed } from '../../utils/scroll';

/** Scroll an inline admin workspace into view and allow Escape to close it cleanly. */
export function useFocusedWorkspace(
  active: boolean,
  ref: RefObject<HTMLElement>,
  close: () => void,
): void {
  const current = useRef(close);
  current.current = close;
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const previous = document.activeElement as HTMLElement | null;
    root.setAttribute('tabindex', '-1');
    root.focus({ preventScroll: true });
    scrollSmoothIfAllowed(root, { block: 'start' });
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key === 'Escape' && event.target instanceof HTMLSelectElement)) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        current.current();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      root.removeAttribute('tabindex');
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [active, ref]);
}
