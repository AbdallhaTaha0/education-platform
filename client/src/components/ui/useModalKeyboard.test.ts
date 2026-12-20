import { describe, expect, it, vi } from 'vitest';
import { handleModalKeydown } from './useModalKeyboard';

interface MockElement {
  focus: ReturnType<typeof vi.fn>;
  getClientRects: () => Array<{ width: number; height: number }>;
}

function makeControl(visible = true): MockElement {
  return {
    focus: vi.fn(),
    getClientRects: () => (visible ? [{ width: 100, height: 40 }] : []),
  };
}

function makeModal(controls: MockElement[], activeElement: unknown) {
  const container = {
    focus: vi.fn(),
    querySelectorAll: vi.fn(() => controls),
    ownerDocument: { activeElement },
  };
  return container as unknown as HTMLElement & { focus: ReturnType<typeof vi.fn> };
}

function makeEvent(key: string, shiftKey = false) {
  return { key, shiftKey, preventDefault: vi.fn() };
}

describe('handleModalKeydown', () => {
  it('wraps Tab from last control to first control', () => {
    const first = makeControl();
    const middle = makeControl();
    const last = makeControl();
    const container = makeModal([first, middle, last], last);
    const event = makeEvent('Tab', false);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(last.focus).not.toHaveBeenCalled();
  });

  it('wraps Shift+Tab from first control to last control', () => {
    const first = makeControl();
    const middle = makeControl();
    const last = makeControl();
    const container = makeModal([first, middle, last], first);
    const event = makeEvent('Tab', true);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);
    expect(first.focus).not.toHaveBeenCalled();
  });

  it('wraps Shift+Tab from container (tabIndex={-1}) to last control', () => {
    const first = makeControl();
    const last = makeControl();
    const container = makeModal([first, last], null);
    (container.ownerDocument as { activeElement: unknown }).activeElement = container;
    const event = makeEvent('Tab', true);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);
    expect(first.focus).not.toHaveBeenCalled();
  });

  it('wraps Tab from non-tabbable heading (tabIndex={-1}) to first control', () => {
    const first = makeControl();
    const last = makeControl();
    const heading = makeControl();
    const container = makeModal([first, last], heading);
    const event = makeEvent('Tab', false);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(last.focus).not.toHaveBeenCalled();
  });

  it('focuses container when there are no visible focusable controls', () => {
    const hidden = makeControl(false);
    const container = makeModal([hidden], hidden);
    const event = makeEvent('Tab', false);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(container.focus).toHaveBeenCalledTimes(1);
  });

  it('calls onClose and prevents default on Escape when closeOnEscape is true', () => {
    const onClose = vi.fn();
    const container = makeModal([], null);
    const event = makeEvent('Escape');

    handleModalKeydown(event, container, { onClose, closeOnEscape: true });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose or prevent default on Escape when closeOnEscape is false', () => {
    const onClose = vi.fn();
    const container = makeModal([], null);
    const event = makeEvent('Escape');

    handleModalKeydown(event, container, { onClose, closeOnEscape: false });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('allows normal Tab movement inside the modal when not on boundary controls', () => {
    const first = makeControl();
    const middle = makeControl();
    const last = makeControl();
    const container = makeModal([first, middle, last], middle);
    const event = makeEvent('Tab', false);

    handleModalKeydown(event, container, { onClose: vi.fn() });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(first.focus).not.toHaveBeenCalled();
    expect(last.focus).not.toHaveBeenCalled();
  });
});
