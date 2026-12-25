import { describe, expect, it } from 'vitest';
import { nextMenuItemIndex, shouldIgnoreMenuScroll } from './ActionMenu';

const LABELS = ['Parent WhatsApp', 'Access & grants', 'Wallet', 'Reset password', 'Freeze account'];

describe('nextMenuItemIndex (APG menu keyboard navigation)', () => {
  it('moves ArrowDown from off-item (-1) to first item and wraps around', () => {
    expect(nextMenuItemIndex(LABELS, -1, 'ArrowDown')).toBe(0);
    expect(nextMenuItemIndex(LABELS, 0, 'ArrowDown')).toBe(1);
    expect(nextMenuItemIndex(LABELS, 4, 'ArrowDown')).toBe(0);
  });

  it('moves ArrowUp from off-item (-1) to last item and wraps around', () => {
    expect(nextMenuItemIndex(LABELS, -1, 'ArrowUp')).toBe(4);
    expect(nextMenuItemIndex(LABELS, 0, 'ArrowUp')).toBe(4);
    expect(nextMenuItemIndex(LABELS, 3, 'ArrowUp')).toBe(2);
  });

  it('supports Home and End keys', () => {
    expect(nextMenuItemIndex(LABELS, 2, 'Home')).toBe(0);
    expect(nextMenuItemIndex(LABELS, 0, 'End')).toBe(4);
  });

  it('supports single-character typeahead matching case-insensitively', () => {
    expect(nextMenuItemIndex(LABELS, -1, 'w')).toBe(2);
    expect(nextMenuItemIndex(LABELS, 0, 'f')).toBe(4);
    expect(nextMenuItemIndex(LABELS, 4, 'a')).toBe(1);
    expect(nextMenuItemIndex(LABELS, 0, 'z')).toBeNull();
  });

  it('returns null for empty list or unrelated keys', () => {
    expect(nextMenuItemIndex([], 0, 'ArrowDown')).toBeNull();
    expect(nextMenuItemIndex(LABELS, 0, 'Enter')).toBeNull();
  });
});

describe('shouldIgnoreMenuScroll', () => {
  it('ignores scroll events originating inside the menu element', () => {
    const origNode = globalThis.Node;
    globalThis.Node = class MockNode {} as unknown as typeof Node;
    try {
      const inner = new (globalThis.Node as unknown as new () => Node)();
      const outer = new (globalThis.Node as unknown as new () => Node)();
      const fakeMenu = {
        contains: (n: Node | null) => n === inner,
      } as unknown as HTMLElement;
      expect(shouldIgnoreMenuScroll(fakeMenu, inner)).toBe(true);
      expect(shouldIgnoreMenuScroll(fakeMenu, outer)).toBe(false);
      expect(shouldIgnoreMenuScroll(fakeMenu, null)).toBe(false);
      expect(shouldIgnoreMenuScroll(null, inner)).toBe(false);
    } finally {
      globalThis.Node = origNode;
    }
  });
});
