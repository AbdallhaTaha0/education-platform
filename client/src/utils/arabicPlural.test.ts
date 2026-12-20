import { describe, expect, it } from 'vitest';
import { formatArabicDays } from './arabicPlural';

describe('formatArabicDays', () => {
  it('formats all Arabic CLDR plural categories in nominative form', () => {
    expect(formatArabicDays(0)).toBe('0 يوم');
    expect(formatArabicDays(1)).toBe('يوم واحد');
    expect(formatArabicDays(2)).toBe('يومان');
    expect(formatArabicDays(5)).toBe('5 أيام');
    expect(formatArabicDays(11)).toBe('11 يومًا');
    expect(formatArabicDays(100)).toBe('100 يوم');
  });

  it('uses the dual genitive form after prepositions such as خلال', () => {
    expect(formatArabicDays(1, 'genitive')).toBe('يوم واحد');
    expect(formatArabicDays(2, 'genitive')).toBe('يومين');
    expect(formatArabicDays(5, 'genitive')).toBe('5 أيام');
    expect(formatArabicDays(11, 'genitive')).toBe('11 يومًا');
    expect(formatArabicDays(100, 'genitive')).toBe('100 يوم');
  });

  it('normalizes negative, fractional, and non-finite inputs', () => {
    expect(formatArabicDays(-3)).toBe('0 يوم');
    expect(formatArabicDays(2.9)).toBe('يومان');
    expect(formatArabicDays(Number.NaN)).toBe('0 يوم');
  });
});
