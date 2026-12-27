import { describe, expect, it } from 'vitest';
import { pageMetadata, safeJson } from './metadata';
import { publicHref, publicLocation } from './paths';
import type { PublicPageData } from './publicData';
const base: PublicPageData = { lang: 'en', page: 'home', path: '/en', pageNumber: 1, pageSize: 10, origin: 'https://seo.example.test', indexing: true };
describe('public SEO boundaries', () => {
  it('uses real language-specific paths without changing protected fragments', () => {
    expect(publicHref('#/courses/js-course', 'ar')).toBe('/ar/courses/js-course');
    expect(publicHref('#/terms', 'ar')).toBe('/ar/terms');
    expect(publicHref('#/privacy', 'en')).toBe('/en/privacy');
    expect(publicHref('#/refunds', 'ar')).toBe('/ar/refunds');
    expect(publicHref('#/delivery', 'ar')).toBe('/ar/delivery');
    expect(publicHref('#/shipping', 'en')).toBe('/en/delivery');
    expect(publicHref('#/about', 'ar')).toBe('/ar/about');
    expect(publicHref('#/about-us', 'en')).toBe('/en/about');
    expect(publicHref('#/contact', 'en')).toBe('/en/support');
    expect(publicHref('#/learn/js-course?lesson=x', 'en')).toBe('#/learn/js-course?lesson=x');
    expect(publicLocation('/en/courses')).toEqual({ lang: 'en', hash: '#/courses' });
  });
  it('publishes reciprocal canonical alternatives and truthful site schema', () => {
    const meta = pageMetadata('en', 'home', base);
    expect(meta.canonical).toBe('https://seo.example.test/en');
    expect(meta.alternatives.map(a => a.url)).toEqual(['https://seo.example.test/ar', 'https://seo.example.test/en']);
    expect(meta.robots).toBe('index, follow');
    expect(meta.schema.find(s => s['@type'] === 'WebSite')).not.toHaveProperty('potentialAction');
    expect(meta.schema.find(s => s['@type'] === 'EducationalOrganization')).toMatchObject({
      name: 'FAYQ',
      sameAs: [
        'https://www.instagram.com/fayqedu',
        'https://www.tiktok.com/@fayqedu',
      ],
    });
    expect(meta.schema.find(s => s['@type'] === 'FAQPage')).toMatchObject({ mainEntity: expect.any(Array) });
    expect(meta.schema.find(s => s['@type'] === 'WebPage')).toMatchObject({ keywords: expect.stringContaining('programming') });
    expect(meta.image).toContain('/assets/fayq-founders-1280');
    expect(meta.preloadImage).toMatchObject({ href: expect.stringContaining('/assets/fayq-founders-1280') });
  });
  it.each(['account', 'admin', 'learn', 'assessment', 'wallet', 'login', 'register', 'not-found'] as const)('excludes %s and removes stale public identity', route => {
    const meta = pageMetadata('en', route, base);
    expect(meta.robots).toBe('noindex, follow'); expect(meta.canonical).toBeUndefined(); expect(meta.schema).toEqual([]);
  });
  it.each(['about', 'delivery', 'terms', 'privacy', 'refunds'] as const)('indexes %s with adopted titles and canonical URLs', route => {
    const meta = pageMetadata('en', route, { ...base, page: route, path: `/en/${route}` });
    expect(meta.robots).toBe('index, follow');
    expect(meta.canonical).toBe(`https://seo.example.test/en/${route}`);
    expect(meta.title.toLowerCase()).not.toContain('pending');
  });
  it('does not guess a production origin or enable staging indexing', () => {
    expect(pageMetadata('en', 'home', { ...base, origin: undefined, indexing: false }).canonical).toBeUndefined();
    expect(pageMetadata('en', 'home', { ...base, indexing: false }).robots).toBe('noindex, follow');
  });
  it('keeps meaningful paginated canonicals and distinct descriptions', () => {
    const meta = pageMetadata('en', 'courses', { ...base, page: 'courses', pageNumber: 2, path: '/en/courses?page=2' });
    expect(meta.canonical).toContain('?page=2'); expect(meta.title).toContain('Page 2'); expect(meta.description).toContain('Page 2');
  });
  it('does not index or canonicalize alternate catalog page sizes', () => {
    const meta = pageMetadata('en', 'courses', { ...base, page: 'courses', pageSize: 20, path: '/en/courses', indexing: true });
    expect(meta.robots).toBe('noindex, follow'); expect(meta.canonical).toBeUndefined(); expect(meta.alternatives).toEqual([]);
  });
  it('uses real translated offer content without fabricated reviews', () => {
    const course = { id: 'fixture', slug: 'javascript', titleAr: 'برمجة', titleEn: 'JavaScript basics', descriptionAr: 'شرح البرمجة', descriptionEn: 'Variables and functions.', publishedAt: null, plans: [] };
    const meta = pageMetadata('en', 'course-detail', { ...base, page: 'course-detail', path: '/en/courses/javascript', course });
    expect(meta.title).toBe('JavaScript basics | FAYQ'); expect(meta.description).toBe(course.titleEn + " — " + course.descriptionEn);
    expect(meta.schema.find(s => s['@type'] === 'Course')).not.toHaveProperty('aggregateRating');
  });
  it('uses a same-origin published course cover for its social image', () => {
    const course = {
      id: '10000000-0000-4000-8000-000000000001', slug: 'javascript', titleAr: 'برمجة', titleEn: 'JavaScript basics',
      descriptionAr: 'شرح البرمجة', descriptionEn: 'Variables and functions.', publishedAt: null,
      plans: [], coverUrl: '/catalog/courses/10000000-0000-4000-8000-000000000001/cover?v=20000000-0000-4000-8000-000000000001',
    };
    const meta = pageMetadata('en', 'course-detail', {
      ...base, page: 'course-detail', path: '/en/courses/javascript', course,
    });
    expect(meta.image).toBe('https://seo.example.test/api/catalog/courses/10000000-0000-4000-8000-000000000001/cover?v=20000000-0000-4000-8000-000000000001');
  });
  it.each([
    ['external URL', 'https://attacker.example/cover.png'],
    ['another course cover', '/catalog/courses/30000000-0000-4000-8000-000000000001/cover?v=20000000-0000-4000-8000-000000000001'],
  ])('rejects %s for social metadata', (_label, coverUrl) => {
    const course = {
      id: '10000000-0000-4000-8000-000000000001', slug: 'javascript', titleAr: 'برمجة', titleEn: 'JavaScript basics',
      descriptionAr: 'شرح البرمجة', descriptionEn: 'Variables and functions.', publishedAt: null,
      plans: [], coverUrl,
    };
    const meta = pageMetadata('en', 'course-detail', {
      ...base, page: 'course-detail', path: '/en/courses/javascript', course,
    });
    expect(meta.image).toContain('/assets/fayq-founders-1280');
  });
  it('escapes script terminators while preserving JSON values', () => {
    const value = { title: '</script><script>alert(1)</script>' };
    const escaped = safeJson(value); expect(escaped).not.toContain('<'); expect(JSON.parse(escaped)).toEqual(value);
  });
});
