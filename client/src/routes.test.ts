import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCourseIdFromHash, adminRechargeRequestIdFromHash, assessmentIdFromHash, learnLessonFromHash, learnResumeFromHash, learnSlugFromHash, normalizeHash, packageIdFromHash, planIdFromHash, resetTokenFromHash, resolveRoute, routeFromHash, safeDecode, slugFromHash, type Route } from './routes';

afterEach(() => vi.unstubAllGlobals());

function location(hash: string, pathname = '/ar/courses'): void {
  vi.stubGlobal('window', { location: { hash, pathname } });
}

describe('student and admin journey route mapping', () => {
  const destinations: Array<[string, Route]> = [
    ['#/register', 'register'], ['#/login', 'login'], ['#/forgot-password', 'forgot-password'],
    ['#/reset-password?token=abc123', 'reset-password'], ['#/account', 'account'],
    ['#/account/profile', 'account-profile'], ['#/dashboard', 'dashboard'],
    ['#/wallet', 'wallet'], ['#/wallet/recharge', 'wallet-recharge'],
    ['#/purchases', 'purchases'], ['#/purchase/plan', 'purchase'],
    ['#/notifications', 'notifications'], ['#/courses', 'courses'],
    ['#/courses/aim', 'course-detail'], ['#/package/pkg', 'package'],
    ['#/learn/aim?lesson=second&resume=1', 'learn'], ['#/assessment/quiz', 'assessment'],
    ['#/admin', 'admin'], ['#/admin/summary', 'admin-summary'],
    ['#/admin/catalog', 'admin-catalog'], ['#/admin/courses/course', 'admin-course'],
    ['#/admin/packages', 'admin-packages'], ['#/admin/recharge', 'admin-recharge'],
    ['#/admin/recharge?request=11111111-1111-1111-1111-111111111111', 'admin-recharge'],
    ['#/admin/students', 'admin-students'], ['#/admin/support', 'admin-support'],
    ['#/admin/policies', 'admin-policies'], ['#/support', 'support'],
    ['#/about', 'about'], ['#/about-us', 'about'],
    ['#/delivery', 'delivery'], ['#/shipping', 'delivery'],
    ['#/contact', 'support'], ['#/contact-us', 'support'],
    ['#/terms', 'terms'], ['#/privacy', 'privacy'], ['#/refunds', 'refunds'],
    ['#/checkout?type=package&id=pkg-1', 'checkout'],
    ['#/checkout/result?merchant_order_id=fayq-1', 'checkout-result'],
  ];
  it.each(destinations)('maps %s to %s', (hash, expected) => {
    location(hash);
    expect(routeFromHash()).toBe(expected);
  });
  it.each(['ar', 'en'])('maps public %s paths without a fragment', (lang) => {
    location('', `/${lang}/courses/aim`);
    expect(routeFromHash()).toBe('course-detail');
  });
  it('keeps protected fragments authoritative over the public pathname', () => {
    location('#/wallet', '/en/courses/aim');
    expect(routeFromHash()).toBe('wallet');
  });
  it('decodes selected learning course, lesson and resume intent independently', () => {
    location('#/learn/course%20name?lesson=lesson+2&resume=1');
    expect(learnSlugFromHash()).toBe('course name');
    expect(learnLessonFromHash()).toBe('lesson 2');
    expect(learnResumeFromHash()).toBe(true);
  });
  it('does not infer resume intent from an absent or false flag', () => {
    location('#/learn/aim?lesson=second&resume=0');
    expect(learnResumeFromHash()).toBe(false);
    location('#/learn/aim');
    expect(learnLessonFromHash()).toBeNull();
    expect(learnResumeFromHash()).toBe(false);
  });
  it('extracts the correct admin course identity', () => {
    location('#/admin/courses/course%20id');
    expect(adminCourseIdFromHash()).toBe('course id');
  });
  it('extracts the recharge request id from admin recharge deep links', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    location(`#/admin/recharge?request=${id}`);
    expect(adminRechargeRequestIdFromHash()).toBe(id);
    location('#/admin/recharge?request=not-a-uuid');
    expect(adminRechargeRequestIdFromHash()).toBeNull();
    location('#/admin/recharge');
    expect(adminRechargeRequestIdFromHash()).toBeNull();
  });
  it('extracts reset token from reset-password fragment', () => {
    location('#/reset-password?token=abc_123-XYZ');
    expect(resetTokenFromHash()).toBe('abc_123-XYZ');
    location('#/reset-password');
    expect(resetTokenFromHash()).toBe('');
  });
  it('maps unknown destinations to the not-found screen', () => {
    location('#/does-not-exist');
    expect(routeFromHash()).toBe('not-found');
  });
  it('handles malformed percent-encoding safely without throwing URIError', () => {
    expect(safeDecode('%E0%A4%A')).toBe('%E0%A4%A');
    expect(safeDecode('valid%20slug')).toBe('valid slug');

    location('#/learn/%E0%A4%A?lesson=1');
    expect(learnSlugFromHash()).toBe('%E0%A4%A');

    location('#/courses/%ZZ');
    expect(slugFromHash()).toBe('%ZZ');

    location('#/purchase/%E0%A4');
    expect(planIdFromHash()).toBe('%E0%A4');

    location('#/package/%ZZ');
    expect(packageIdFromHash()).toBe('%ZZ');

    location('#/admin/courses/%E0%A4?tab=lessons');
    expect(adminCourseIdFromHash()).toBe('%E0%A4');
  });
  it('strips query parameters from parameterized hash parsers and tolerates queries on exact routes', () => {
    location('#/purchase/plan-42?utm_source=fb');
    expect(planIdFromHash()).toBe('plan-42');

    location('#/package/pkg-9?ref=wa');
    expect(packageIdFromHash()).toBe('pkg-9');

    location('#/courses/algebra-1?utm_campaign=fall');
    expect(slugFromHash()).toBe('algebra-1');

    location('#/assessment/quiz-7?from=dash');
    expect(assessmentIdFromHash()).toBe('quiz-7');

    location('#/courses?utm_source=meta');
    expect(routeFromHash()).toBe('courses');

    location('#/dashboard?utm_medium=email');
    expect(routeFromHash()).toBe('dashboard');

    location('#/courses/');
    expect(routeFromHash()).toBe('courses');
    expect(resolveRoute().canonicalHash).toBe('#/courses');
    location('#/purchase/?utm_source=x');
    expect(routeFromHash()).toBe('not-found');
    location('#/assessment/');
    expect(routeFromHash()).toBe('not-found');
  });

  it('normalizes trailing slashes, duplicate slashes, casing, slash-less routes, and aliases', () => {
    expect(normalizeHash('#/wallet/')).toBe('#/wallet');
    expect(normalizeHash('#//wallet//recharge//')).toBe('#/wallet/recharge');
    expect(normalizeHash('#/Wallet')).toBe('#/wallet');
    expect(normalizeHash('#/ADMIN/Catalog/')).toBe('#/admin/catalog');
    expect(normalizeHash('#wallet')).toBe('#/wallet');
    expect(normalizeHash('#login?next=%23%2Fwallet')).toBe('#/login?next=%23%2Fwallet');
    expect(normalizeHash('#main')).toBe('#main');
    expect(normalizeHash('#/signin')).toBe('#/login');
    expect(normalizeHash('#/signup/')).toBe('#/register');
    expect(normalizeHash('#/profile')).toBe('#/account/profile');
    expect(normalizeHash('#/my-courses')).toBe('#/dashboard');
    expect(normalizeHash('#/my-learning')).toBe('#/dashboard');
    expect(normalizeHash('#/packages')).toBe('#/courses');
    expect(normalizeHash('#/packages/Pkg-1/')).toBe('#/package/Pkg-1');
    expect(normalizeHash('#/home')).toBe('#/');
    expect(normalizeHash('#/reset-password/?token=AbC_123')).toBe('#/reset-password?token=AbC_123');

    location('#/wallet/');
    expect(routeFromHash()).toBe('wallet');
    expect(resolveRoute().canonicalHash).toBe('#/wallet');

    location('#/learn/Aim-Course/?lesson=L1&resume=1');
    expect(routeFromHash()).toBe('learn');
    expect(learnSlugFromHash()).toBe('Aim-Course');
    expect(learnLessonFromHash()).toBe('L1');
    expect(learnResumeFromHash()).toBe(true);

    location('#/reset-password/?token=AbC_123');
    expect(routeFromHash()).toBe('reset-password');
    expect(resetTokenFromHash()).toBe('AbC_123');

    const uuid = '11111111-1111-1111-1111-111111111111';
    location(`#/admin/recharge/?request=${uuid}`);
    expect(routeFromHash()).toBe('admin-recharge');
    expect(adminRechargeRequestIdFromHash()).toBe(uuid);
  });

  it('rejects multi-segment parameterized garbage cleanly', () => {
    location('#/learn/aim/extra');
    expect(routeFromHash()).toBe('not-found');
    location('#/courses/aim/extra/more');
    expect(routeFromHash()).toBe('not-found');
    location('#/package/1/2');
    expect(routeFromHash()).toBe('not-found');
  });

  it('does not set canonicalHash for in-page DOM anchors on public SEO routes', () => {
    expect(resolveRoute('#main', '/ar/courses/python-101')).toMatchObject({
      route: 'course-detail',
      params: { slug: 'python-101' },
      canonicalHash: '',
    });
    expect(resolveRoute('#main', '/ar')).toMatchObject({
      route: 'home',
      canonicalHash: '',
    });
  });
});
