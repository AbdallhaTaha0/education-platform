import { apiFetch, ApiError, readCsrfCookie } from '../../auth';
import type { InboxStore } from './inbox';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

/**
 * Native WebSocket client for Cloudflare UserRealtimeDurableObject
 * (`/api/notifications/ws`), passing the CSRF synchronizer token via
 * `Sec-WebSocket-Protocol` subprotocols (`fayq.realtime`, `fayq.csrf.<token>`)
 * rather than the URL query string, with exponential backoff reconnect
 * and automatic HTTP polling fallback when WebSockets are unavailable.
 */
export function connectInbox(
  store: InboxStore,
  connection: (state: ConnectionState) => void,
  authFailed: (code: string) => void,
  onSignal?: () => void,
) {
  let disposed = false;
  let refreshing = false;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let ws: WebSocket | null = null;
  let attempt = 0;
  let consecutiveHandshakeFailures = 0;
  let openedCurrentSocket = false;
  let hasConnectedOnce = false;

  const synchronize = () => {
    dirty = true;
    if (timer || disposed) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!disposed && dirty) {
        dirty = false;
        store.synchronize();
      }
    }, 100);
  };

  async function reauthenticate(fromHandshakeFailure = false) {
    if (disposed || refreshing) return;
    refreshing = true;
    try {
      const me = await apiFetch<{
        data?: { user?: { role?: string; mustChangePassword?: boolean; legalConsentAt?: string | null } };
      }>('/auth/me');
      if (!disposed) {
        const user = me?.data?.user;
        if (user?.mustChangePassword || (user?.role === 'STUDENT' && !user.legalConsentAt)) {
          connection('disconnected');
          return;
        }
        store.synchronize();
        consecutiveHandshakeFailures = 0;
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
          const old = ws;
          ws = null;
          old.onclose = null;
          old.close();
        }
        if (fromHandshakeFailure || attempt > 0) {
          scheduleReconnect();
        } else {
          openSocket();
        }
      }
    } catch (error) {
      if (
        !disposed &&
        error instanceof ApiError &&
        (error.status === 401 || (error.status === 403 && error.code === 'ACCOUNT_DISABLED'))
      ) {
        authFailed(error.code);
      } else if (!disposed) {
        scheduleReconnect();
      }
    } finally {
      refreshing = false;
    }
  }

  function scheduleReconnect() {
    if (disposed || reconnectTimer) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const maxDelay = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
    const delay = Math.max(250, Math.floor(maxDelay * (0.5 + Math.random() * 0.5)));
    attempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      if (
        !disposed &&
        navigator.onLine &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        openSocket();
      }
    }, delay);
  }

  function openSocket() {
    if (disposed || typeof WebSocket === 'undefined') return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    openedCurrentSocket = false;
    const csrf = readCsrfCookie() ?? '';
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/api/notifications/ws`;
    const protocols = csrf ? ['fayq.realtime', `fayq.csrf.${csrf}`] : ['fayq.realtime'];
    connection('connecting');
    try {
      const socket = new WebSocket(wsUrl, protocols);
      ws = socket;
      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        openedCurrentSocket = true;
        attempt = 0;
        consecutiveHandshakeFailures = 0;
        connection('connected');
        if (hasConnectedOnce) {
          synchronize();
        }
        hasConnectedOnce = true;
      };
      socket.onmessage = (event) => {
        if (disposed || typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data) as { event?: string; data?: Record<string, unknown> };
          if (msg.event === 'notifications:changed') {
            const sig = msg.data;
            if (
              sig &&
              sig.schemaVersion === 1 &&
              typeof sig.revision === 'string' &&
              /^\d{1,20}$/.test(sig.revision)
            ) {
              synchronize();
              onSignal?.();
            }
          } else if (msg.event === 'notifications:reauthenticate') {
            void reauthenticate();
          } else if (msg.event === 'assessment:completed') {
            const subId = msg.data?.submissionId;
            if (
              typeof subId === 'string' &&
              /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(subId)
            ) {
              window.dispatchEvent(new CustomEvent('fayq-assessment-completed', { detail: subId }));
            }
          }
        } catch {
          // Ignore malformed messages.
        }
      };
      socket.onerror = () => {
        if (!disposed) connection('disconnected');
      };
      socket.onclose = (ev) => {
        if (ws === socket) ws = null;
        if (disposed) return;
        connection('disconnected');
        if (ev.code === 1008) {
          void reauthenticate();
        } else if (ev.code === 4000) {
          scheduleReconnect();
        } else if (ev.code === 1006 && !openedCurrentSocket) {
          consecutiveHandshakeFailures += 1;
          if (consecutiveHandshakeFailures >= 2) {
            void reauthenticate(true);
          } else {
            scheduleReconnect();
          }
        } else {
          scheduleReconnect();
        }
      };
    } catch {
      connection('disconnected');
      scheduleReconnect();
    }
  }

  const recovery = setInterval(() => {
    if (disposed || !navigator.onLine || document.visibilityState !== 'visible') return;
    const isConnected = ws !== null && ws.readyState === WebSocket.OPEN;
    if (isConnected) return;
    store.synchronize();
    if (!reconnectTimer && (!ws || ws.readyState === WebSocket.CLOSED)) openSocket();
  }, 60_000);

  const onVisibility = () => {
    if (disposed || !navigator.onLine || document.visibilityState !== 'visible') return;
    const isConnected = ws !== null && ws.readyState === WebSocket.OPEN;
    if (!isConnected) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      store.synchronize();
      if (!ws || ws.readyState === WebSocket.CLOSED) openSocket();
    }
  };
  const onOnline = () => {
    if (disposed) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    attempt = 0;
    consecutiveHandshakeFailures = 0;
    store.synchronize();
    if (!ws || ws.readyState === WebSocket.CLOSED) openSocket();
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', onOnline);
  }

  openSocket();

  return () => {
    disposed = true;
    clearInterval(recovery);
    clearTimeout(timer);
    clearTimeout(reconnectTimer);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onOnline);
    }
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
      ws = null;
    }
  };
}
