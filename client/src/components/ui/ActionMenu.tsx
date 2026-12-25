import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface ActionMenuPosition {
  top: number;
  left: number;
  /** Optional trigger bottom Y so short-viewport flip anchors snugly to trigger. */
  anchorTop?: number;
}

interface ActionMenuProps {
  id?: string;
  open: boolean;
  position: ActionMenuPosition;
  ariaLabel: string;
  onClose: () => void;
  children: ReactNode;
}

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not([disabled])';

/**
 * Pure APG menu keyboard index calculator for ArrowDown, ArrowUp, Home, End,
 * and single-character printable typeahead.
 */
export function nextMenuItemIndex(
  labels: readonly string[],
  currentIdx: number,
  key: string,
): number | null {
  const count = labels.length;
  if (count === 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown') {
    return currentIdx < 0 ? 0 : (currentIdx + 1) % count;
  }
  if (key === 'ArrowUp') {
    return currentIdx < 0 ? count - 1 : (currentIdx - 1 + count) % count;
  }
  if (key.length === 1 && /\S/.test(key)) {
    const target = key.toLowerCase();
    for (let offset = 1; offset <= count; offset++) {
      const idx = (Math.max(currentIdx, -1) + offset) % count;
      if (labels[idx]?.trim().toLowerCase().startsWith(target)) {
        return idx;
      }
    }
  }
  return null;
}

export function findVisibleMenuTrigger(root: ParentNode = document): HTMLElement | null {
  const matches = [...root.querySelectorAll<HTMLElement>('[data-action-menu-trigger][aria-expanded="true"]')];
  return matches.find((el) => el.getClientRects().length > 0) ?? null;
}

export function shouldIgnoreMenuScroll(
  menuEl: HTMLElement | null,
  target: EventTarget | null,
): boolean {
  return Boolean(menuEl && target instanceof Node && menuEl.contains(target));
}

function setRovingFocus(items: HTMLElement[], targetIdx: number): void {
  items.forEach((el, i) => {
    el.tabIndex = i === targetIdx ? 0 : -1;
  });
  items[targetIdx]?.focus();
}

/** Fixed-position accessible overflow menu popover with full APG keyboard navigation & measured clamping. */
export function ActionMenu({
  id,
  open,
  position,
  ariaLabel,
  onClose,
  children,
}: ActionMenuProps): JSX.Element | null {
  const menuRef = useRef<HTMLDivElement>(null);
  const [measuredTop, setMeasuredTop] = useState<number>(position.top);

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const height = menuRef.current.getBoundingClientRect().height;
    const margin = 8;
    const maxTop = Math.max(margin, window.innerHeight - height - margin);
    let nextTop = position.top;
    if (nextTop > maxTop) {
      if (position.anchorTop !== undefined && position.anchorTop - height - 6 >= margin) {
        nextTop = position.anchorTop - height - 6;
      } else {
        nextTop = maxTop;
      }
    }
    setMeasuredTop(Math.max(margin, nextTop));
  }, [open, position.top, position.anchorTop]);

  useEffect(() => {
    if (!open) return;
    const menuEl = menuRef.current;
    const triggerToRestore =
      findVisibleMenuTrigger() ??
      (document.activeElement instanceof HTMLElement &&
      document.activeElement.hasAttribute('data-action-menu-trigger')
        ? document.activeElement
        : null);

    const raf = window.requestAnimationFrame(() => {
      if (!menuEl) return;
      const items = [...menuEl.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)];
      if (items.length > 0) setRovingFocus(items, 0);
    });

    const closeAndRestore = () => {
      triggerToRestore?.focus();
      onClose();
    };

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-action-menu]') || target?.closest('[data-action-menu-trigger]')) {
        return;
      }
      closeAndRestore();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAndRestore();
        return;
      }
      if (event.key === 'Tab') {
        // APG: close menu on Tab without pulling focus back to the trigger.
        onClose();
        return;
      }
      if (!menuEl || event.ctrlKey || event.metaKey || event.altKey) return;
      const items = [...menuEl.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)];
      const idx = items.indexOf(document.activeElement as HTMLElement);
      const labels = items.map((el) => el.textContent ?? '');
      const nextIdx = nextMenuItemIndex(labels, idx, event.key);
      if (nextIdx !== null) {
        event.preventDefault();
        setRovingFocus(items, nextIdx);
      }
    };

    const onScroll = (event: Event) => {
      if (shouldIgnoreMenuScroll(menuEl, event.target)) return;
      closeAndRestore();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', closeAndRestore);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', closeAndRestore);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={menuRef}
      id={id}
      data-action-menu
      role="menu"
      aria-label={ariaLabel}
      style={{ top: measuredTop, left: position.left }}
      className="fayq-fade-in fixed z-40 max-h-[calc(100dvh-1rem)] w-[236px] overflow-y-auto overscroll-contain rounded-xl border border-border-strong bg-elevated py-1.5 text-start text-xs shadow-lift sm:text-sm"
    >
      {children}
    </div>
  );
}

export function ActionMenuSection({
  label,
  separated = false,
  children,
}: {
  label: string;
  separated?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <>
      {separated ? <div className="my-1 border-t border-border/70" role="separator" /> : null}
      <div role="group" aria-label={label}>
        <p aria-hidden="true" className="px-3 py-1 text-[11px] font-bold text-muted">
          {label}
        </p>
        {children}
      </div>
    </>
  );
}

interface ActionMenuItemProps {
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  className?: string;
  children: ReactNode;
}

export function ActionMenuItem({
  onClick,
  disabled = false,
  testId,
  className = '',
  children,
}: ActionMenuItemProps): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-start font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}
