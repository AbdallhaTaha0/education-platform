import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  assertSafeStorageKey,
  setWorkerR2BucketResolver,
  StorageClient,
  type R2BucketLike,
} from '../../src/infra/storage.js';
import { CloudflareCache } from '../../src/infra/cache.js';
import { reconcileMaterialObjects } from '../../src/modules/learning/materials/service.js';
import { cleanupExpiredProofs } from '../../src/modules/wallet/cleanup/service.js';
import { syncLessonMedia } from '../../src/modules/catalog/media/syncService.js';
import { runDeletionCycle } from '../../src/modules/catalog/deletion/reconciler.js';
import { loadConfig } from '../../src/config.js';

const testCfg = {
  endpoint: 'https://r2.example.com',
  region: 'auto',
  accessKeyId: 'AKIA_TEST',
  secretAccessKey: 'SECRET_TEST',
  bucket: 'fayq-test',
  forcePathStyle: true,
  timeoutMs: 1000,
  maxRetries: 0,
};

describe('R2, KV & Backups Hardening', () => {
  afterEach(() => {
    setWorkerR2BucketResolver(() => undefined);
    vi.restoreAllMocks();
  });

  describe('R2-12 & R2-15: StorageClient hybrid native R2, traversal guard, status mapping, presign', () => {
    it('rejects leading slash and .. path traversal keys', () => {
      expect(() => assertSafeStorageKey('/etc/passwd')).toThrow(/Invalid storage object key/);
      expect(() => assertSafeStorageKey('resources/../secret')).toThrow(/Invalid storage object key/);
      expect(() => assertSafeStorageKey('')).toThrow(/Invalid storage object key/);
      expect(assertSafeStorageKey('lesson-videos/abc-123')).toBe('lesson-videos/abc-123');
    });

    it('routes CRUD through native R2 binding when resolver returns a bucket', async () => {
      const put = vi.fn().mockResolvedValue(undefined);
      const get = vi.fn().mockResolvedValue({
        size: 3,
        httpMetadata: { contentType: 'text/plain' },
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      });
      const head = vi.fn().mockResolvedValue({ size: 3, httpMetadata: { contentType: 'text/plain' } });
      const del = vi.fn().mockResolvedValue(undefined);
      const bucket: R2BucketLike = { put, get, head, delete: del };
      setWorkerR2BucketResolver(() => bucket);

      const client = new StorageClient(testCfg);
      await client.putObject('resources/l1/f1', new Uint8Array([1, 2, 3]), 'text/plain');
      expect(put).toHaveBeenCalledWith('resources/l1/f1', expect.any(Uint8Array), {
        httpMetadata: { contentType: 'text/plain' },
      });

      const obj = await client.getObject('resources/l1/f1');
      expect(obj.contentLength).toBe(3);
      expect(obj.contentType).toBe('text/plain');

      const meta = await client.headObject('resources/l1/f1');
      expect(meta).toEqual({ contentType: 'text/plain', contentLength: 3 });

      await client.deleteObject('resources/l1/f1');
      expect(del).toHaveBeenCalledWith('resources/l1/f1');
    });

    it('maps raw native R2 errors to 503 STORAGE_SERVER, timeouts to 503 STORAGE_TIMEOUT, and retries boundedly', async () => {
      const failingBucket: R2BucketLike = {
        put: vi.fn().mockRejectedValue(new Error('R2 internal put failure')),
        get: vi.fn().mockRejectedValue(new Error('R2 internal get failure')),
        delete: vi.fn().mockRejectedValue(new Error('R2 internal delete failure')),
        head: vi.fn().mockRejectedValue(new Error('R2 internal head failure')),
      };
      setWorkerR2BucketResolver(() => failingBucket);

      const client = new StorageClient({ ...testCfg, maxRetries: 0 });
      await expect(client.putObject('a/b', new Uint8Array([1]), 'text/plain')).rejects.toMatchObject({
        status: 503,
        code: 'STORAGE_SERVER',
      });
      await expect(client.getObject('a/b')).rejects.toMatchObject({ status: 503, code: 'STORAGE_SERVER' });
      await expect(client.deleteObject('a/b')).rejects.toMatchObject({ status: 503, code: 'STORAGE_SERVER' });
      await expect(client.headObject('a/b')).rejects.toMatchObject({ status: 503, code: 'STORAGE_SERVER' });

      // Timeout mapping
      const hangingBucket: R2BucketLike = {
        put: vi.fn().mockImplementation(() => new Promise(() => undefined)),
        get: vi.fn().mockImplementation(() => new Promise(() => undefined)),
        delete: vi.fn().mockImplementation(() => new Promise(() => undefined)),
        head: vi.fn().mockImplementation(() => new Promise(() => undefined)),
      };
      setWorkerR2BucketResolver(() => hangingBucket);
      const fastTimeoutClient = new StorageClient({ ...testCfg, timeoutMs: 25, maxRetries: 0 });
      await expect(fastTimeoutClient.headObject('a/b')).rejects.toMatchObject({
        status: 503,
        code: 'STORAGE_TIMEOUT',
      });

      // Bounded retry succeeds on second attempt; ApiError (404 / oversized) is never retried
      const flakyHead = vi
        .fn()
        .mockRejectedValueOnce(new Error('transient R2 blip'))
        .mockResolvedValueOnce({ size: 42, httpMetadata: { contentType: 'application/pdf' } });
      const missingGet = vi.fn().mockResolvedValue(null);
      const oversizedGet = vi.fn().mockResolvedValue({
        size: 10_485_761,
        httpMetadata: { contentType: 'application/octet-stream' },
        arrayBuffer: async () => new ArrayBuffer(0),
      });
      setWorkerR2BucketResolver(() => ({
        put: vi.fn().mockResolvedValue(undefined),
        get: missingGet,
        delete: vi.fn().mockResolvedValue(undefined),
        head: flakyHead,
      }));
      const retryClient = new StorageClient({ ...testCfg, maxRetries: 1, timeoutMs: 500 });
      await expect(retryClient.headObject('a/b')).resolves.toEqual({
        contentType: 'application/pdf',
        contentLength: 42,
      });
      expect(flakyHead).toHaveBeenCalledTimes(2);

      await expect(retryClient.getObject('missing/key')).rejects.toMatchObject({
        status: 404,
        code: 'STORAGE_NOT_FOUND',
      });
      expect(missingGet).toHaveBeenCalledTimes(1);

      setWorkerR2BucketResolver(() => ({
        put: vi.fn().mockResolvedValue(undefined),
        get: oversizedGet,
        delete: vi.fn().mockResolvedValue(undefined),
        head: vi.fn().mockResolvedValue(null),
      }));
      await expect(retryClient.getObject('huge/key')).rejects.toMatchObject({
        status: 503,
        code: 'STORAGE_MALFORMED',
      });
      expect(oversizedGet).toHaveBeenCalledTimes(1);
    });

    it('maps 401/403 to STORAGE_UNAUTHORIZED and 412 to STORAGE_CONFLICT on SigV4 HTTP', async () => {
      const client = new StorageClient(testCfg);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));
      await expect(client.getObject('a/b')).rejects.toMatchObject({ code: 'STORAGE_UNAUTHORIZED' });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Precondition', { status: 412 }));
      await expect(client.putObject('a/b', new Uint8Array([1]), 'video/mp4')).rejects.toMatchObject({
        code: 'STORAGE_CONFLICT',
      });
    });

    it('binds response-cache-control into canonical signed query when requested', () => {
      const client = new StorageClient(testCfg);
      const url = new URL(
        client.presign('GET', 'lesson-videos/v1', 900, undefined, {
          responseCacheControl: 'private, no-store',
        }),
      );
      expect(url.searchParams.get('response-cache-control')).toBe('private, no-store');
      expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('R2-03 & R2-11: reconcileMaterialObjects conditional PENDING claim', () => {
    it('does NOT delete R2 object when conditional PENDING -> DELETE claim returns 0', async () => {
      const nowMs = Date.now();
      const deleteObject = vi.fn();
      const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
      const prisma = {
        materialObject: {
          findMany: vi.fn().mockResolvedValue([
            { storageKey: 'essay/race-key', state: 'PENDING', updatedAt: new Date(nowMs - 7200_000) },
          ]),
          // Simulates submitAssessment committing PENDING -> COMMITTED right before claim
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          deleteMany,
        },
      } as unknown as PrismaClient;

      const deleted = await reconcileMaterialObjects({
        prisma,
        storage: { deleteObject } as never,
        now: () => nowMs,
      });
      expect(deleted).toBe(0);
      expect(deleteObject).not.toHaveBeenCalled();
      expect(deleteMany).not.toHaveBeenCalled();
    });

    it('deletes R2 object and DB row for DELETE_REQUIRED rows', async () => {
      const nowMs = Date.now();
      const deleteObject = vi.fn().mockResolvedValue(undefined);
      const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
      const prisma = {
        materialObject: {
          findMany: vi.fn().mockResolvedValue([
            { storageKey: 'resources/l1/old', state: 'DELETE_REQUIRED', updatedAt: new Date(nowMs) },
          ]),
          updateMany: vi.fn(),
          deleteMany,
        },
      } as unknown as PrismaClient;

      const deleted = await reconcileMaterialObjects({
        prisma,
        storage: { deleteObject } as never,
        now: () => nowMs,
      });
      expect(deleted).toBe(1);
      expect(deleteObject).toHaveBeenCalledWith('resources/l1/old');
      expect(deleteMany).toHaveBeenCalledWith({
        where: { storageKey: 'resources/l1/old', state: { in: ['DELETE', 'DELETE_REQUIRED'] } },
      });
    });
  });

  describe('R2-05: cleanupExpiredProofs error isolation + MaterialObject cleanup', () => {
    it('continues cleaning remaining proofs when one R2 delete fails and removes MaterialObject row', async () => {
      const deleteObject = vi
        .fn()
        .mockRejectedValueOnce(new Error('R2_503'))
        .mockResolvedValueOnce(undefined);
      const matDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
      const tx = {
        rechargeProof: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        materialObject: { deleteMany: matDeleteMany },
        auditEvent: { create: vi.fn().mockResolvedValue({}) },
      };
      const prisma = {
        rechargeProof: {
          findMany: vi.fn().mockResolvedValue([
            { requestId: 'req-1', storageKey: 'recharge-proofs/req-1' },
            { requestId: 'req-2', storageKey: 'recharge-proofs/req-2' },
          ]),
        },
        $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      } as unknown as PrismaClient;

      const summary = await cleanupExpiredProofs(prisma, 100, 'system', { deleteObject } as never);
      expect(summary).toEqual({ examined: 2, cleared: 1 });
      expect(matDeleteMany).toHaveBeenCalledWith({ where: { storageKey: 'recharge-proofs/req-2' } });
    });
  });

  describe('R2-08: syncLessonMedia validates MIME and size before marking READY', () => {
    it('rejects non-video MIME and marks FAILED instead of READY', async () => {
      const lessonId = '11111111-1111-4111-8111-111111111111';
      const mappingUpdate = vi.fn().mockResolvedValue({ status: 'FAILED', durationSeconds: null });
      const prisma = {
        lesson: {
          findUnique: vi.fn().mockResolvedValue({
            id: lessonId,
            inheritedMediaId: null,
            media: {
              id: 'm-1',
              assetId: 'asset-1',
              status: 'UPLOAD_PENDING',
              uploadCompletedAt: null,
              durationSeconds: null,
            },
          }),
        },
        mediaMapping: { update: mappingUpdate },
        auditEvent: { create: vi.fn().mockResolvedValue({}) },
      } as unknown as PrismaClient;

      const cfg = loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: 'file:test.db',
        REDIS_URL: 'cloudflare://kv',
        AUTH_ISSUER: 'test',
        AUTH_AUDIENCE: 'test',
        AUTH_JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        CSRF_SECRET: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
        ALLOWED_ORIGINS: 'http://localhost:8080',
        STORAGE_ENDPOINT: 'https://r2.example.com',
        STORAGE_REGION: 'auto',
        STORAGE_ACCESS_KEY_ID: 'AKIA',
        STORAGE_SECRET_ACCESS_KEY: 'SECRET',
        STORAGE_BUCKET: 'bucket',
      });

      const bucket: R2BucketLike = {
        head: vi.fn().mockResolvedValue({ size: 1024, httpMetadata: { contentType: 'text/html' } }),
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn().mockResolvedValue(undefined),
      };
      setWorkerR2BucketResolver(() => bucket);

      await syncLessonMedia(prisma, cfg, () => null, 'admin-1', lessonId);
      expect(mappingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED', errorCategory: 'MEDIA_INVALID' }),
        }),
      );
      expect(bucket.delete).toHaveBeenCalledWith('lesson-videos/asset-1');
    });
  });

  describe('R2-14: CloudflareCache tombstone 0-KV-write & NaN TTL guard', () => {
    it('performs 0 KV writes on setTombstone and guards NaN TTL in set()', async () => {
      const put = vi.fn().mockResolvedValue(undefined);
      const cache = new CloudflareCache(
        { get: vi.fn(), put, delete: vi.fn() },
        { acquire: vi.fn(), release: vi.fn(), withLocks: vi.fn() },
      );

      await cache.setTombstone('sess-1', 300);
      expect(put).not.toHaveBeenCalled();
      expect(await cache.hasTombstone('sess-1')).toBe(true);

      await cache.set('k-nan', 'v', 'EX', Number.NaN);
      expect(put).toHaveBeenCalledWith('k-nan', 'v', { expirationTtl: 900 });
    });
  });

  describe('R2-20 & R2-11: deletion reconciler persists COMPLETED for null drmAssetId & skips COMPLETED', () => {
    it('marks null drmAssetId asset COMPLETED and does not re-delete already COMPLETED assets', async () => {
      const opId = '22222222-2222-4222-8222-222222222222';
      const assetUpdate = vi.fn().mockResolvedValue({});
      const opUpdate = vi.fn().mockResolvedValue({});
      const deleteObject = vi.fn();
      const prisma = {
        catalogDeletionOperation: {
          findUnique: vi.fn().mockResolvedValue({
            id: opId,
            status: 'PENDING',
            assets: [
              { id: 'a-done', drmAssetId: 'v1', externalAssetId: 'e1', drmDeletionId: null, lastState: 'COMPLETED' },
              { id: 'a-null', drmAssetId: null, externalAssetId: 'e2', drmDeletionId: null, lastState: 'PENDING' },
            ],
          }),
          update: opUpdate,
        },
        catalogDeletionAsset: { update: assetUpdate, count: vi.fn().mockResolvedValue(0) },
      } as unknown as PrismaClient;

      const redis = {
        acquireLease: vi.fn().mockResolvedValue(true),
        renewLease: vi.fn().mockResolvedValue(true),
        isLeaseOwner: vi.fn().mockResolvedValue(true),
        releaseLease: vi.fn().mockResolvedValue(undefined),
      };

      await runDeletionCycle(prisma, null, { deleteObject } as never, redis as never, opId);
      expect(deleteObject).not.toHaveBeenCalled();
      expect(assetUpdate).toHaveBeenCalledTimes(1);
      expect(assetUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'a-null' },
          data: expect.objectContaining({ lastState: 'COMPLETED' }),
        }),
      );
    });
  });

  describe('R2-01 & R2-18: backup scripts hygiene', () => {
    it('backup-d1.ps1 uses --remote and d1-backup.yml omits plaintext GitHub artifact upload', () => {
      const ps1 = readFileSync(resolve(__dirname, '../../../scripts/backup-d1.ps1'), 'utf8');
      const yml = readFileSync(resolve(__dirname, '../../../.github/workflows/d1-backup.yml'), 'utf8');
      expect(ps1).toContain('--remote');
      expect(yml).not.toContain('actions/upload-artifact');
      expect(yml).toContain('wrangler r2 object put');
    });
  });
});
