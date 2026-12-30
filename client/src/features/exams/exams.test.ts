import { describe, expect, it } from 'vitest';
import { resolveRoute } from '../../routes';
import { publicHref } from '../../seo/paths';
import { formatDurationSeconds, isExamAnswerProvided } from './types';

describe('comprehensive exams — client routes & helpers', () => {
  it('resolves exam public, taking, admin, and alias routes cleanly', () => {
    expect(resolveRoute('#/exam/prog-midterm-1', '/ar').route).toBe('exam-detail');
    expect(resolveRoute('#/exam/prog-midterm-1', '/ar').params['slug']).toBe('prog-midterm-1');
    expect(resolveRoute('#/exam-take/abc-123', '/ar').route).toBe('exam-take');
    expect(resolveRoute('#/exam-take/abc-123', '/ar').params['id']).toBe('abc-123');
    expect(resolveRoute('#/admin/exams', '/ar').route).toBe('admin-exams');
    expect(resolveRoute('#/exams', '/ar').route).toBe('courses');
    expect(publicHref('#/exam/prog-midterm-1', 'ar')).toBe('/ar/exam/prog-midterm-1');
    expect(publicHref('#/exams', 'en')).toBe('/en/courses');
  });

  it('formats countdown durations properly', () => {
    expect(formatDurationSeconds(0)).toBe('00:00');
    expect(formatDurationSeconds(65)).toBe('01:05');
    expect(formatDurationSeconds(3661)).toBe('01:01:01');
  });

  it('detects answered state across all 7 question types', () => {
    expect(
      isExamAnswerProvided(
        { id: '1', type: 'SINGLE_CHOICE', titleAr: 't', titleEn: 't', points: 1, choices: [] },
        { questionId: '1', choiceId: 'a' },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        { id: '2', type: 'TRUE_FALSE', titleAr: 't', titleEn: 't', points: 1 },
        { questionId: '2', boolValue: false },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        { id: '3', type: 'MULTI_SELECT', titleAr: 't', titleEn: 't', points: 1, choices: [] },
        { questionId: '3', choiceIds: ['a'] },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        { id: '4', type: 'SHORT_ANSWER', titleAr: 't', titleEn: 't', points: 1 },
        { questionId: '4', text: '10' },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        {
          id: '5',
          type: 'ORDERING',
          titleAr: 't',
          titleEn: 't',
          points: 1,
          items: [
            { id: 'a', textAr: '1', textEn: '1' },
            { id: 'b', textAr: '2', textEn: '2' },
          ],
        },
        { questionId: '5', orderedIds: ['b', 'a'] },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        {
          id: '6',
          type: 'MATCHING',
          titleAr: 't',
          titleEn: 't',
          points: 1,
          leftItems: [{ id: 'l1', textAr: 'L', textEn: 'L' }],
          rightItems: [{ id: 'r1', textAr: 'R', textEn: 'R' }],
        },
        { questionId: '6', matches: { l1: 'r1' } },
      ),
    ).toBe(true);
    expect(
      isExamAnswerProvided(
        { id: '7', type: 'ESSAY', titleAr: 't', titleEn: 't', points: 3 },
        { questionId: '7', text: 'answer' },
      ),
    ).toBe(true);
  });
});
