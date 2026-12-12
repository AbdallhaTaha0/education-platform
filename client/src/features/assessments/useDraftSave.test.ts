import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type EffectEntry = { deps: unknown[]; cleanup?: (() => void) | void };
const harness = vi.hoisted(() => ({
  cells: [] as unknown[],
  cursor: 0,
  effects: [] as EffectEntry[],
  effectCursor: 0,
  pendingRerender: false,
}));

function depsChanged(prev: unknown[] | undefined, next: unknown[]): boolean {
  if (!prev || prev.length !== next.length) return true;
  return next.some((v, i) => !Object.is(v, prev[i]));
}

vi.mock('react', () => ({
  useState: <T,>(initial: T) => {
    const i = harness.cursor++;
    if (!(i in harness.cells)) harness.cells[i] = initial;
    const set = (next: T | ((prev: T) => T)) => {
      const prev = harness.cells[i] as T;
      harness.cells[i] = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      harness.pendingRerender = true;
    };
    return [harness.cells[i] as T, set] as const;
  },
  useRef: <T,>(initial: T) => {
    const i = harness.cursor++;
    if (!(i in harness.cells)) harness.cells[i] = { current: initial };
    return harness.cells[i] as { current: T };
  },
  useEffect: (fn: () => (() => void) | void, deps?: unknown[]) => {
    const i = harness.effectCursor++;
    const prev = harness.effects[i];
    if (!prev || !deps || depsChanged(prev.deps, deps)) {
      prev?.cleanup?.();
      harness.effects[i] = { deps: deps ?? [], cleanup: fn() };
    }
  },
}));

const apiMock = vi.hoisted(() => ({
  assessmentApi: vi.fn(),
  errorLabel: vi.fn((_err: unknown, ar: boolean) => (ar ? 'خطأ' : 'Save failed')),
}));
vi.mock('./api', () => apiMock);

import { useDraftSave } from './useDraftSave';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('useDraftSave retry-after-failure behavior', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    harness.cells = [];
    harness.cursor = 0;
    harness.effects = [];
    harness.effectCursor = 0;
    harness.pendingRerender = false;
    apiMock.assessmentApi.mockReset();
  });

  afterEach(() => {
    for (const entry of harness.effects) entry.cleanup?.();
    vi.useRealTimers();
  });

  it('schedules a retry in finally when a newer edit arrives during a failed save', async () => {
    const first = deferred<{ revision: number }>();
    const second = deferred<{ revision: number }>();
    apiMock.assessmentApi.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const revision = { current: 1 };
    const clearDirty = vi.fn();
    let currentValue = { text: 'v1' };

    const render = () => {
      harness.cursor = 0;
      harness.effectCursor = 0;
      harness.pendingRerender = false;
      return useDraftSave({
        value: currentValue,
        dirty: true,
        enabled: true,
        endpoint: '/assessments/a1/draft',
        revision,
        ar: false,
        clearDirty,
      });
    };

    render();
    vi.advanceTimersByTime(2200);
    expect(apiMock.assessmentApi).toHaveBeenCalledTimes(1);

    // User edits while first save is still in-flight
    currentValue = { text: 'v2' };
    render();

    // First save fails
    first.reject(new Error('network'));
    await settle();
    expect(harness.pendingRerender).toBe(true);

    // Re-render picks up bumped cycle and schedules retry for v2
    const statusAfterFail = render();
    expect(statusAfterFail).toBe('Save failed');

    vi.advanceTimersByTime(2200);
    expect(apiMock.assessmentApi).toHaveBeenCalledTimes(2);
    expect(apiMock.assessmentApi).toHaveBeenLastCalledWith(
      '/assessments/a1/draft',
      'PUT',
      expect.objectContaining({ content: { text: 'v2' }, revision: 1 }),
    );

    second.resolve({ revision: 2 });
    await settle();
    expect(revision.current).toBe(2);
    expect(clearDirty).toHaveBeenCalledTimes(1);
  });

  it('does not loop retries when a save fails and value did not change', async () => {
    apiMock.assessmentApi.mockRejectedValueOnce(new Error('server down'));
    const revision = { current: 1 };

    const render = () => {
      harness.cursor = 0;
      harness.effectCursor = 0;
      harness.pendingRerender = false;
      return useDraftSave({
        value: { text: 'same' },
        dirty: true,
        enabled: true,
        endpoint: '/assessments/a1/draft',
        revision,
        ar: false,
        clearDirty: vi.fn(),
      });
    };

    render();
    vi.advanceTimersByTime(2200);
    await settle();
    render();
    vi.advanceTimersByTime(5000);
    expect(apiMock.assessmentApi).toHaveBeenCalledTimes(1);
  });
});
