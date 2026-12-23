import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('admin Cloudflare Access redirect handling', () => {
  it('sends redirect: manual for /admin/* requests and leaves non-admin requests unchanged', async () => {
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { apiFetch } = await import('./auth');
    await apiFetch('/admin/summary');
    await apiFetch('/catalog/courses');

    const adminInit = fetchMock.mock.calls[0]?.[1];
    const publicInit = fetchMock.mock.calls[1]?.[1];
    expect(adminInit?.redirect).toBe('manual');
    expect(publicInit?.redirect).toBeUndefined();
    expect('redirect' in (publicInit ?? {})).toBe(false);
  });

  it('throws CLOUDFLARE_ACCESS_REQUIRED on opaque redirect, notifies listeners, and resets on 200', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ type: 'opaqueredirect', status: 0, ok: false } as Response)
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const {
      ApiError,
      apiFetch,
      isAdminAccessRequired,
      subscribeAdminAccessRequired,
    } = await import('./auth');

    const listener = vi.fn();
    const unsubscribe = subscribeAdminAccessRequired(listener);

    expect(isAdminAccessRequired()).toBe(false);

    await expect(apiFetch('/admin/summary')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'CLOUDFLARE_ACCESS_REQUIRED',
    });
    expect(isAdminAccessRequired()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    await expect(apiFetch('/admin/summary')).resolves.toEqual({ ok: true });
    expect(isAdminAccessRequired()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    // Ensure ApiError class is properly instantiated
    await fetchMock.mockResolvedValueOnce({ type: 'opaqueredirect', status: 0, ok: false } as Response);
    try {
      await apiFetch('/admin/users');
      expect.unreachable('Expected CLOUDFLARE_ACCESS_REQUIRED error');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as InstanceType<typeof ApiError>).code).toBe('CLOUDFLARE_ACCESS_REQUIRED');
    }

    unsubscribe();
  });

  it('builds sanitized same-origin /api/admin/access-entry URLs', async () => {
    const { buildAdminAccessEntryUrl } = await import('./auth');

    expect(buildAdminAccessEntryUrl('ar', '#/admin/packages?tab=active')).toBe(
      '/api/admin/access-entry?lang=ar&returnTo=%23%2Fadmin%2Fpackages',
    );
    expect(buildAdminAccessEntryUrl('en', '#/admin/courses/abc-123')).toBe(
      '/api/admin/access-entry?lang=en&returnTo=%23%2Fadmin%2Fcourses%2Fabc-123',
    );
    expect(buildAdminAccessEntryUrl('ar', 'https://evil.com')).toBe(
      '/api/admin/access-entry?lang=ar&returnTo=%23%2Fadmin%2Fsummary',
    );
    expect(buildAdminAccessEntryUrl('en', '#/dashboard')).toBe(
      '/api/admin/access-entry?lang=en&returnTo=%23%2Fadmin%2Fsummary',
    );
  });
});
