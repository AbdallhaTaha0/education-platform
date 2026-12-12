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
  if (hash === '#/admin/support') return 'admin-support';
  if (hash === '#/admin/students') return 'admin-students';
  if (hash === '#/admin/policies') return 'admin-policies';
  if (hash === '#/admin/analytics') return 'admin-analytics';
  if (hash === '#/admin/coupons') return 'admin-coupons';
  if (hash === '#/admin/announcements') return 'admin-announcements';
  if (hash === '#/admin/audit') return 'admin-audit';
  if (hash === '#/support') return 'support';
  if (hash === '#/terms') return 'terms';
  if (hash === '#/privacy') return 'privacy';
  if (hash === '#/refunds') return 'refunds';
  if (hash === '#/practice') return 'practice';
  if (hash === '#/admin/practice') return 'admin-practice';
  if (hash === '#/admin/reviews') return 'admin-reviews';
  if (hash.startsWith('#/assessment/')) return 'assessment';
  if (hash === '#/register' || hash.startsWith('#/register?')) return 'register';
  if (hash === '#/login' || hash.startsWith('#/login?')) return 'login';
  if (hash === '#/forgot-password' || hash.startsWith('#/forgot-password?')) return 'forgot-password';
  if (hash === '#/reset-password' || hash.startsWith('#/reset-password?')) return 'reset-password';
  if (hash === '#/account/profile') return 'account-profile';
  if (hash === '#/account') return 'account';
  if (hash === '#/admin') return 'admin';
  if (hash.startsWith('#/package/')) return 'package';
  if (hash === '#/admin/packages') return 'admin-packages';
  if (hash === '#/admin/summary') return 'admin-summary';
  if (hash.startsWith('#/purchase/')) return 'purchase';
  if (hash === '#/purchases') return 'purchases';
  if (hash === '#/wallet/recharge' || hash.startsWith('#/wallet/recharge?')) return 'wallet-recharge';
  if (hash === '#/wallet') return 'wallet';
  if (hash === '#/dashboard') return 'dashboard';
  if (hash === '#/notifications') return 'notifications';
  if (hash.startsWith('#/learn/')) return 'learn';
  if (hash === '#/admin/recharge' || hash.startsWith('#/admin/recharge?')) return 'admin-recharge';
  if (hash.startsWith('#/courses/')) return 'course-detail';
  if (hash === '#/courses') return 'courses';
  if (hash.startsWith('#/admin/courses/')) return 'admin-course';
  if (hash === '#/admin/catalog') return 'admin-catalog';
  return !hash || hash==='#/' || hash==='#' ? 'home' : 'not-found';
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function planIdFromHash(): string {
  const hash = window.location.hash;
  if (hash.startsWith('#/purchase/')) return safeDecode(hash.slice('#/purchase/'.length));
  return '';
}

export function packageIdFromHash(): string {
  const hash = window.location.hash || publicLocation(window.location.pathname)?.hash || '';
  return hash.startsWith('#/package/')
    ? safeDecode(hash.slice('#/package/'.length))
    : '';
}

export function slugFromHash(): string {
  const hash = window.location.hash || publicLocation(window.location.pathname)?.hash || '';
  if (hash.startsWith('#/courses/')) return safeDecode(hash.slice('#/courses/'.length));
  return '';
}

export function adminCourseIdFromHash(): string {
  const hash = window.location.hash;
  if (hash.startsWith('#/admin/courses/'))
    return safeDecode(hash.slice('#/admin/courses/'.length).split('?')[0] ?? '');
  return '';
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
  const hash = window.location.hash;
  if (hash.startsWith('#/learn/')) return safeDecode(hash.slice('#/learn/'.length).split('?')[0] ?? '');
  return '';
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
