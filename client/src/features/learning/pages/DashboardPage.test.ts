import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n';
const state = vi.hoisted(() => ({
  error: null as string | null,
  reload: vi.fn(),
  data: {
    active: [{ titleEn: 'STALE PRIVATE COURSE', titleAr: 'STALE PRIVATE COURSE' }] as unknown[],
    expired: [] as unknown[],
    walletBalancePiastres: null as number | null,
    studySummary: undefined as
      | {
          watchSecondsLast7Days: number;
          lessonsCompletedLast7Days: number;
          assessmentsPassedLast7Days: number;
          streakDays: number;
          activeDaysLast7Days: number;
        }
      | undefined,
  },
}));
vi.mock('../hooks/useLearning', () => ({ useDashboard: () => ({
  loading: false, errorCode: state.error, reload: state.reload,
  data: state.data,
}) }));
import { DashboardPage } from './DashboardPage';
function render(lang: 'ar' | 'en'): string {
  return renderToStaticMarkup(createElement(LanguageProvider, { initialLang: lang,
    children: createElement(DashboardPage, {
      onContinue: vi.fn(),
      onOpenAssessment: vi.fn(),
      onRenew: vi.fn(),
      onBrowse: vi.fn(),
    }) }));
}
beforeEach(() => {
  state.error = null;
  state.reload.mockClear();
  state.data = {
    active: [{ titleEn: 'STALE PRIVATE COURSE', titleAr: 'STALE PRIVATE COURSE' }],
    expired: [],
    walletBalancePiastres: null,
    studySummary: undefined,
  };
});
for (const lang of ['ar', 'en'] as const) {
  for (const code of ['TOKEN_MISSING', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED']) {
    it(`${lang} dashboard ${code}: sign in without Retry or stale course actions (mocked hook)`, () => {
      state.error = code;
      const html = render(lang);
      expect(html).toContain('href="#/login"');
      expect(html).toContain(lang === 'ar' ? 'انتهت جلسة الدخول' : 'Your sign-in session has ended');
      expect(html).not.toContain('<button');
      expect(html).not.toContain('STALE PRIVATE COURSE');
    });
  }
  it(`${lang} dashboard load failure retains Retry and hides stale courses`, () => {
    state.error = 'UNKNOWN';
    const html = render(lang);
    expect(html).not.toContain('href="#/login"');
    expect(html).toContain('<button');
    expect(html).not.toContain('STALE PRIVATE COURSE');
  });
  it(`${lang} dashboard renders Tier 1 study summary, assessments, remaining time, and assessment CTA`, () => {
    state.data = {
      active: [
        {
          courseId: 'c1',
          slug: 'js-101',
          titleAr: 'أساسيات جافاسكريبت',
          titleEn: 'JS Basics',
          expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
          availableForLearning: true,
          state: 'ACTIVE',
          percentComplete: 50,
          totalLessons: 4,
          completedLessons: 2,
          lastLessonId: 'l2',
          lastAccessedAt: new Date().toISOString(),
          remainingDurationSeconds: 3600,
          requiredAssessmentsTotal: 2,
          requiredAssessmentsPassed: 1,
          pendingReviewAssessments: 1,
          needsRetryAssessments: 0,
          nextAction: {
            kind: 'COMPLETE_ASSESSMENT',
            assessmentId: 'a2',
            lessonId: 'l2',
            lessonTitleAr: 'الدوال',
            lessonTitleEn: 'Functions',
          },
        },
      ],
      expired: [],
      walletBalancePiastres: 0,
      studySummary: {
        watchSecondsLast7Days: 2400,
        lessonsCompletedLast7Days: 3,
        assessmentsPassedLast7Days: 1,
        streakDays: 4,
        activeDaysLast7Days: 4,
      },
    };
    const html = render(lang);
    expect(html).toContain('data-testid="dashboard-study-summary"');
    expect(html).toContain('data-testid="course-assessments-progress"');
    expect(html).toContain('data-testid="course-remaining-time"');
    expect(html).toContain('data-testid="course-pending-review"');
    expect(html).toContain('data-testid="course-action-assessment"');
  });
}
