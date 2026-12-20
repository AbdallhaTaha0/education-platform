import { afterEach, describe, expect, it, vi } from 'vitest';

const expired = () => new Response(JSON.stringify({ error: { code: 'SESSION_EXPIRED' } }), { status: 401 });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('shared-cookie session refresh', () => {
  it('serializes two tabs and rotates the shared credential only once', async () => {
    let queue = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: vi.fn((_name, action) => {
      const task = queue.then(action);
      queue = task.then(() => undefined, () => undefined);
      return task;
    }) } });
    const cookie = { cookie: 'edu_csrf=old' };
    vi.stubGlobal('document', cookie);
    let renewed = false, rotations = 0, initialRequests = 0;
    let release!: () => void;
    const bothRequested = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
      if (path === '/api/auth/me') return renewed ? new Response('{}') : expired();
      if (path === '/api/auth/refresh') {
        rotations++;
        expect(new Headers(init.headers).get('x-csrf-token')).toBe('old');
        renewed = true; cookie.cookie = 'edu_csrf=new';
        return new Response('{}');
      }
      if (!renewed) {
        if (++initialRequests === 2) release();
        await bothRequested;
        return expired();
      }
      expect(new Headers(init.headers).get('x-csrf-token')).toBe('new');
      return new Response('{"ok":true}');
    }));
    vi.resetModules(); const tabA = await import('./auth');
    vi.resetModules(); const tabB = await import('./auth');
    const results = await Promise.all([
      tabA.apiFetch('/complete', { method: 'POST', body: {}, retryOnAuth: true }),
      tabB.apiFetch('/sync', { method: 'POST', body: {}, retryOnAuth: true }),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(rotations).toBe(1);
  });

  it('does not rotate again for a delayed 401 after shared cookies are renewed', async () => {
    vi.stubGlobal('document', { cookie: 'edu_csrf=new' });
    let calls = 0;
    const fetch = vi.fn(async (path: string) => {
      if (path === '/api/auth/me') return new Response('{}');
      return ++calls === 1 ? expired() : new Response('{}');
    });
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    await apiFetch('/course');
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/course', '/api/auth/me', '/api/course']);
  });

  it('does not renew or retry a revoked session', async () => {
    vi.stubGlobal('document', { cookie: 'edu_csrf=old' });
    const fetch = vi.fn(async (path: string) => path === '/api/auth/me'
      ? new Response('{"error":{"code":"SESSION_REVOKED"}}', { status: 401 }) : expired());
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    await expect(apiFetch('/course')).rejects.toMatchObject({ status: 401 });
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/course', '/api/auth/me']);
  });

  it('skips refresh on TOKEN_MISSING when no edu_csrf cookie is set (anonymous visitor)', async () => {
    vi.stubGlobal('document', { cookie: '' });
    const fetch = vi.fn(async (_path: string) => new Response(
      JSON.stringify({ error: { code: 'TOKEN_MISSING', message: 'Authentication is required.' } }),
      { status: 401 },
    ));
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    await expect(apiFetch('/auth/me', { retryOnAuth: true })).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_MISSING',
    });
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me']);
  });

  it('still refreshes on TOKEN_MISSING when edu_csrf cookie is present (expired access cookie)', async () => {
    const cookie = { cookie: 'edu_csrf=active-csrf' };
    vi.stubGlobal('document', cookie);
    let refreshed = false;
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/auth/me') {
        return refreshed
          ? new Response(JSON.stringify({ data: { user: { id: 'u1' } } }))
          : new Response(JSON.stringify({ error: { code: 'TOKEN_MISSING' } }), { status: 401 });
      }
      if (path === '/api/auth/refresh') {
        expect(new Headers(init?.headers).get('x-csrf-token')).toBe('active-csrf');
        refreshed = true;
        cookie.cookie = 'edu_csrf=rotated-csrf';
        return new Response('{}');
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    const body = await apiFetch<{ data: { user: { id: string } } }>('/auth/me', { retryOnAuth: true });
    expect(body).toEqual({ data: { user: { id: 'u1' } } });
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/me',
      '/api/auth/me',
      '/api/auth/refresh',
      '/api/auth/me',
    ]);
  });

  it('rebinds CSRF via /auth/csrf and retries refresh once when refresh returns 403 CSRF_INVALID', async () => {
    const cookie = { cookie: 'edu_csrf=stale-csrf' };
    vi.stubGlobal('document', cookie);
    let refreshed = false;
    let refreshAttempts = 0;
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/auth/me') {
        return refreshed
          ? new Response(JSON.stringify({ data: { user: { id: 'u1' } } }))
          : expired();
      }
      if (path === '/api/auth/csrf') {
        cookie.cookie = 'edu_csrf=rebound-csrf';
        return new Response('{"data":{"ok":true}}');
      }
      if (path === '/api/auth/refresh') {
        refreshAttempts++;
        const sent = new Headers(init?.headers).get('x-csrf-token');
        if (refreshAttempts === 1) {
          expect(sent).toBe('stale-csrf');
          return new Response(JSON.stringify({ error: { code: 'CSRF_INVALID' } }), { status: 403 });
        }
        expect(sent).toBe('rebound-csrf');
        refreshed = true;
        cookie.cookie = 'edu_csrf=rotated-csrf';
        return new Response('{}');
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    const body = await apiFetch<{ data: { user: { id: string } } }>('/auth/me', { retryOnAuth: true });
    expect(body).toEqual({ data: { user: { id: 'u1' } } });
    expect(refreshAttempts).toBe(2);
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/me',
      '/api/auth/me',
      '/api/auth/refresh',
      '/api/auth/csrf',
      '/api/auth/refresh',
      '/api/auth/me',
    ]);
  });

  it('classifies network failures as NETWORK_ERROR without retrying writes', async () => {
    vi.stubGlobal('document', { cookie: 'edu_csrf=csrf' });
    const fetch = vi.fn(async () => { throw new TypeError('offline'); });
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    await expect(apiFetch('/submit', { method: 'POST', body: {}, retryOnAuth: true }))
      .rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('classifies request timeouts as TIMEOUT_ERROR without retrying writes', async () => {
    vi.stubGlobal('document', { cookie: 'edu_csrf=csrf' });
    const fetch = vi.fn((_path: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));
    vi.stubGlobal('fetch', fetch);
    const { apiFetch } = await import('./auth');
    await expect(apiFetch('/slow', { method: 'POST', body: {}, timeoutMs: 15 }))
      .rejects.toMatchObject({ code: 'TIMEOUT_ERROR', status: 0 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
