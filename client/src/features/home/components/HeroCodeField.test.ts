import { describe, expect, it } from 'vitest';
import { computeProximityOffset, hashUnit, seededRange } from './HeroCodeField';
import { getHomeFaqs } from '../faqData';

describe('HeroCodeField pure helpers', () => {
  it('hashUnit and seededRange are deterministic and bounded', () => {
    const a = hashUnit('p1-conds:fx');
    const b = hashUnit('p1-conds:fx');
    const c = hashUnit('p1-ai:fx');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);

    const v = seededRange('p1-conds', 'rad', 170, 235);
    expect(v).toBeGreaterThanOrEqual(170);
    expect(v).toBeLessThan(235);
  });

  it('deflects a nearby chip independently and ignores far chips or null cursor', () => {
    const chip = {
      cx: 180,
      cy: 120,
      px: 1.2,
      radius: 200,
      swirlAngle: 0.45,
      strength: 36,
      rotReact: 5,
    };

    expect(computeProximityOffset(chip, null, false)).toEqual({
      dx: 0,
      dy: 0,
      rot: 0,
      scaleLift: 0,
    });

    expect(computeProximityOffset(chip, { x: 900, y: 700 }, false)).toEqual({
      dx: 0,
      dy: 0,
      rot: 0,
      scaleLift: 0,
    });

    const near = computeProximityOffset(chip, { x: 196, y: 120 }, false);
    expect(Math.hypot(near.dx, near.dy)).toBeGreaterThan(10);
    expect(near.scaleLift).toBeGreaterThan(0);

    const nearMobile = computeProximityOffset(chip, { x: 196, y: 120 }, true);
    expect(Math.hypot(nearMobile.dx, nearMobile.dy)).toBeLessThan(Math.hypot(near.dx, near.dy));
  });
});

describe('getHomeFaqs', () => {
  it('returns 4 non-empty bilingual items without legacy wallet-provider names', () => {
    const forbidden = /vodafone|instapay|فودافون|إنستاباي/i;
    for (const lang of ['ar', 'en'] as const) {
      const items = getHomeFaqs(lang);
      expect(items).toHaveLength(4);
      for (const [q, a] of items) {
        expect(q.trim().length).toBeGreaterThan(0);
        expect(a.trim().length).toBeGreaterThan(0);
        expect(q).not.toMatch(forbidden);
        expect(a).not.toMatch(forbidden);
      }
    }
  });
});
