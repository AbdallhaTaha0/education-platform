const SSR_PATHS = new Set([
  '/',
  '/ar',
  '/en',
  '/courses',
  '/packages',
  '/exams',
  '/support',
  '/about',
  '/about-us',
  '/delivery',
  '/shipping',
  '/contact',
  '/contact-us',
  '/terms',
  '/privacy',
  '/refunds',
  '/sitemap.xml',
  '/robots.txt',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/account',
  '/account/profile',
  '/dashboard',
  '/wallet',
  '/wallet/recharge',
  '/purchases',
  '/notifications',
  '/practice',
  '/admin',
  '/signin',
  '/signup',
  '/profile',
]);

export function isSsrPath(pathname: string): boolean {
  if (pathname.startsWith('//') || pathname.startsWith('/\\')) return false;
  const lower = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (SSR_PATHS.has(lower)) return true;
  return (
    lower.startsWith('/ar/') ||
    lower.startsWith('/en/') ||
    lower.startsWith('/courses/') ||
    lower.startsWith('/exam/') ||
    lower.startsWith('/exam-take/') ||
    lower.startsWith('/package/') ||
    lower.startsWith('/packages/') ||
    lower.startsWith('/learn/') ||
    lower.startsWith('/purchase/') ||
    lower.startsWith('/assessment/') ||
    lower.startsWith('/admin/')
  );
}
