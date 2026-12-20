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
  | 'terms'
  | 'privacy'
  | 'refunds'
  | 'not-found';

export function routeFromHash(): Route {
  const hash = window.location.hash || publicLocation(window.location.pathname)?.hash || (window.location.pathname === '/' || window.location.pathname === '/index.html' ? '' : '#/unknown');
  const path = hash.split('?')[0] ?? '';
  if (path === '#/admin/support') return 'admin-support';
  if (path === '#/admin/students') return 'admin-students';
  if (path === '#/admin/policies') return 'admin-policies';
  if (path === '#/admin/analytics') return 'admin-analytics';
  if (path === '#/admin/coupons') return 'admin-coupons';
  if (path === '#/admin/announcements') return 'admin-announcements';
  if (path === '#/admin/audit') return 'admin-audit';
  if (path === '#/support') return 'support';
  if (path === '#/terms') return 'terms';
  if (path === '#/privacy') return 'privacy';
  if (path === '#/refunds') return 'refunds';
  if (path === '#/practice') return 'practice';
  if (path === '#/admin/practice') return 'admin-practice';
  if (path === '#/admin/reviews') return 'admin-reviews';
  if (hash.startsWith('#/assessment/')) return hashSegment(hash, '#/assessment/') ? 'assessment' : 'not-found';
  if (path === '#/register') return 'register';
  if (path === '#/login') return 'login';
  if (path === '#/forgot-password') return 'forgot-password';
  if (path === '#/reset-password') return 'reset-password';
  if (path === '#/account/profile') return 'account-profile';
  if (path === '#/account') return 'account';
  if (path === '#/admin') return 'admin';
  if (hash.startsWith('#/package/')) return hashSegment(hash, '#/package/') ? 'package' : 'not-found';
  if (path === '#/admin/packages') return 'admin-packages';
  if (path === '#/admin/summary') return 'admin-summary';
  if (hash.startsWith('#/purchase/')) return hashSegment(hash, '#/purchase/') ? 'purchase' : 'not-found';
  if (path === '#/purchases') return 'purchases';
  if (path === '#/wallet/recharge') return 'wallet-recharge';
  if (path === '#/wallet') return 'wallet';
  if (path === '#/dashboard') return 'dashboard';
  if (path === '#/notifications') return 'notifications';
  if (hash.startsWith('#/learn/')) return hashSegment(hash, '#/learn/') ? 'learn' : 'not-found';
  if (path === '#/admin/recharge') return 'admin-recharge';
  if (hash.startsWith('#/courses/')) return hashSegment(hash, '#/courses/') ? 'course-detail' : 'not-found';
  if (path === '#/courses') return 'courses';
  if (hash.startsWith('#/admin/courses/')) return hashSegment(hash, '#/admin/courses/') ? 'admin-course' : 'not-found';
  if (path === '#/admin/catalog') return 'admin-catalog';
  return !path || path === '#/' || path === '#' ? 'home' : 'not-found';
}

function hashSegment(hash: string, prefix: string): string {
  if (!hash.startsWith(prefix)) return '';
  return safeDecode((hash.slice(prefix.length).split('?')[0] ?? '').trim());
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function assessmentIdFromHash(): string {
  return hashSegment(window.location.hash, '#/assessment/');
}

export function planIdFromHash(): string {
  return hashSegment(window.location.hash, '#/purchase/');
}

export function packageIdFromHash(): string {
  const hash = window.location.hash || publicLocation(window.location.pathname)?.hash || '';
  return hashSegment(hash, '#/package/');
}

export function slugFromHash(): string {
  const hash = window.location.hash || publicLocation(window.location.pathname)?.hash || '';
  return hashSegment(hash, '#/courses/');
}

export function adminCourseIdFromHash(): string {
  return hashSegment(window.location.hash, '#/admin/courses/');
}

export function adminCourseTabFromHash(): string | null {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('tab');
}

export interface AdminCourseDeepLink {
  tab: string | null;
  sectionId: string | null;
  lessonId: string | null;
  assessmentId: string | null;
  submissionId: string | null;
}

export function adminCourseDeepLinkFromHash(): AdminCourseDeepLink {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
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
  return hashSegment(window.location.hash, '#/learn/');
}

export function learnLessonFromHash(): string | null {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('lesson');
}

export function learnResumeFromHash(): boolean {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('resume') === '1';
}

export function adminRechargeRequestIdFromHash(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith('#/admin/recharge?')) return null;
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('request');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function resetTokenFromHash(): string {
  const hash = window.location.hash;
  if (!hash.startsWith('#/reset-password?')) return '';
  return new URLSearchParams(hash.split('?')[1] ?? '').get('token')?.trim() ?? '';
}
