import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatNumber, pluralAr } from './format';

describe('shared format helpers', () => {
  it('formats money in EGP for Arabic and English', () => {
    expect(formatMoney(15050, true)).toContain('150.50');
    expect(formatMoney(15050, true)).toContain('ج.م');
    expect(formatMoney(15050, false)).toContain('150.50');
    expect(formatMoney(15050, false)).toContain('EGP');
  });

  it('formats numbers with Latin digits', () => {
    expect(formatNumber(1250, true)).toBe('1,250');
    expect(formatNumber(1250, false)).toBe('1,250');
  });

  it('returns original string for invalid dates', () => {
    expect(formatDate('not-a-date', true)).toBe('not-a-date');
    expect(formatDate('2026-12-25T10:00:00.000Z', false)).toContain('2026');
  });

  it('pluralizes Arabic counts grammatically', () => {
    expect(pluralAr(1, 'درس واحد', 'درسان', 'دروس', 'درسًا')).toBe('درس واحد');
    expect(pluralAr(2, 'درس واحد', 'درسان', 'دروس', 'درسًا')).toBe('درسان');
    expect(pluralAr(5, 'درس واحد', 'درسان', 'دروس', 'درسًا')).toBe('5 دروس');
    expect(pluralAr(12, 'درس واحد', 'درسان', 'دروس', 'درسًا')).toBe('12 درسًا');
  });
});
