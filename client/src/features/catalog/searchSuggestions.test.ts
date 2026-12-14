import { describe, expect, it } from 'vitest';
import { findClosestCourseSuggestion } from './searchSuggestions';

describe('findClosestCourseSuggestion', () => {
  it('matches close English typos against course or subject titles', () => {
    const candidates = ['Python Basics', 'Web Development', 'Data Structures'];
    expect(findClosestCourseSuggestion('Pythn', candidates)).toBe('Python Basics');
    expect(findClosestCourseSuggestion('pytohn basics', candidates)).toBe('Python Basics');
  });

  it('matches Arabic typos and normalizes Alef / Teh Marbuta forms', () => {
    const candidates = ['أساسيات البرمجة', 'تطوير الويب', 'الفيزياء'];
    expect(findClosestCourseSuggestion('اساسيات البرمجه', candidates)).toBe('أساسيات البرمجة');
    expect(findClosestCourseSuggestion('الفزياء', candidates)).toBe('الفيزياء');
  });

  it('returns null for short queries (< 3 chars) or unrelated queries', () => {
    const candidates = ['Python Basics', 'Web Development'];
    expect(findClosestCourseSuggestion('py', candidates)).toBeNull();
    expect(findClosestCourseSuggestion('chemistry', candidates)).toBeNull();
  });
});
