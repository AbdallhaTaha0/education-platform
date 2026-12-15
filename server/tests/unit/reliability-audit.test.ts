import { describe, expect, it, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import { MutexDurableObject, LocalAsyncMutex } from '../../src/infra/locks-do.js';
import { StorageClient } from '../../src/infra/storage.js';
import { sanitizeForLog } from '../../src/logger.js';
import pinoShim from '../../src/infra/pino-shim.js';
import { requestIdMiddleware } from '../../src/middleware/requestId.js';
import { checkPostgres } from '../../src/infra/postgres.js';
import { CloudflareCache } from '../../src/infra/cache.js';

describe('Reliability & concurrency regression tests', () => {
  it('MutexDurableObject prevents cold-start double acquisition under concurrent requests', async () => {
    let resolveStorage!: (value: { holderToken: string; leaseExpiresAt: number }) => void;
    const storageGate = new Promise<{ holderToken: string; leaseExpiresAt: number }>((resolve) => {
      resolveStorage = resolve;
    });
    const getSpy = vi.fn(() => storageGate);
    const putSpy = vi.fn(async () => undefined);
    const mutex = new MutexDurableObject({ storage: { get: getSpy, put: putSpy } }, {});

    const reqA = mutex.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ttlMs: 30_000 }),
      }),
    );
    const reqB = mutex.fetch(
      new Request('https://mutex.internal/acquire', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ttlMs: 30_000 }),
      }),
    );

    // Persisted lock is still active in storage.
    resolveStorage({ holderToken: 'existing-holder', leaseExpiresAt: Date.now() + 20_000 });
    const [resA, resB] = await Promise.all([reqA, reqB]);

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(resA.status).toBe(423);
    expect(resB.status).toBe(423);
    expect(putSpy).not.toHaveBeenCalled();
  });

  it('LocalAsyncMutex wakes waiters when an unreleased lease expires', async () => {
    const mutex = new LocalAsyncMutex();
    await mutex.acquire('k-expire', 40);
    const started = Date.now();
    const secondToken = await mutex.acquire('k-expire', 1000);
    const elapsed = Date.now() - started;
    expect(secondToken).toBeTruthy();
    expect(elapsed).toBeGreaterThanOrEqual(30);
    expect(elapsed).toBeLessThan(500);
    await mutex.release('k-expire', secondToken);
  });

  it('StorageClient returns 404 STORAGE_NOT_FOUND on missing GET object and STORAGE_TIMEOUT on abort', async () => {
    const client = new StorageClient({
      endpoint: 'https://r2.example.com',
      region: 'auto',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      bucket: 'test-bucket',
      forcePathStyle: true,
      timeoutMs: 30,
      maxRetries: 0,
    });

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = vi.fn(async () => new Response(null, { status: 404 })) as typeof fetch;
      await expect(client.getObject('missing/key.pdf')).rejects.toMatchObject({
        status: 404,
        code: 'STORAGE_NOT_FOUND',
      });

      globalThis.fetch = vi.fn(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      ) as typeof fetch;
      await expect(client.getObject('slow/key.pdf')).rejects.toMatchObject({
        status: 503,
        code: 'STORAGE_TIMEOUT',
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('pino-shim filters levels, redacts child bindings, adds ISO timestamp, and serializes BigInt safely', () => {
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (msg: string) => logs.push(msg);
    try {
      const base = pinoShim({ level: 'info', base: { service: 'test' } });
      base.debug({ secret: 'should-not-log' }, 'debug hidden');
      const child = base.child({ apiKey: 'raw-secret-123', rev: 42n });
      child.info({ sequence: 99n }, 'hello');
    } finally {
      console.log = origLog;
    }
    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0]!);
    expect(parsed.level).toBe('info');
    expect(parsed.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parsed.apiKey).toBe('[Redacted]');
    expect(parsed.rev).toBe('42');
    expect(parsed.sequence).toBe('99');
  });

  it('sanitizeForLog redacts short reset-token URLs and requestIdMiddleware rejects unsafe headers', () => {
    const shortResetUrl = 'https://fayqedu.com/#/reset-password?token=abc123def456';
    expect(sanitizeForLog(shortResetUrl)).toBe('[Redacted]');

    const headers: Record<string, string> = {};
    const req = {
      header: () => 'bad\r\nid with spaces',
      requestId: '',
    } as unknown as Parameters<typeof requestIdMiddleware>[0];
    const res = {
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
    } as unknown as Parameters<typeof requestIdMiddleware>[1];
    requestIdMiddleware(req, res, () => undefined);
    expect(req.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers['x-request-id']).toBe(req.requestId);
  });

  it('checkPostgres(null) reports down and CloudflareCache.ping() probes KV', async () => {
    const dbCheck = await checkPostgres(null);
    expect(dbCheck.status).toBe('down');

    const kvGet = vi.fn(async () => null);
    const cache = new CloudflareCache(
      {
        get: kvGet,
        put: async () => undefined,
        delete: async () => undefined,
      },
      new LocalAsyncMutex(),
    );
    expect(await cache.ping()).toBe('PONG');
    expect(kvGet).toHaveBeenCalledWith('health:ping');
  });

  it('100 concurrent entity-lock operations serialize cleanly with measured latency & memory', async () => {
    const mutex = new LocalAsyncMutex();
    let balance = 10_000;
    let successes = 0;
    let insufficient = 0;
    const latencies: number[] = [];
    const memBefore = process.memoryUsage();
    const startAll = performance.now();

    await Promise.all(
      Array.from({ length: 100 }, async () => {
        const t0 = performance.now();
        await mutex.withLocks(['wallet:stress-user'], async () => {
          // Simulate async I/O inside critical section
          await Promise.resolve();
          if (balance >= 500) {
            balance -= 500;
            successes += 1;
          } else {
            insufficient += 1;
          }
        });
        latencies.push(performance.now() - t0);
      }),
    );

    const totalMs = performance.now() - startAll;
    const memAfter = process.memoryUsage();
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)]!;
    const p95 = latencies[Math.floor(latencies.length * 0.95)]!;
    const p99 = latencies[Math.floor(latencies.length * 0.99)]!;

    expect(balance).toBe(0);
    expect(successes).toBe(20);
    expect(insufficient).toBe(80);
    expect(totalMs).toBeLessThan(5000);
    expect(p99).toBeGreaterThanOrEqual(p95);
    expect(p95).toBeGreaterThanOrEqual(p50);
    // Emit structured benchmark metrics for the audit report
    console.info(
      JSON.stringify({
        benchmark: '100-concurrent-wallet-locks',
        totalMs: Number(totalMs.toFixed(2)),
        throughputOpsPerSec: Number(((100 / Math.max(totalMs, 0.1)) * 1000).toFixed(1)),
        p50Ms: Number(p50.toFixed(2)),
        p95Ms: Number(p95.toFixed(2)),
        p99Ms: Number(p99.toFixed(2)),
        heapDeltaKb: Math.round((memAfter.heapUsed - memBefore.heapUsed) / 1024),
        rssMb: Number((memAfter.rss / (1024 * 1024)).toFixed(1)),
      }),
    );
  });
});
