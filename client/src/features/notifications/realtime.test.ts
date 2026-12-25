import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxStore } from './inbox';

const mock = vi.hoisted(() => ({
  fetch: vi.fn(),
  csrf: vi.fn(() => 'fixture-csrf'),
  sockets: [] as FakeWebSocket[],
}));

class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  readyState = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  close = vi.fn(() => {
    this.readyState = FakeWebSocket.CLOSED;
  });
  constructor(
    public readonly url: string,
    public readonly protocols?: string | string[],
  ) {
    mock.sockets.push(this);
  }
}

vi.mock('../../auth', () => ({
  apiFetch: mock.fetch,
  readCsrfCookie: mock.csrf,
  ApiError: class extends Error {
    constructor(
      public status: number,
      public code: string,
    ) {
      super(code);
    }
  },
}));

import { connectInbox } from './realtime';
import { ApiError } from '../../auth';

describe('notification realtime lifecycle', () => {
  let dispose: (() => void) | undefined;
  const synchronize = vi.fn();
  const connection = vi.fn();
  const invalidated = vi.fn();

  function start() {
    dispose = connectInbox({ synchronize } as unknown as InboxStore, connection, invalidated);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mock.sockets.length = 0;
    mock.fetch.mockResolvedValue({});
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('window', {
      location: { protocol: 'https:', host: 'fayq.example' },
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('document', { visibilityState: 'visible' });
  });

  afterEach(() => {
    dispose?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects to same-origin /api/notifications/ws with CSRF token in Sec-WebSocket-Protocol, never query string', () => {
    start();
    expect(mock.sockets).toHaveLength(1);
    expect(mock.sockets[0]!.url).toBe('wss://fayq.example/api/notifications/ws');
    expect(mock.sockets[0]!.url).not.toContain('?csrf=');
    expect(mock.sockets[0]!.protocols).toEqual(['fayq.realtime', 'fayq.csrf.fixture-csrf']);
  });

  it('sends only fayq.realtime subprotocol when CSRF cookie is absent', () => {
    mock.csrf.mockReturnValueOnce('');
    start();
    expect(mock.sockets).toHaveLength(1);
    expect(mock.sockets[0]!.url).toBe('wss://fayq.example/api/notifications/ws');
    expect(mock.sockets[0]!.protocols).toEqual(['fayq.realtime']);
  });

  it('coalesces duplicate signals and always resynchronizes after reconnect', async () => {
    start();
    const ws = mock.sockets[0]!;
    for (let i = 0; i < 10; i++) {
      ws.onmessage?.({
        data: JSON.stringify({
          event: 'notifications:changed',
          data: { schemaVersion: 1, revision: '2' },
        }),
      });
    }
    await vi.advanceTimersByTimeAsync(100);
    expect(synchronize).toHaveBeenCalledTimes(1);
    ws.onopen?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(synchronize).toHaveBeenCalledTimes(1);
    ws.onopen?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(synchronize).toHaveBeenCalledTimes(2);
  });

  it('ignores invalid revision envelopes and releases recovery timers on account disposal', async () => {
    start();
    const ws = mock.sockets[0]!;
    ws.onmessage?.({
      data: JSON.stringify({
        event: 'notifications:changed',
        data: { schemaVersion: 1, revision: 'unsafe' },
      }),
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(synchronize).not.toHaveBeenCalled();
    dispose!();
    await vi.advanceTimersByTimeAsync(60000);
    expect(synchronize).not.toHaveBeenCalled();
    expect(ws.close).toHaveBeenCalled();
  });

  it('clears authentication only on a final HTTP authentication failure', async () => {
    start();
    const ws = mock.sockets[0]!;
    mock.fetch.mockRejectedValue(new ApiError(401, 'SESSION_REVOKED', 'fixture'));
    ws.onmessage?.({ data: JSON.stringify({ event: 'notifications:reauthenticate' }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidated).toHaveBeenCalledWith('SESSION_REVOKED');
  });

  it('ignores a late authentication failure after disposal', async () => {
    let reject!: (error: Error) => void;
    mock.fetch.mockReturnValue(
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
    );
    start();
    const ws = mock.sockets[0]!;
    ws.onmessage?.({ data: JSON.stringify({ event: 'notifications:reauthenticate' }) });
    dispose!();
    reject(new ApiError(401, 'SESSION_REVOKED', 'fixture'));
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidated).not.toHaveBeenCalled();
  });

  it('skips periodic HTTP fallback polling while WebSocket is already OPEN', async () => {
    start();
    const ws = mock.sockets[0]!;
    ws.readyState = FakeWebSocket.OPEN;
    ws.onopen?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(synchronize).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(synchronize).toHaveBeenCalledTimes(0);
  });

  it('DO-15/16: adds jitter to reconnects, pauses while hidden, reauthenticates after repeated 1006, and respects backoff on recovery', async () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    start();
    expect(mock.sockets).toHaveLength(1);

    // 1st 1006 before open -> schedules jittered reconnect (0.75 * 1000 = 750ms)
    mock.sockets[0]!.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(749);
    expect(mock.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.sockets).toHaveLength(2);

    // Recovery interval must not bypass pending reconnectTimer; 2nd consecutive 1006
    // triggers reauthenticate(true) and still respects exponential backoff (0.75 * 2000 = 1500ms).
    mock.sockets[1]!.onclose?.({ code: 1006 });
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1500);
    expect(mock.sockets).toHaveLength(3);

    // Pause reconnects while tab is hidden
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    mock.sockets[2]!.onopen?.(); // resets consecutive failure counter
    mock.sockets[2]!.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mock.sockets).toHaveLength(3);
    randomSpy.mockRestore();
  });
});
