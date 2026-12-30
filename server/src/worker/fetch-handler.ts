import { handleNotificationsWebSocket } from '../modules/notifications/realtime-do.js';
import { HTML_CSP } from '../modules/seo/router.js';
import { dispatchExpress } from './bridge.js';
import {
  D1_BOOKMARK_COOKIE,
  getIsolateRuntime,
  readD1BookmarkCookie,
  requestStorage,
  type ExecutionContextLike,
  type WorkerEnv,
} from './runtime.js';
import { isSsrPath } from './ssr.js';

export async function handleWorkerFetch(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContextLike,
  ssrAssetVersion: string,
): Promise<Response> {
  const url = new URL(request.url);
  // Canonicalize www -> apex so Google indexes a single host and avoids duplicate content.
  if (url.hostname === 'www.fayqedu.com') {
    const targetPath = url.pathname === '/' ? '/ar' : url.pathname;
    return Response.redirect(`https://fayqedu.com${targetPath}${url.search}`, 301);
  }

  const cookieHeader = request.headers.get('cookie') ?? '';
  const hasAuthCookie =
    cookieHeader.includes('edu_access=') || cookieHeader.includes('edu_refresh=');
  const isMutating =
    request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS';
  const usePrimaryD1 =
    hasAuthCookie ||
    isMutating ||
    url.pathname.startsWith('/api/auth/') ||
    url.pathname === '/api/notifications/ws';
  const bookmark = usePrimaryD1 ? 'first-primary' : readD1BookmarkCookie(cookieHeader);
  return requestStorage.run({ env, ctx, bookmark }, async () => {
    try {
      const clientIp = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';

    // 1. Native WebSocket upgrade for per-user realtime notifications
    if (url.pathname === '/api/notifications/ws') {
      const { config, cache, prisma } = getIsolateRuntime(env);
      const wsLimit = await cache.checkRateLimit('notifications-ws', clientIp, {
        windowSec: 60,
        max: 60,
      });
      if (!wsLimit.allowed) {
        return new Response(
          JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json',
              'cache-control': 'no-store',
              'retry-after': String(wsLimit.retryAfterSec),
            },
          },
        );
      }
      return handleNotificationsWebSocket(request, {
        prisma,
        cache,
        jwtSecret: config.jwtSecret,
        ...(config.jwtSecretPrevious ? { jwtSecretPrevious: config.jwtSecretPrevious } : {}),
        authIssuer: config.authIssuer,
        authAudience: config.authAudience,
        allowedOrigins: config.allowedOrigins,
        userRealtimeDo: env.USER_REALTIME_DO,
      });
    }

    // 2. Platform API routes (/api/* -> /*)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/seo' || url.pathname.startsWith('/api/seo/')) {
        const seo404Headers: Record<string, string> = {
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex',
          'X-Content-Type-Options': 'nosniff',
        };
        if (url.protocol === 'https:') {
          seo404Headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
        }
        return new Response('Not found', {
          status: 404,
          headers: seo404Headers,
        });
      }
      const coverVersion = url.searchParams.get('v')?.trim() ?? '';
      const isCoverImage =
        request.method === 'GET' &&
        (/^\/api\/catalog\/courses\/[^/]+\/cover$/.test(url.pathname) ||
          /^\/api\/catalog\/packages\/[^/]+\/cover$/.test(url.pathname) ||
          /^\/api\/catalog\/exams\/[^/]+\/cover$/.test(url.pathname)) &&
        coverVersion.length >= 8;
      const isPublicCatalogGet =
        request.method === 'GET' &&
        (url.pathname === '/api/features' ||
          url.pathname === '/api/catalog/courses' ||
          url.pathname === '/api/catalog/packages' ||
          url.pathname === '/api/catalog/exams' ||
          /^\/api\/catalog\/packages\/[^/]+$/.test(url.pathname) ||
          url.pathname === '/api/catalog/subjects' ||
          url.pathname === '/api/catalog/teachers' ||
          url.pathname === '/api/support/contact' ||
          /^\/api\/catalog\/courses\/[^/]+$/.test(url.pathname) ||
          /^\/api\/catalog\/courses\/[^/]+\/preview$/.test(url.pathname) ||
          /^\/api\/catalog\/courses\/[^/]+\/outline$/.test(url.pathname) ||
          /^\/api\/catalog\/plans\/[^/]+$/.test(url.pathname));
      const cacheablePublicApi = isCoverImage || isPublicCatalogGet;
      type EdgeCacheLike = {
        match(req: Request): Promise<Response | undefined>;
        put(req: Request, res: Response): Promise<void>;
      };
      const edgeCaches = (globalThis as unknown as { caches?: { default?: EdgeCacheLike } }).caches;
      const edgeCache = cacheablePublicApi ? edgeCaches?.default : undefined;
      const cacheKey = cacheablePublicApi ? new Request(url.toString(), { method: 'GET' }) : null;
      if (edgeCache && cacheKey) {
        const cached = await edgeCache.match(cacheKey).catch(() => undefined);
        if (cached) return cached;
      }

      const { app } = getIsolateRuntime(env);
      const stripped = url.pathname.slice(4) || '/';
      const isStreamableResourceDownload =
        request.method === 'GET' &&
        Boolean(env.MEDIA_BUCKET) &&
        /^\/learning\/resources\/[^/]+\/download$/.test(stripped);
      const response = await dispatchExpress(
        app,
        request,
        `${stripped}${url.search}`,
        clientIp,
        isStreamableResourceDownload ? { 'x-fayq-r2-stream-handoff': '1' } : undefined,
      );
      const headers = new Headers(response.headers);
      let responseBody: ConstructorParameters<typeof Response>[0] = response.body;
      let responseStatus = response.status;
      const r2Key = headers.get('x-fayq-r2-key');
      headers.delete('x-fayq-r2-key');
      if (isStreamableResourceDownload && response.status === 200) {
        const mediaBucket = env.MEDIA_BUCKET as
          | { get(key: string): Promise<{ body: ConstructorParameters<typeof Response>[0]; size?: number } | null> }
          | undefined;
        if (r2Key && mediaBucket) {
          let obj: { body: ConstructorParameters<typeof Response>[0]; size?: number } | null = null;
          try {
            obj = await mediaBucket.get(r2Key);
          } catch {
            obj = null;
          }
          if (!obj) {
            const errHeaders: Record<string, string> = {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
              'x-robots-tag': 'noindex',
              'x-content-type-options': 'nosniff',
            };
            if (url.protocol === 'https:') {
              errHeaders['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
            }
            return new Response(
              JSON.stringify({
                error: { code: 'MATERIAL_STORAGE_UNAVAILABLE', message: 'Material file unavailable.' },
              }),
              { status: 503, headers: errHeaders },
            );
          }
          headers.delete('content-length');
          if (typeof obj.size === 'number') {
            headers.set('Content-Length', String(obj.size));
          }
          responseBody = obj.body;
        }
      }
      if (cacheablePublicApi && response.status === 200) {
        headers.set(
          'Cache-Control',
          isCoverImage
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=30, stale-while-revalidate=60',
        );
      } else {
        headers.set('Cache-Control', 'no-store');
      }
      if (!isCoverImage) {
        headers.set('X-Robots-Tag', 'noindex');
      }
      headers.set('X-Content-Type-Options', 'nosniff');
      if (url.protocol === 'https:') {
        headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      // Persist D1 session bookmark across requests on non-cacheable API responses
      // so read-your-writes holds across Cloudflare D1 read replicas.
      if (!cacheablePublicApi) {
        const nextBookmark = requestStorage.getStore()?.d1Session?.getBookmark?.();
        if (nextBookmark && /^[A-Za-z0-9._-]{1,128}$/.test(nextBookmark)) {
          const secureAttr = url.protocol === 'https:' ? '; Secure' : '';
          headers.append(
            'Set-Cookie',
            `${D1_BOOKMARK_COOKIE}=${nextBookmark}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=60${secureAttr}`,
          );
        }
      }
      const finalRes = new Response(responseBody, { status: responseStatus, headers });
      if (edgeCache && cacheKey && response.status === 200) {
        ctx.waitUntil(edgeCache.put(cacheKey, finalRes.clone()).catch(() => undefined));
      }
      return finalRes;
    }

    // 3. Public bilingual SSR & SEO routes (with 60s versioned edge cache for anonymous 200 HTML GETs)
    if (isSsrPath(url.pathname)) {
      type EdgeCacheLike = {
        match(req: Request): Promise<Response | undefined>;
        put(req: Request, res: Response): Promise<void>;
      };
      const edgeCaches = (globalThis as unknown as { caches?: { default?: EdgeCacheLike } }).caches;
      const edgeCache = edgeCaches?.default;
      const isMetaEndpoint = url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt';
      const canEdgeCache =
        Boolean(edgeCache) &&
        request.method === 'GET' &&
        !url.search &&
        !isMetaEndpoint &&
        url.pathname !== '/';
      const cacheUrl = canEdgeCache ? new URL(url.toString()) : null;
      if (cacheUrl) cacheUrl.searchParams.set('__v', ssrAssetVersion);
      const cacheKey = cacheUrl ? new Request(cacheUrl.toString(), { method: 'GET' }) : null;
      if (edgeCache && cacheKey) {
        const cached = await edgeCache.match(cacheKey).catch(() => undefined);
        if (cached) {
          const cachedHeaders = new Headers(cached.headers);
          cachedHeaders.set('Cache-Control', 'no-cache, must-revalidate');
          return new Response(cached.body, { status: cached.status, headers: cachedHeaders });
        }
      }
      const { app } = getIsolateRuntime(env);
      const seoPath = url.pathname === '/' ? '/seo/' : `/seo${url.pathname}`;
      const response = await dispatchExpress(app, request, `${seoPath}${url.search}`, clientIp);
      const headers = new Headers(response.headers);
      headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      const isRedirect = response.status >= 300 && response.status < 400;
      if (!isRedirect && !(isMetaEndpoint && response.status === 200)) {
        headers.set('Cache-Control', 'no-cache, must-revalidate');
      }
      if (url.protocol === 'https:') {
        headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      const finalRes = new Response(response.body, { status: response.status, headers });
      if (edgeCache && cacheKey && response.status === 200) {
        const edgeHeaders = new Headers(headers);
        edgeHeaders.set('Cache-Control', 'public, max-age=60');
        ctx.waitUntil(
          edgeCache
            .put(cacheKey, new Response(finalRes.clone().body, { status: finalRes.status, headers: edgeHeaders }))
            .catch(() => undefined),
        );
      }
      return finalRes;
    }

    // 4. Static hashed assets served from edge ASSETS binding
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      if (url.protocol === 'https:') {
        headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      const contentType = (assetRes.headers.get('content-type') ?? '').toLowerCase();
      if (url.pathname.startsWith('/assets/') && assetRes.ok) {
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (contentType.includes('text/html')) {
        headers.set('Content-Security-Policy', HTML_CSP);
        headers.set('Cache-Control', 'no-cache, must-revalidate');
      } else if (assetRes.ok) {
        headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      }
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }

    return new Response('Not found', { status: 404 });
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'worker_unhandled_error',
          path: url.pathname,
          err: err instanceof Error ? err.message : String(err),
        }),
      );
      if (url.pathname.startsWith('/api/')) {
        return new Response(
          JSON.stringify({ error: { code: 'SERVICE_ERROR', message: 'Internal server error.' } }),
          {
            status: 500,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
              'x-content-type-options': 'nosniff',
            },
          },
        );
      }
      return new Response('Service temporarily unavailable.', {
        status: 500,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    }
  });
}
