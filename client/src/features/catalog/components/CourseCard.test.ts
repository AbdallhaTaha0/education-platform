import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n';
import { formatEgp, type PublicCourse } from '../types/models';
import { CourseCard } from './CourseCard';

const sampleCourse: PublicCourse = {
  id: 'course-1',
  slug: 'prog-oct-2026',
  titleAr: 'شرح أكتوبر',
  titleEn: 'October Course',
  descriptionAr: 'وصف الكورس',
  descriptionEn: 'Course description',
  coverUrl: null,
  publishedAt: '2026-10-01T00:00:00.000Z',
  subject: { id: 'sub-1', slug: 'programming', nameAr: 'البرمجة', nameEn: 'Programming' },
  teacher: { id: 'tch-1', slug: 'mr-ali', nameAr: 'أ. علي', nameEn: 'Mr. Ali', bioAr: null, bioEn: null },
  academic: {
    grade: 'FIRST_SECONDARY',
    academicYear: '2026/2027',
    term: 1,
    courseKind: 'MONTHLY_EXPLANATION',
    teachingMonth: '2026-10',
  },
  plans: [
    {
      id: 'plan-1',
      currentPricePiastres: 15000,
      previousPricePiastres: null,
      durationDays: 30,
      accessMode: 'DURATION',
      accessEndsAt: null,
    },
  ],
};

describe('CourseCard ownership UX', () => {
  it('shows price and offer link when course is not owned', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(CourseCard, { course: sampleCourse, lang: 'en' }),
      }),
    );
    expect(html).toContain('View offer');
    expect(html).toContain('/en/courses/prog-oct-2026');
    expect(html).toContain('150');
    expect(html).not.toContain('Open course');
  });

  it('hides price and links straight to #/learn/:slug when course is owned (EN & AR)', () => {
    const enHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(CourseCard, { course: sampleCourse, lang: 'en', owned: true }),
      }),
    );
    expect(enHtml).toContain('Owned');
    expect(enHtml).toContain('Active access');
    expect(enHtml).toContain('Open course');
    expect(enHtml).toContain('href="#/learn/prog-oct-2026"');
    expect(enHtml).not.toContain('View offer');
    expect(enHtml).not.toContain('150.00');
    expect(enHtml).not.toContain('EGP');

    const arHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(CourseCard, { course: sampleCourse, lang: 'ar', owned: true }),
      }),
    );
    expect(arHtml).toContain('مشترك');
    expect(arHtml).toContain('اشتراكك نشط');
    expect(arHtml).toContain('افتح الكورس');
    expect(arHtml).toContain('href="#/learn/prog-oct-2026"');
  });

  it('renders one clean, high-contrast grade badge visible on mobile without mismatch clutter', () => {
    const arHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(CourseCard, {
          course: sampleCourse,
          lang: 'ar',
        }),
      }),
    );
    expect(arHtml).toContain('أولى ثانوي');
    expect(arHtml).toContain('data-grade-badge="FIRST_SECONDARY"');
    expect(arHtml).toContain('bg-canvas/95');
    expect(arHtml).toContain('text-success-fg');
    expect(arHtml).not.toContain('course-card-grade-mismatch');
    expect(arHtml).not.toContain('ليس صفك');
    expect(arHtml).not.toContain('hidden items-center gap-1.5 rounded-lg border border-border-strong');

    const secondHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(CourseCard, {
          course: {
            ...sampleCourse,
            academic: { ...sampleCourse.academic!, grade: 'SECOND_SECONDARY' },
          },
          lang: 'en',
        }),
      }),
    );
    expect(secondHtml).toContain('Second secondary');
    expect(secondHtml).toContain('data-grade-badge="SECOND_SECONDARY"');
    expect(secondHtml).toContain('text-info-fg');
    expect(secondHtml).not.toContain('course-card-grade-mismatch');
    expect(secondHtml).not.toContain('Not your grade');
  });
});

describe('formatEgp', () => {
  it('omits .00 for whole pounds and preserves two decimals for fractional piastres', () => {
    expect(formatEgp(0, 'ar')).toBe('0 ج.م');
    expect(formatEgp(0, 'en')).toBe('0 EGP');
    expect(formatEgp(10000, 'ar')).toBe('100 ج.م');
    expect(formatEgp(10000, 'en')).toBe('100 EGP');
    expect(formatEgp(9950, 'ar')).toBe('99.50 ج.م');
    expect(formatEgp(9950, 'en')).toBe('99.50 EGP');
  });
});
