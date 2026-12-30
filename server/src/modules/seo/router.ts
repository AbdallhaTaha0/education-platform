import { Router } from 'express';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import {
  listPublishedCourses,
  listPublishedCoursesBounded,
  getPublishedCourseBySlug,
} from '../catalog/courses/service';
import { listPackages, memberInclude, publicPackageView } from '../catalog/packages';
import { getPublicExamBySlug, listPublicExams } from '../exams/service';
import type { SeoSettings } from './config';

export interface SiteData {
  lang: 'ar' | 'en';
  path: string;
  page: 'home' | 'courses' | 'course-detail' | 'package' | 'exam-detail' | 'support' | 'about' | 'delivery' | 'terms' | 'privacy' | 'refunds' | 'not-found';
  pageNumber: number;
  pageSize: number;
  origin?: string;
  indexing: boolean;
  courses?: Awaited<ReturnType<typeof listPublishedCourses>>;
  packages?: ReturnType<typeof publicPackageView>[];
  exams?: Awaited<ReturnType<typeof listPublicExams>>;
  course?: Awaited<ReturnType<typeof getPublishedCourseBySlug>>;
  pkg?: ReturnType<typeof publicPackageView>;
  exam?: NonNullable<Awaited<ReturnType<typeof getPublicExamBySlug>>>;
  contact?: { email: string; phone: string; addressAr?: string | null; addressEn?: string | null; version: number } | null;
}
export type SiteRenderer = (data: SiteData) => Promise<string>;
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export const safeJson = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
let template: Promise<string> | undefined;
let edgeSsrBundle: {
  html: string;
  renderPublicPage: (data: SiteData) => { head: string; body: string };
} | null = null;

export function setEdgeSsrBundle(bundle: {
  html: string;
  renderPublicPage: (data: SiteData) => { head: string; body: string };
}): void {
  edgeSsrBundle = bundle;
}

function resolveRenderPaths(): { htmlPath: string; ssrPath: string } {
  const candidates = [
    {
      htmlPath: resolve(process.cwd(), 'public-render', 'index.html'),
      ssrPath: resolve(process.cwd(), 'public-render', 'entry-server.mjs'),
    },
    {
      htmlPath: resolve(process.cwd(), '..', 'client', 'dist', 'index.html'),
      ssrPath: resolve(process.cwd(), '..', 'client', 'dist-ssr', 'entry-server.mjs'),
    },
    {
      htmlPath: resolve(process.cwd(), 'client', 'dist', 'index.html'),
      ssrPath: resolve(process.cwd(), 'client', 'dist-ssr', 'entry-server.mjs'),
    },
  ];
  for (const c of candidates) {
    if (existsSync(c.htmlPath) && existsSync(c.ssrPath)) return c;
  }
  return candidates[0]!;
}

export async function renderSite(data: SiteData): Promise<string> {
  let rendered: { head: string; body: string };
  let html: string;
  if (edgeSsrBundle) {
    rendered = edgeSsrBundle.renderPublicPage(data);
    html = edgeSsrBundle.html;
  } else {
    const { htmlPath, ssrPath } = resolveRenderPaths();
    // Node 22 runtime loads the bundled, private React SSR module; it has no top-level await.
    const { renderPublicPage } = require(ssrPath) as {
      renderPublicPage: (data: SiteData) => { head: string; body: string };
    };
    template ??= readFile(htmlPath, 'utf8').catch((err) => {
      template = undefined;
      throw err;
    });
    rendered = renderPublicPage(data);
    html = await template;
  }
  html = html.replace(
    /<title>[\s\S]*?<\/title>|<meta\b[^>]*(?:name=["'](?:description|robots|twitter:[^"']+)["']|property=["']og:[^"']+["'])[^>]*>/gi,
    '',
  );
  if (data.lang === 'en') {
    html = html.replace(/<link\b[^>]*rel=["']preload["'][^>]*cairo-arabic[^>]*>/gi, '');
  }
  html = html.replace(
    /<html[^>]*>/,
    '<html lang="' + data.lang + '" dir="' + (data.lang === 'ar' ? 'rtl' : 'ltr') + '" data-theme="dark">',
  );
  return html
    .replace('</head>', () => rendered.head + '</head>')
    .replace('<div id="root"></div>', () => '<div id="root">' + rendered.body + '</div>')
    .replace(
      '</body>',
      () =>
        '<script id="public-page-data" type="application/json">' +
        safeJson(data) +
        '</script></body>',
    );
}

export const HTML_CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.r2.cloudflarestorage.com; media-src 'self' blob: https://*.r2.cloudflarestorage.com; font-src 'self' data:; connect-src 'self' wss: https://*.r2.cloudflarestorage.com https://cloudflareinsights.com https://static.cloudflareinsights.com; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

export function createSeoRouter(
  prisma: PrismaClient,
  settings: SeoSettings,
  render: SiteRenderer = renderSite,
): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Frame-Options', 'DENY');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.set('Content-Security-Policy', HTML_CSP);
    next();
  });
  router.get('/robots.txt', (_req, res) => {
    res
      .set('Cache-Control', 'public, max-age=300')
      .type('text/plain')
      .send(
        settings.indexing
          ? 'User-agent: *\nAllow: /\nAllow: /api/catalog/courses/*/cover\nAllow: /api/catalog/packages/*/cover\nAllow: /api/catalog/exams/*/cover\nDisallow: /api/\nDisallow: /seo/\nSitemap: ' +
              settings.origin +
              '/sitemap.xml\n'
          : 'User-agent: *\nDisallow: /\n',
      );
  });
  router.get('/sitemap.xml', async (_req, res) => {
    try {
      if (!settings.indexing || !settings.origin) {
        res
          .status(503)
          .type('text/plain')
          .send('Sitemap is disabled until a public HTTPS origin and indexing are configured.');
        return;
      }
      const [courses, packages, exams] = await Promise.all([
        prisma.course.findMany({
          where: { status: 'PUBLISHED', deletionRequestedAt: null },
          select: { slug: true, updatedAt: true },
          orderBy: { updatedAt: 'desc' },
          take: 500,
        }),
        prisma.coursePackage.findMany({
          where: { status: 'PUBLISHED' },
          include: memberInclude,
          orderBy: { updatedAt: 'desc' },
          take: 500,
        }),
        typeof prisma.comprehensiveExam?.findMany === 'function'
          ? prisma.comprehensiveExam.findMany({
              where: { status: 'PUBLISHED' },
              select: { slug: true, updatedAt: true },
              orderBy: { updatedAt: 'desc' },
              take: 500,
            })
          : Promise.resolve([]),
      ]);
      const lastmodByPath = new Map<string, string>();
      for (const c of courses) {
        if (c.updatedAt) {
          lastmodByPath.set('/courses/' + encodeURIComponent(c.slug), c.updatedAt.toISOString());
        }
      }
      for (const p of packages) {
        if (p.updatedAt) {
          lastmodByPath.set('/package/' + p.id, p.updatedAt.toISOString());
        }
      }
      for (const ex of exams) {
        if (ex.updatedAt) {
          lastmodByPath.set('/exam/' + encodeURIComponent(ex.slug), ex.updatedAt.toISOString());
        }
      }
      const routes = [
        '',
        '/courses',
        '/support',
        '/about',
        '/delivery',
        '/terms',
        '/privacy',
        '/refunds',
        ...courses.map((c) => '/courses/' + encodeURIComponent(c.slug)),
        ...packages.filter((p) => publicPackageView(p).available).map((p) => '/package/' + p.id),
        ...exams.map((ex) => '/exam/' + encodeURIComponent(ex.slug)),
      ];
      const pageCount = Math.max(1, Math.ceil(courses.length / 10));
      for (let page = 2; page <= pageCount; page++) routes.push('/courses?page=' + page);
      const entries = ['ar', 'en'].flatMap((lang) =>
        routes.map((path) => ({
          url: settings.origin + '/' + lang + path,
          lastmod: lastmodByPath.get(path),
        })),
      );
      if (entries.length > 50000) {
        res.status(503).type('text/plain').send('Sitemap index required for this catalog size.');
        return;
      }
      const seen = new Set<string>();
      const uniqueEntries = entries.filter((e) => !seen.has(e.url) && (seen.add(e.url), true));
      res
        .set('Cache-Control', 'public, max-age=300')
        .type('application/xml')
        .send(
          '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            uniqueEntries
              .map(
                (entry) =>
                  '<url><loc>' +
                  escape(entry.url) +
                  '</loc>' +
                  (entry.lastmod ? '<lastmod>' + escape(entry.lastmod) + '</lastmod>' : '') +
                  '</url>',
              )
              .join('') +
            '</urlset>',
        );
    } catch {
      res.status(503).type('text/plain').send('Public sitemap temporarily unavailable.');
    }
  });
  router.get('/', (_req, res) => {
    res.removeHeader('X-Robots-Tag');
    res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.redirect(308, '/ar');
  });
  router.get('*', async (req, res) => {
    const pathname = req.path;
    if (pathname.startsWith('//') || pathname.startsWith('/\\')) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const normalized = pathname
      .replace(/\/{2,}/g, '/')
      .replace(/\/+$/, '')
      .replace(/^\/(AR|EN)(?=\/|$)/i, (match) => match.toLowerCase())
      .replace(/^\/(ar|en)\/package\/([0-9a-f-]{36})$/i, (match) => match.toLowerCase());
    if (
      normalized !== pathname &&
      normalized &&
      normalized.startsWith('/') &&
      !normalized.startsWith('//') &&
      !normalized.startsWith('/\\')
    ) {
      res.removeHeader('X-Robots-Tag');
      res.redirect(
        308,
        normalized + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''),
      );
      return;
    }
    const packagesList = /^\/(?:(ar|en)\/)?(packages|exams)$/i.exec(normalized);
    if (packagesList) {
      const targetLang = packagesList[1]?.toLowerCase() || 'ar';
      const targetPath = `/${targetLang}/courses`;
      res.removeHeader('X-Robots-Tag');
      res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      res.redirect(
        308,
        targetPath + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''),
      );
      return;
    }
    const complianceAlias = /^\/(?:(ar|en)\/)?(shipping|contact|contact-us|about-us)$/i.exec(normalized);
    if (complianceAlias) {
      const targetLang = complianceAlias[1]?.toLowerCase() || 'ar';
      const alias = complianceAlias[2]!.toLowerCase();
      const targetSlug = alias === 'shipping' ? 'delivery' : alias === 'about-us' ? 'about' : 'support';
      const targetPath = `/${targetLang}/${targetSlug}`;
      res.removeHeader('X-Robots-Tag');
      res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      res.redirect(
        308,
        targetPath + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''),
      );
      return;
    }
    const unprefixed = /^\/(courses(?:\/[^/]+)?|exam\/[^/]+|package\/[^/]+|packages\/[^/]+|support|about|delivery|terms|privacy|refunds)$/.exec(normalized);
    if (unprefixed) {
      const targetPath = normalized.startsWith('/packages/')
        ? '/ar/package/' + normalized.slice('/packages/'.length)
        : '/ar' + normalized;
      if (targetPath.startsWith('/') && !targetPath.startsWith('//') && !targetPath.startsWith('/\\')) {
        res.removeHeader('X-Robots-Tag');
        res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.redirect(
          308,
          targetPath + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''),
        );
        return;
      }
    }
    const privateMatch = /^\/(?:(ar|en)\/)?(login|register|forgot-password|reset-password|account(?:\/profile)?|dashboard|wallet(?:\/recharge)?|purchases|purchase\/[^/]+|notifications|practice|learn\/[^/]+|assessment\/[^/]+|exam-take\/[^/]+|admin(?:\/(?:summary|catalog|exams|packages|recharge|students|policies|support|analytics|coupons|announcements|audit|practice|reviews|courses\/[^/]+))?|signin|signup|profile)$/i.exec(normalized);
    if (privateMatch) {
      const targetLang = privateMatch[1]?.toLowerCase() || 'ar';
      const rawAppPath = privateMatch[2]!;
      const lowerAppPath = rawAppPath.toLowerCase();
      let appPath = lowerAppPath;
      if (lowerAppPath === 'signin') appPath = 'login';
      else if (lowerAppPath === 'signup') appPath = 'register';
      else if (lowerAppPath === 'profile') appPath = 'account/profile';
      else {
        for (const prefix of ['learn/', 'purchase/', 'assessment/', 'exam-take/', 'admin/courses/']) {
          if (lowerAppPath.startsWith(prefix)) {
            appPath = prefix + rawAppPath.slice(prefix.length);
            break;
          }
        }
      }
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      const target = `/${targetLang}#/${appPath}${qs}`;
      if (target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')) {
        res.set('X-Robots-Tag', 'noindex, follow');
        res.redirect(302, target);
        return;
      }
    }
    const match = /^\/(ar|en)(?:\/(courses|exam|support|about|delivery|package|terms|privacy|refunds)(?:\/([^/]+))?)?$/.exec(pathname);
    const lang = pathname.startsWith('/en') ? 'en' : 'ar';
    let status = 200;
    const pageRaw = String(req.query['page'] ?? '1');
    const sizeRaw = String(req.query['size'] ?? '10');
    const pageNumber = /^[1-9]\d{0,4}$/.test(pageRaw) ? Number(pageRaw) : 0;
    const pageSize = ['10', '20', '50'].includes(sizeRaw) ? Number(sizeRaw) : 0;
    const isCatalog = !!match && match[2] === 'courses' && !match[3];
    const query = isCatalog && pageNumber > 1 ? '?page=' + pageNumber : '';
    const data: SiteData = {
      lang,
      path: pathname + query,
      page: 'not-found',
      pageNumber,
      pageSize,
      origin: settings.origin,
      indexing:
        settings.indexing &&
        pageSize === 10 &&
        !Object.keys(req.query).some(
          (key) =>
            ![
              'page',
              'size',
              'utm_source',
              'utm_medium',
              'utm_campaign',
              'utm_content',
              'utm_term',
              'gclid',
              'fbclid',
            ].includes(key),
        ),
    };
    try {
      if (
        !match ||
        !pageNumber ||
        !pageSize ||
        (!isCatalog && (req.query['page'] || req.query['size']))
      ) {
        status = 404;
      } else if (match[2] === 'exam' && match[3]) {
        const exam = await getPublicExamBySlug(prisma, match[3], Date.now(), null);
        if (!exam) status = 404;
        else {
          data.exam = exam;
          data.page = 'exam-detail';
        }
      } else if (!match[2] || isCatalog) {
        data.page = match[2] ? 'courses' : 'home';
        if (isCatalog) {
          [data.courses, data.packages, data.exams] = await Promise.all([
            listPublishedCourses(prisma),
            listPackages(prisma) as Promise<SiteData['packages']>,
            listPublicExams(prisma),
          ]);
        } else {
          data.courses = await listPublishedCoursesBounded(prisma, 3);
          data.packages = [];
          data.exams = [];
        }
        if (
          isCatalog &&
          pageNumber > Math.max(1, Math.ceil(data.courses.length / pageSize))
        ) {
          data.page = 'not-found';
          status = 404;
        }
      } else if (match[2] === 'exam' && match[3]) {
        const exam = await getPublicExamBySlug(prisma, match[3], Date.now(), null);
        if (!exam) status = 404;
        else {
          data.exam = exam;
          data.page = 'exam-detail';
        }
      } else if (match[2] === 'courses' && match[3]) {
        data.course = await getPublishedCourseBySlug(prisma, match[3]);
        const expected = '/' + lang + '/courses/' + encodeURIComponent(data.course.slug);
        if (pathname !== expected) {
          res.removeHeader('X-Robots-Tag');
          res.redirect(308, expected);
          return;
        }
        data.page = 'course-detail';
      } else if (match[2] === 'exam' && match[3]) {
        const exam = await getPublicExamBySlug(prisma, match[3], Date.now(), null);
        if (!exam) status = 404;
        else {
          data.exam = exam;
          data.page = 'exam-detail';
        }
      } else if (
        match[2] === 'package' &&
        match[3] &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(match[3])
      ) {
        const row = await prisma.coursePackage.findUnique({
          where: { id: match[3] },
          include: memberInclude,
        });
        if (!row || row.status !== 'PUBLISHED') status = 404;
        else {
          data.pkg = publicPackageView(row);
          data.page = 'package';
        }
      } else if (match[2] === 'exam' && match[3]) {
        const exam = await getPublicExamBySlug(prisma, match[3], Date.now(), null);
        if (!exam) status = 404;
        else {
          data.exam = exam;
          data.page = 'exam-detail';
        }
      } else if (match[2] === 'support' && !match[3]) {
        data.page = 'support';
        data.contact = await prisma.supportContact.findUnique({
          where: { id: 1 },
          select: { email: true, phone: true, addressAr: true, addressEn: true, version: true },
        });
      } else if (match[2] === 'exam' && match[3]) {
        const exam = await getPublicExamBySlug(prisma, match[3], Date.now(), null);
        if (!exam) status = 404;
        else {
          data.exam = exam;
          data.page = 'exam-detail';
        }
      } else if ((match[2] === 'about' || match[2] === 'delivery' || match[2] === 'terms' || match[2] === 'privacy' || match[2] === 'refunds') && !match[3]) {
        data.page = match[2];
      } else status = 404;
    } catch (error) {
      if ((error as { status?: number }).status === 404) status = 404;
      else {
        res.set('X-Robots-Tag', 'noindex');
        res
          .status(503)
          .type('text/plain')
          .send('Public page temporarily unavailable. Please retry.');
        return;
      }
    }
    if (status === 404) {
      data.page = 'not-found';
      data.indexing = false;
    }
    res.set(
      'X-Robots-Tag',
      data.indexing && data.page !== 'not-found' && (data.page !== 'package' || data.pkg?.available)
        ? 'index, follow'
        : 'noindex, follow',
    );
    res.set('Content-Language', lang);
    try {
      res
        .status(status)
        .type('html')
        .send(await render(data));
    } catch {
      res.set('X-Robots-Tag', 'noindex');
      res.status(503).type('text/plain').send('Public page renderer temporarily unavailable.');
    }
  });
  return router;
}
