import { publicLocation } from './seo/paths';

export type Route =
  | 'home'
  | 'register'
  | 'login'
  | 'forgot-password'
  | 'reset-password'
  | 'account'
  | 'account-profile'
  | 'admin'
  | 'courses'
  | 'course-detail'
  | 'admin-catalog'
  | 'admin-course'
  | 'wallet'
  | 'wallet-recharge'
  | 'purchases'
  | 'purchase'
  | 'package'
  | 'admin-packages'
  | 'admin-summary'
  | 'admin-recharge'
  | 'dashboard'
  | 'notifications'
  | 'learn'
  | 'practice'
  | 'assessment'
  | 'exam-detail'
  | 'exam-take'
  | 'admin-exams'
  | 'admin-practice'
  | 'admin-reviews'
  | 'admin-students'
  | 'admin-policies'
  | 'admin-support'
  | 'admin-analytics'
  | 'admin-coupons'
  | 'admin-announcements'
  | 'admin-audit'
  | 'support'
  | 'about'
  | 'delivery'
  | 'terms'
  | 'privacy'
  | 'refunds'
  | 'parent-report'
  | 'not-found';

export interface ResolvedRoute {
  route: Route;
  params: Record<string, string>;
  query: URLSearchParams;
  canonicalHash: string;
}

const STATIC_ROUTES: Record<string, Route> = {
  '#/': 'home',
  '#/admin/support': 'admin-support',
  '#/admin/students': 'admin-students',
  '#/admin/policies': 'admin-policies',
  '#/admin/analytics': 'admin-analytics',
  '#/admin/coupons': 'admin-coupons',
  '#/admin/announcements': 'admin-announcements',
  '#/admin/audit': 'admin-audit',
  '#/admin/practice': 'admin-practice',
  '#/admin/reviews': 'admin-reviews',
  '#/admin/exams': 'admin-exams',
  '#/admin/packages': 'admin-packages',
  '#/admin/summary': 'admin-summary',
  '#/admin/recharge': 'admin-recharge',
  '#/admin/catalog': 'admin-catalog',
  '#/admin': 'admin',
  '#/support': 'support',
  '#/about': 'about',
  '#/delivery': 'delivery',
  '#/terms': 'terms',
  '#/privacy': 'privacy',
  '#/refunds': 'refunds',
  '#/practice': 'practice',
  '#/register': 'register',
  '#/login': 'login',
  '#/forgot-password': 'forgot-password',
  '#/reset-password': 'reset-password',
  '#/account/profile': 'account-profile',
  '#/account': 'account',
  '#/purchases': 'purchases',
  '#/wallet/recharge': 'wallet-recharge',
  '#/wallet': 'wallet',
  '#/dashboard': 'dashboard',
  '#/notifications': 'notifications',
  '#/courses': 'courses',
};

const STATIC_ALIASES: Record<string, string> = {
  '#/home': '#/',
  '#/signin': '#/login',
  '#/signup': '#/register',
  '#/profile': '#/account/profile',
  '#/my-courses': '#/dashboard',
  '#/my-learning': '#/dashboard',
  '#/packages': '#/courses',
  '#/exams': '#/courses',
  '#/shipping': '#/delivery',
  '#/contact': '#/support',
  '#/contact-us': '#/support',
  '#/about-us': '#/about',
};

const PARAM_ROUTES: Array<{ prefix: string; param: string; route: Route }> = [
  { prefix: '#/parent-report/', param: 'token', route: 'parent-report' },
  { prefix: '#/assessment/', param: 'id', route: 'assessment' },
  { prefix: '#/exam-take/', param: 'id', route: 'exam-take' },
  { prefix: '#/exam/', param: 'slug', route: 'exam-detail' },
  { prefix: '#/package/', param: 'id', route: 'package' },
  { prefix: '#/purchase/', param: 'id', route: 'purchase' },
  { prefix: '#/learn/', param: 'slug', route: 'learn' },
  { prefix: '#/courses/', param: 'slug', route: 'course-detail' },
  { prefix: '#/admin/courses/', param: 'id', route: 'admin-course' },
];

const KNOWN_FIRST_SEGMENTS = new Set([
  'admin',
  'support',
  'about',
  'about-us',
  'delivery',
  'shipping',
  'contact',
  'contact-us',
  'terms',
  'privacy',
  'refunds',
  'parent-report',
  'practice',
  'register',
  'login',
  'forgot-password',
  'reset-password',
  'account',
  'purchases',
  'purchase',
  'package',
  'packages',
  'wallet',
  'dashboard',
  'notifications',
  'learn',
  'courses',
  'assessment',
  'exam',
  'exams',
  'exam-take',
  'home',
  'signin',
  'signup',
  'profile',
  'my-courses',
  'my-learning',
]);

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function splitHash(raw: string): { pathPart: string; queryPart: string } {
  const qIdx = raw.indexOf('?');
  if (qIdx === -1) return { pathPart: raw, queryPart: '' };
  return { pathPart: raw.slice(0, qIdx), queryPart: raw.slice(qIdx) };
}

/**
 * Normalize route hashes canonically:
 * - Preserves non-route DOM anchors (e.g. `#main`) untouched.
 * - Adds `#/` prefix to slash-less known routes (`#wallet` -> `#/wallet`).
 * - Collapses duplicate slashes and strips trailing slashes (`#/wallet/` -> `#/wallet`).
 * - Lowercases static route segments while preserving param and query-value casing.
 * - Maps safe route aliases (`#/signin`, `#/packages/:id`, etc.).
 */
export function normalizeHash(rawHash: string): string {
  const trimmed = rawHash.trim();
  if (!trimmed) return '';
  if (trimmed === '#' || trimmed === '#/') return '#/';

  let candidate = trimmed;
  if (!candidate.startsWith('#/')) {
    if (!candidate.startsWith('#')) return trimmed;
    const withoutHash = candidate.slice(1);
    const firstSeg = (withoutHash.split(/[/?]/)[0] ?? '').toLowerCase();
    if (!KNOWN_FIRST_SEGMENTS.has(firstSeg)) {
      // Preserve in-page DOM anchor targets (e.g. #main, #lesson-assessments-anchor).
      return trimmed;
    }
    candidate = '#/' + withoutHash;
  }

  const { pathPart, queryPart } = splitHash(candidate);
  const collapsedPath = pathPart.slice(1).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  const collapsed = '#' + (collapsedPath || '/');
  if (collapsed === '#/') return '#/' + queryPart;

  const lower = collapsed.toLowerCase();

  // Check static aliases first.
  const staticAlias = STATIC_ALIASES[lower];
  if (staticAlias) return staticAlias + queryPart;

  // Check exact static routes.
  if (Object.prototype.hasOwnProperty.call(STATIC_ROUTES, lower)) {
    return lower + queryPart;
  }

  // Check alias parameterized route: #/packages/:id -> #/package/:id (preserving id casing).
  if (lower.startsWith('#/packages/')) {
    const rest = collapsed.slice('#/packages/'.length);
    if (rest && !rest.includes('/')) {
      return `#/package/${rest}${queryPart}`;
    }
  }

  // Check canonical parameterized routes (preserving param segment casing).
  for (const spec of PARAM_ROUTES) {
    if (lower.startsWith(spec.prefix)) {
      const rest = collapsed.slice(spec.prefix.length);
      if (rest && !rest.includes('/')) {
        return spec.prefix + rest + queryPart;
      }
      return collapsed + queryPart;
    }
  }

  return collapsed + queryPart;
}

export function resolveRoute(rawHash?: string, rawPathname?: string): ResolvedRoute {
  const winHash = rawHash !== undefined ? rawHash : typeof window !== 'undefined' ? window.location.hash : '';
  const winPath = rawPathname !== undefined ? rawPathname : typeof window !== 'undefined' ? window.location.pathname : '/';

  const normalizedInput = normalizeHash(winHash);
  const effectiveHash =
    normalizedInput && normalizedInput.startsWith('#/')
      ? normalizedInput
      : publicLocation(winPath)?.hash ||
        (winPath === '/' || winPath === '/index.html' ? '' : '#/unknown');

  if (!effectiveHash) {
    return { route: 'home', params: {}, query: new URLSearchParams(), canonicalHash: '' };
  }

  const normalizedEffective = normalizeHash(effectiveHash);
  const { pathPart, queryPart } = splitHash(normalizedEffective);
  const query = new URLSearchParams(queryPart ? queryPart.slice(1) : '');

  const staticMatch = STATIC_ROUTES[pathPart];
  if (staticMatch) {
    return {
      route: staticMatch,
      params: {},
      query,
      canonicalHash: normalizedInput.startsWith('#/') ? normalizedEffective : '',
    };
  }

  for (const spec of PARAM_ROUTES) {
    if (pathPart.startsWith(spec.prefix)) {
      const rawParam = pathPart.slice(spec.prefix.length).trim();
      if (rawParam && !rawParam.includes('/')) {
        return {
          route: spec.route,
          params: { [spec.param]: safeDecode(rawParam) },
          query,
          canonicalHash: normalizedInput.startsWith('#/') ? normalizedEffective : '',
        };
      }
      return { route: 'not-found', params: {}, query, canonicalHash: winHash };
    }
  }

  return { route: 'not-found', params: {}, query, canonicalHash: winHash };
}

export function routeFromHash(): Route {
  return resolveRoute().route;
}

export function assessmentIdFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'assessment' ? resolved.params['id'] ?? '' : '';
}

export function planIdFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'purchase' ? resolved.params['id'] ?? '' : '';
}

export function packageIdFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'package' ? resolved.params['id'] ?? '' : '';
}

export function slugFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'course-detail' ? resolved.params['slug'] ?? '' : '';
}

export function adminCourseIdFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'admin-course' ? resolved.params['id'] ?? '' : '';
}

export function adminCourseTabFromHash(): string | null {
  return resolveRoute().query.get('tab');
}

export interface AdminCourseDeepLink {
  tab: string | null;
  sectionId: string | null;
  lessonId: string | null;
  assessmentId: string | null;
  submissionId: string | null;
}

export function adminCourseDeepLinkFromHash(): AdminCourseDeepLink {
  const params = resolveRoute().query;
  return {
    tab: params.get('tab'),
    sectionId: params.get('section'),
    lessonId: params.get('lesson'),
    assessmentId: params.get('assessment'),
    submissionId: params.get('submission'),
  };
}

/** Course slug for the protected learning route (#/learn/:slug). */
export function learnSlugFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'learn' ? resolved.params['slug'] ?? '' : '';
}

export function learnLessonFromHash(): string | null {
  return resolveRoute().query.get('lesson');
}

export function learnResumeFromHash(): boolean {
  return resolveRoute().query.get('resume') === '1';
}

export function adminRechargeRequestIdFromHash(): string | null {
  const resolved = resolveRoute();
  if (resolved.route !== 'admin-recharge') return null;
  const id = resolved.query.get('request');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function resetTokenFromHash(): string {
  const resolved = resolveRoute();
  if (resolved.route !== 'reset-password') return '';
  return resolved.query.get('token')?.trim() ?? '';
}

export function parentReportTokenFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'parent-report' ? resolved.params['token'] ?? '' : '';
}

export function examSlugFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'exam-detail' ? resolved.params['slug'] ?? '' : '';
}

export function examTakeIdFromHash(): string {
  const resolved = resolveRoute();
  return resolved.route === 'exam-take' ? resolved.params['id'] ?? '' : '';
}
