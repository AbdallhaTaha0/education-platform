/**
 * Platform-owned private object storage client (S3-compatible).
 *
 * Separate from DRM-owned video storage. Server-side credentials only.
 * Used for protected lesson resources and the no-DRM lesson-video path.
 * Buckets stay private. Direct browser transfers use short-lived signed URLs
 * minted only after the backend authorizes the operation.
 */

import { createHash, createHmac } from 'node:crypto';
import { ApiError } from '../modules/identity/errors.js';
import type { ServerConfig } from '../config.js';
import { getLogger, sanitizeForLog } from '../logger.js';

export type StorageErrorCategory =
  | 'STORAGE_UNCONFIGURED'
  | 'STORAGE_TIMEOUT'
  | 'STORAGE_NETWORK'
  | 'STORAGE_UNAUTHORIZED'
  | 'STORAGE_NOT_FOUND'
  | 'STORAGE_CONFLICT'
  | 'STORAGE_VALIDATION'
  | 'STORAGE_SERVER'
  | 'STORAGE_MALFORMED'
  | 'STORAGE_UNKNOWN';

export interface R2ObjectLike {
  size: number;
  httpMetadata?: { contentType?: string };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  put(key: string, value: ArrayBuffer | ArrayBufferView | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  head(key: string): Promise<{ size: number; httpMetadata?: { contentType?: string } } | null>;
  delete(keys: string | string[]): Promise<void>;
}

let workerR2BucketResolver: (() => R2BucketLike | undefined) | null = null;

/** Register a per-request resolver for Cloudflare Workers native `env.MEDIA_BUCKET` binding. */
export function setWorkerR2BucketResolver(resolver: () => R2BucketLike | undefined): void {
  workerR2BucketResolver = resolver;
}

export function assertSafeStorageKey(key: string): string {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.startsWith('/') ||
    key.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(key) ||
    key.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    throw new ApiError(400, 'STORAGE_VALIDATION', 'Invalid storage object key.');
  }
  return key;
}

export interface StorageAdapterConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
  timeoutMs: number;
  maxRetries: number;
}

export function resolveStorageAdapterConfig(config: ServerConfig): StorageAdapterConfig | null {
  const { storageEndpoint, storageRegion, storageAccessKeyId, storageSecretAccessKey, storageBucket } = config;
  if (
    storageEndpoint === undefined ||
    storageRegion === undefined ||
    storageAccessKeyId === undefined ||
    storageSecretAccessKey === undefined ||
    storageBucket === undefined
  ) {
    return null;
  }
  return {
    endpoint: storageEndpoint.replace(/\/+$/, ''),
    region: storageRegion,
    accessKeyId: storageAccessKeyId,
    secretAccessKey: storageSecretAccessKey,
    bucket: storageBucket,
    forcePathStyle: true,
    timeoutMs: config.storageRequestTimeoutMs ?? 5000,
    maxRetries: config.storageMaxRetries ?? 2,
  };
}

/** SigV4 signs the actual bucket path, headers and original binary payload.
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
 */
export class StorageClient {
  constructor(private readonly cfg: StorageAdapterConfig) {}

  /** Short-lived S3-compatible URL for direct browser transfer of private media. */
  presign(
    method: 'GET' | 'PUT',
    key: string,
    expiresSeconds: number,
    contentType?: string,
    opts?: { responseCacheControl?: string },
  ): string {
    assertSafeStorageKey(key);
    const encode = (part: string) => encodeURIComponent(part).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const endpoint = new URL(this.cfg.endpoint);
    if (endpoint.search || endpoint.hash || endpoint.username || endpoint.password) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Invalid storage endpoint.');
    if (!Number.isSafeInteger(expiresSeconds) || expiresSeconds < 1 || expiresSeconds > 3600) throw new ApiError(500, 'STORAGE_UNKNOWN', 'Invalid signed URL lifetime.');
    const path = `${endpoint.pathname.replace(/\/$/, '')}/${encode(this.cfg.bucket)}/${key.split('/').map(encode).join('/')}`;
    const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const date = stamp.slice(0, 8);
    const scope = `${date}/${this.cfg.region}/s3/aws4_request`;
    const signedHeaders = method === 'PUT' ? 'content-type;host;if-none-match' : 'host';
    const params: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${this.cfg.accessKeyId}/${scope}`],
      ['X-Amz-Date', stamp],
      ['X-Amz-Expires', String(expiresSeconds)],
      ['X-Amz-SignedHeaders', signedHeaders],
    ];
    if (method === 'GET' && opts?.responseCacheControl) {
      params.push(['response-cache-control', opts.responseCacheControl]);
    }
    const canonicalQuery = params.map(([k, v]) => [encode(k), encode(v)] as const).sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');
    const canonicalHeaders = `${method === 'PUT' ? `content-type:${contentType?.trim() ?? ''}\n` : ''}host:${endpoint.host}\n${method === 'PUT' ? 'if-none-match:*\n' : ''}`;
    const canonicalRequest = `${method}\n${path}\n${canonicalQuery}\n${canonicalHeaders}\n${signedHeaders}\nUNSIGNED-PAYLOAD`;
    const stringToSign = `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${createHash('sha256').update(canonicalRequest).digest('hex')}`;
    let signing = createHmac('sha256', `AWS4${this.cfg.secretAccessKey}`).update(date).digest();
    for (const value of [this.cfg.region, 's3', 'aws4_request']) signing = createHmac('sha256', signing).update(value).digest();
    const signature = createHmac('sha256', signing).update(stringToSign).digest('hex');
    return `${endpoint.origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  private async request(method: string, key: string, body?: Uint8Array, contentType?: string): Promise<{ body: Uint8Array; contentType: string; contentLength: number; missing: boolean }> {
    assertSafeStorageKey(key);
    const encode = (part: string) => encodeURIComponent(part).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const endpoint = new URL(this.cfg.endpoint);
    if (endpoint.search || endpoint.hash || endpoint.username || endpoint.password) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Invalid storage endpoint.');
    const path = `${endpoint.pathname.replace(/\/$/, '')}/${encode(this.cfg.bucket)}/${key.split('/').map(encode).join('/')}`;
    const url = `${endpoint.origin}${path}`;
    const bytes = body === undefined ? undefined : (Buffer.isBuffer(body) ? body : Buffer.from(body.buffer, body.byteOffset, body.byteLength));
    const hash = createHash('sha256').update(bytes ?? Buffer.alloc(0)).digest('hex');
    for (let attempt = 0; attempt <= this.cfg.maxRetries; attempt++) {
      if (attempt) {
        const base = 150 * 2 ** (attempt - 1);
        const jitter = Math.floor(base * (0.75 + Math.random() * 0.5));
        await new Promise(r => setTimeout(r, jitter));
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
      try {
        const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
        const date = stamp.slice(0, 8);
        const headers: Record<string, string> = { host: endpoint.host, 'x-amz-date': stamp, 'x-amz-content-sha256': hash, ...(contentType ? { 'content-type': contentType } : {}) };
        const names = Object.keys(headers).sort();
        const signed = names.join(';');
        const canonical = [method, path, '', names.map(k => `${k}:${headers[k].trim()}\n`).join(''), signed, hash].join('\n');
        const scope = `${date}/${this.cfg.region}/s3/aws4_request`;
        let signing = createHmac('sha256', `AWS4${this.cfg.secretAccessKey}`).update(date).digest();
        for (const value of [this.cfg.region, 's3', 'aws4_request']) signing = createHmac('sha256', signing).update(value).digest();
        const signature = createHmac('sha256', signing).update(`AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${createHash('sha256').update(canonical).digest('hex')}`).digest('hex');
        headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
        // Workers fetch rejects redirect:'error'; 'manual' keeps redirects unfollowed (3xx fails the !res.ok check below).
        const res = await fetch(url, { method, headers, body: bytes, signal: controller.signal, redirect: 'manual' });
        if (res.status === 404 && (method === 'DELETE' || method === 'HEAD')) {
          await res.body?.cancel();
          return { body: new Uint8Array(), contentType: '', contentLength: 0, missing: true };
        }
        if (res.status === 404 && method === 'GET') {
          await res.body?.cancel();
          throw new ApiError(404, 'STORAGE_NOT_FOUND', 'Private storage object not found.');
        }
        if (!res.ok) {
          await res.body?.cancel();
          if ((res.status >= 500 || res.status === 429) && attempt < this.cfg.maxRetries) continue;
          if (res.status === 401 || res.status === 403) {
            throw new ApiError(502, 'STORAGE_UNAUTHORIZED', 'Private storage authorization failed.');
          }
          if (res.status === 400) {
            throw new ApiError(400, 'STORAGE_VALIDATION', 'Private storage rejected the request.');
          }
          if (res.status === 412) {
            throw new ApiError(412, 'STORAGE_CONFLICT', 'Private storage precondition failed.');
          }
          throw new ApiError(503, 'STORAGE_SERVER', 'Private storage request failed.');
        }
        const chunks: Uint8Array[] = [];
        let size = 0;
        if (res.body) {
          const reader = res.body.getReader();
          try {
            while (true) {
              const part = await reader.read();
              if (part.done) break;
              size += part.value.length;
              if (size > 10_485_760) { await reader.cancel(); throw new ApiError(503, 'STORAGE_MALFORMED', 'Private storage response exceeds limit.'); }
              chunks.push(part.value);
            }
          } finally { reader.releaseLock(); }
        }
        return { body: Buffer.concat(chunks), contentType: res.headers.get('content-type') ?? 'application/octet-stream', contentLength: method === 'HEAD' ? Number(res.headers.get('content-length') ?? 0) : size, missing: false };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        if (attempt === this.cfg.maxRetries) {
          throw new ApiError(
            503,
            isTimeout ? 'STORAGE_TIMEOUT' : 'STORAGE_NETWORK',
            isTimeout ? 'Private storage request timed out.' : 'Private storage request failed.',
          );
        }
      } finally { clearTimeout(timer); }
    }
    throw new ApiError(503, 'STORAGE_NETWORK', 'Private storage request failed.');
  }
  private nativeBucket(): R2BucketLike | undefined {
    try {
      return workerR2BucketResolver?.();
    } catch {
      return undefined;
    }
  }

  private async runNative<T>(fn: () => Promise<T>, retryable: boolean): Promise<T> {
    const maxAttempts = retryable ? this.cfg.maxRetries : 0;
    for (let attempt = 0; attempt <= maxAttempts; attempt++) {
      if (attempt) {
        const base = 150 * 2 ** (attempt - 1);
        const jitter = Math.floor(base * (0.75 + Math.random() * 0.5));
        await new Promise((r) => setTimeout(r, jitter));
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            const timeoutErr = new Error('Native R2 operation timed out.');
            timeoutErr.name = 'AbortError';
            reject(timeoutErr);
          }, this.cfg.timeoutMs);
        });
        return await Promise.race([fn(), timeoutPromise]);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        if (attempt === maxAttempts) {
          throw new ApiError(
            503,
            isTimeout ? 'STORAGE_TIMEOUT' : 'STORAGE_SERVER',
            isTimeout ? 'Private storage request timed out.' : 'Private storage request failed.',
          );
        }
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
    throw new ApiError(503, 'STORAGE_SERVER', 'Private storage request failed.');
  }

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    assertSafeStorageKey(key);
    const bucket = this.nativeBucket();
    if (bucket) {
      await this.runNative(() => bucket.put(key, body, { httpMetadata: { contentType } }), true);
      return;
    }
    await this.request('PUT', key, body, contentType);
  }

  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string; contentLength: number }> {
    assertSafeStorageKey(key);
    const bucket = this.nativeBucket();
    if (bucket) {
      return this.runNative(async () => {
        const obj = await bucket.get(key);
        if (!obj) throw new ApiError(404, 'STORAGE_NOT_FOUND', 'Private storage object not found.');
        if (obj.size > 10_485_760) throw new ApiError(503, 'STORAGE_MALFORMED', 'Private storage response exceeds limit.');
        const buf = new Uint8Array(await obj.arrayBuffer());
        return {
          body: buf,
          contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream',
          contentLength: buf.byteLength,
        };
      }, true);
    }
    return this.request('GET', key);
  }

  async deleteObject(key: string): Promise<void> {
    assertSafeStorageKey(key);
    const bucket = this.nativeBucket();
    if (bucket) {
      await this.runNative(() => bucket.delete(key), true);
      return;
    }
    await this.request('DELETE', key);
  }

  async headObject(key: string): Promise<{ contentType: string; contentLength: number } | null> {
    assertSafeStorageKey(key);
    const bucket = this.nativeBucket();
    if (bucket) {
      return this.runNative(async () => {
        const head = await bucket.head(key);
        if (!head) return null;
        return {
          contentType: head.httpMetadata?.contentType ?? 'application/octet-stream',
          contentLength: head.size,
        };
      }, true);
    }
    const result = await this.request('HEAD', key);
    return result.missing ? null : result;
  }
}
export function createStorageClient(config: ServerConfig): StorageClient | null {
  const cfg = resolveStorageAdapterConfig(config);
  return cfg ? new StorageClient(cfg) : null;
}
