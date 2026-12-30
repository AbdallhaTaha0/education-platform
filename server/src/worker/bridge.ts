import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import type { createApp } from '../app.js';

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
const UPLOAD_MAX_BODY_BYTES = 12 * 1024 * 1024;

function maxBodyBytesForPath(pathAndQuery: string): number {
  const pathname = pathAndQuery.split('?')[0] ?? '';
  if (
    pathname === '/wallet/recharge-requests' ||
    pathname.startsWith('/wallet/recharge-requests/') ||
    pathname.includes('/essay-image') ||
    pathname.includes('/question-image') ||
    /^\/admin\/exams\/[^/]+\/cover$/i.test(pathname) ||
    /^\/assessments\/.+\/essay/i.test(pathname) ||
    /^\/admin\/learning\/lessons\/[^/]+\/resources$/i.test(pathname)
  ) {
    return UPLOAD_MAX_BODY_BYTES;
  }
  return DEFAULT_MAX_BODY_BYTES;
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return Buffer.alloc(0);
  }
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!request.body) {
    const ab = await request.arrayBuffer();
    return ab.byteLength > maxBytes ? null : Buffer.from(ab);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
}

/**
 * Bridge a Fetch API Request into the single modular Express application
 * and collect its HTTP status, headers, and body into a Fetch API Response.
 */
export async function dispatchExpress(
  app: ReturnType<typeof createApp>,
  request: Request,
  pathAndQuery: string,
  clientIp: string,
  internalHeaders?: Record<string, string>,
): Promise<Response> {
  const maxBytes = maxBodyBytesForPath(pathAndQuery);
  const bodyBuf = await readBoundedBody(request, maxBytes);
  if (bodyBuf === null) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds allowed size.' },
      }),
      { status: 413, headers: { 'content-type': 'application/json' } },
    );
  }

  return new Promise<Response>((resolve, reject) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: clientIp, configurable: true });
    const req = new IncomingMessage(socket);
    if (req.socket && !req.socket.remoteAddress) {
      try {
        Object.defineProperty(req.socket, 'remoteAddress', { value: clientIp, configurable: true });
      } catch {
        // Ignore if read-only in runtime shim
      }
    }
    Object.defineProperty(req, 'ip', { value: clientIp, configurable: true, writable: true });
    req.method = request.method;
    req.url = pathAndQuery;
    req.headers = {};
    request.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      // Never trust client-supplied internal Cloudflare or stream-handoff metadata headers.
      if (lower.startsWith('x-fayq-cf-') || lower === 'x-fayq-r2-stream-handoff') return;
      req.headers[lower] = value;
    });
    if (internalHeaders) {
      for (const [key, value] of Object.entries(internalHeaders)) {
        req.headers[key.toLowerCase()] = value;
      }
    }
    const cf = (request as Request & { cf?: { asn?: unknown; country?: unknown; city?: unknown } }).cf;
    if (cf && typeof cf === 'object') {
      if (typeof cf.asn === 'number' && Number.isInteger(cf.asn) && cf.asn > 0) {
        req.headers['x-fayq-cf-asn'] = String(cf.asn);
      }
      if (typeof cf.country === 'string' && cf.country.trim().length > 0) {
        req.headers['x-fayq-cf-country'] = cf.country.trim().slice(0, 8);
      }
      if (typeof cf.city === 'string' && cf.city.trim().length > 0) {
        req.headers['x-fayq-cf-city'] = cf.city.trim().slice(0, 64);
      }
    }
    if (bodyBuf.length > 0 && !req.headers['content-length']) {
      req.headers['content-length'] = String(bodyBuf.length);
    }

    // Feed body buffer directly into IncomingMessage without allocating a throwaway Readable.
    if (bodyBuf.length > 0) {
      req.push(bodyBuf);
    }
    req.push(null);

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return origWrite(chunk as string, ...(rest as []));
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const headers = new Headers();
      for (const [key, val] of Object.entries(res.getHeaders())) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          for (const v of val) headers.append(key, String(v));
        } else {
          headers.set(key, String(val));
        }
      }
      const status = res.statusCode || 200;
      const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);
      resolve(new Response(body, { status, headers }));
      return origEnd(chunk as string, ...(rest as []));
    }) as typeof res.end;

    try {
      (app as unknown as (req: IncomingMessage, res: ServerResponse) => void)(req, res);
    } catch (err) {
      reject(err);
    }
  });
}
