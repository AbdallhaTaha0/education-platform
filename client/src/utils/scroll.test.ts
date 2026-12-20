import { afterEach, describe, expect, it, vi } from 'vitest';
import { getScrollBehavior, scrollSmoothIfAllowed } from './scroll';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('scrollSmoothIfAllowed', () => {
  it('uses smooth scroll when prefers-reduced-motion is false', () => {
    vi.stubGlobal('window', {
      matchMedia: vi.fn().mockReturnValue({ matches: false }),
    });
    const scrollIntoView = vi.fn();
    scrollSmoothIfAllowed({ scrollIntoView } as unknown as Element, { block: 'start' });
    expect(getScrollBehavior()).toBe('smooth');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });

  it('uses auto scroll when prefers-reduced-motion is reduce', () => {
    vi.stubGlobal('window', {
      matchMedia: vi.fn().mockReturnValue({ matches: true }),
    });
    const scrollIntoView = vi.fn();
    scrollSmoothIfAllowed({ scrollIntoView } as unknown as Element, {
      inline: 'start',
      block: 'nearest',
    });
    expect(getScrollBehavior()).toBe('auto');
    expect(scrollIntoView).toHaveBeenCalledWith({
      inline: 'start',
      block: 'nearest',
      behavior: 'auto',
    });
  });

  it('safely falls back to smooth when window or matchMedia is unavailable', () => {
    vi.stubGlobal('window', undefined);
    const scrollIntoView = vi.fn();
    scrollSmoothIfAllowed({ scrollIntoView } as unknown as Element, { block: 'center' });
    expect(getScrollBehavior()).toBe('smooth');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
  });

  it('no-ops when element is null or undefined', () => {
    expect(() => scrollSmoothIfAllowed(null)).not.toThrow();
    expect(() => scrollSmoothIfAllowed(undefined)).not.toThrow();
  });
});
