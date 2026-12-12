import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchReviewPage, submitRecharge } from './client';

const json = (data: unknown) =>
  new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('wallet API client', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { cookie: 'edu_csrf=test-csrf' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('forwards channel filter query parameter in fetchReviewPage when provided', async () => {
    const fetcher = vi.fn(async () =>
      json({ requests: [], pagination: { page: 1, pageSize: 10, total: 0 } }),
    );
    vi.stubGlobal('fetch', fetcher);

    await fetchReviewPage('PENDING', 1, 10, 'ali', '2026-10-01', 'INSTAPAY');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = String((fetcher.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('/admin/recharge-requests?');
    expect(url).toContain('status=PENDING');
    expect(url).toContain('search=ali');
    expect(url).toContain('date=2026-10-01');
    expect(url).toContain('channel=INSTAPAY');
  });

  it('omits channel query parameter in fetchReviewPage when empty', async () => {
    const fetcher = vi.fn(async () =>
      json({ requests: [], pagination: { page: 2, pageSize: 20, total: 0 } }),
    );
    vi.stubGlobal('fetch', fetcher);

    await fetchReviewPage('', 2, 20, '', '');
    const url = String((fetcher.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('page=2');
    expect(url).toContain('pageSize=20');
    expect(url).not.toContain('channel=');
    expect(url).not.toContain('status=');
  });

  it('submits recharge payload with idempotencyKey and CSRF header', async () => {
    const fetcher = vi.fn(async () => json({ id: 'req-1', status: 'PENDING' }));
    vi.stubGlobal('fetch', fetcher);

    const result = await submitRecharge({
      amountPiastres: 10000,
      channel: 'INSTAPAY',
      reference: 'REF-1',
      senderName: 'Student',
      senderPhone: '+201000000000',
      transferDate: '2026-10-01',
      proofFilename: 'receipt.jpg',
      proofMime: 'image/jpeg',
      proofBase64: 'AAAA',
      idempotencyKey: 'idem-key-123',
    });

    expect(result.id).toBe('req-1');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/wallet/recharge-requests');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('x-csrf-token')).toBe('test-csrf');
    expect(JSON.parse(String(init.body))).toMatchObject({ idempotencyKey: 'idem-key-123' });
  });
});
