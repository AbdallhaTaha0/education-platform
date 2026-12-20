export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function getScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}

/**
 * Scroll an element into view using smooth scrolling unless the user prefers
 * reduced motion (`prefers-reduced-motion: reduce`), in which case it jumps immediately.
 */
export function scrollSmoothIfAllowed(
  element: Element | null | undefined,
  options: Omit<ScrollIntoViewOptions, 'behavior'> = {},
): void {
  if (!element || typeof element.scrollIntoView !== 'function') return;
  element.scrollIntoView({ ...options, behavior: getScrollBehavior() });
}
