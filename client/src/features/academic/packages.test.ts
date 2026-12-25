import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n';
import { apiFetch } from '../../auth';
import { deleteSchoolPackage, type SchoolPackage } from './api';

const mockState = vi.hoisted(() => ({
  publicData: {} as { packages?: SchoolPackage[]; pkg?: SchoolPackage },
  auth: { status: 'anonymous' as 'anonymous' | 'authenticated' | 'loading', user: null as { role: string } | null },
}));

vi.mock('../../seo/publicData', () => ({
  usePublicData: () => mockState.publicData,
}));

vi.mock('../../auth', () => ({
  useAuth: () => mockState.auth,
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    code = 'SERVICE_ERROR';
    details?: Record<string, unknown>;
  },
}));

import { PackageCards } from './PackageCards';
import { PackagePage } from './PackagePage';
import { AdminPackagesPage } from './AdminPackagesPage';
import { PackageReceiptItems } from './PackageReceiptItems';

function makePackage(boundCount: 0 | 1 | 2 | 3): SchoolPackage {
  const months = ['2026-10', '2026-11', '2026-12'];
  const slots = months.map((teachingMonth, idx) => {
    const position = idx + 1;
    if (idx < boundCount) {
      return {
        position,
        teachingMonth,
        state: 'AVAILABLE' as const,
        course: {
          id: `course-${position}`,
          slug: `physics-m${position}`,
          titleAr: `فيزياء شهر ${position}`,
          titleEn: `Physics Month ${position}`,
        },
      };
    }
    return {
      position,
      teachingMonth,
      state: 'COMING_SOON' as const,
    };
  });
  return {
    id: `pkg-${boundCount}`,
    titleAr: 'باقة الفيزياء',
    titleEn: 'Physics Bundle',
    descriptionAr: 'ثلاثة أشهر متكاملة',
    descriptionEn: 'Three complete months',
    pricePiastres: 45000,
    endsAt: '2027-01-31T21:59:59.000Z',
    grade: 'FIRST_SECONDARY',
    subject: { id: 'sub-1', slug: 'physics', nameAr: 'الفيزياء', nameEn: 'Physics' },
    teacher: { id: 'tch-1', slug: 'mr-ahmed', nameAr: 'أ. أحمد', nameEn: 'Mr. Ahmed', bioAr: null, bioEn: null },
    academicYear: '2026/2027',
    term: 1,
    available: true,
    presale: boundCount < 3,
    slots,
    courses: slots
      .filter((s) => s.state === 'AVAILABLE' && s.course)
      .map((s) => ({
        id: s.course!.id,
        slug: s.course!.slug,
        titleAr: s.course!.titleAr,
        titleEn: s.course!.titleEn,
        position: s.position,
        published: true,
        grade: 'FIRST_SECONDARY',
        academicYear: '2026/2027',
        term: 1,
        teachingMonth: s.teachingMonth,
      })),
  };
}

describe('auto-linked package UI', () => {
  it.each([0, 1, 2, 3] as const)(
    'PackageCards renders %i/3 bound slots and keeps CTA enabled for presale',
    (boundCount) => {
      mockState.publicData = { packages: [makePackage(boundCount)] };
      const html = renderToStaticMarkup(
        createElement(LanguageProvider, { initialLang: 'en', children: createElement(PackageCards, {}) }),
      );
      expect(html).toContain('href="/en/package/pkg-' + boundCount + '"');
      if (boundCount < 3) {
        expect(html).toContain('Presale');
        expect(html).toContain('Coming soon — unlocks automatically on publish');
      } else {
        expect(html).not.toContain('Presale');
      }
      for (let i = 1; i <= boundCount; i++) {
        expect(html).toContain(`Physics Month ${i}`);
      }
    },
  );

  it.each([0, 1, 2, 3] as const)(
    'PackagePage renders %i/3 bound slots without broken links or unpublished slugs',
    (boundCount) => {
      const pkg = makePackage(boundCount);
      mockState.publicData = { pkg };
      mockState.auth = { status: 'anonymous', user: null };
      const html = renderToStaticMarkup(
        createElement(LanguageProvider, {
          initialLang: 'en',
          children: createElement(PackagePage, { id: pkg.id }),
        }),
      );
      // Presale checkout stays enabled even with 0 bound courses.
      expect(html).toContain('Sign in to subscribe');
      expect(html).not.toContain('href="/en/courses/undefined"');
      expect(html).not.toContain('href="/en/courses/null"');
      if (boundCount < 3) {
        expect(html).toContain('data-testid="package-presale-disclosure"');
        expect(html).toContain('aria-disabled="true"');
      } else {
        expect(html).not.toContain('data-testid="package-presale-disclosure"');
      }
      for (let i = 1; i <= boundCount; i++) {
        expect(html).toContain(`/en/courses/physics-m${i}`);
      }
    },
  );

  it('AdminPackagesPage allows creating a package even when 0 courses exist', () => {
    mockState.auth = { status: 'authenticated', user: { role: 'ADMIN' } };
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(AdminPackagesPage, {}),
      }),
    );
    expect(html).toContain('Create package');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('matching courses can be published before or after');
  });

  it('PackageReceiptItems renders FULFILLED links and non-clickable PENDING/EXPIRED null-course items', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(PackageReceiptItems, {
          lang: 'en',
          endsAt: '2027-01-31T21:59:59.000Z',
          items: [
            {
              position: 2,
              teachingMonth: '2026-11',
              state: 'PENDING',
              courseId: null,
              titleAr: null,
              titleEn: null,
              subjectNameAr: 'الفيزياء',
              subjectNameEn: 'Physics',
              teacherNameAr: 'أ. أحمد',
              teacherNameEn: 'Mr. Ahmed',
              fulfilledAt: null,
            },
            {
              position: 1,
              teachingMonth: '2026-10',
              state: 'FULFILLED',
              courseId: 'c-oct',
              titleAr: 'فيزياء أكتوبر',
              titleEn: 'Physics October',
              fulfilledAt: '2026-10-02T12:00:00.000Z',
            },
            {
              position: 3,
              teachingMonth: '2026-12',
              state: 'EXPIRED',
              courseId: null,
              titleAr: null,
              titleEn: null,
              fulfilledAt: null,
            },
          ],
        }),
      }),
    );
    expect(html).toContain('href="#/learn/c-oct"');
    expect(html).toContain('Physics October');
    expect(html).toContain('November 2026');
    expect(html).toContain('Coming soon');
    expect(html).toContain('December 2026');
    expect(html).toContain('Package expired');
    expect(html).not.toContain('#/learn/null');
  });

  it('deleteSchoolPackage sends DELETE to /admin/catalog/packages/:id', async () => {
    const mockedFetch = vi.mocked(apiFetch);
    mockedFetch.mockResolvedValueOnce({ data: { deleted: true, id: 'pkg-1' } } as never);
    await deleteSchoolPackage('pkg-1');
    expect(mockedFetch).toHaveBeenCalledWith('/admin/catalog/packages/pkg-1', {
      method: 'DELETE',
      retryOnAuth: false,
    });
  });
});
