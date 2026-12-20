import { describe, expect, it } from 'vitest';
import { shouldEmitTimeTick } from './PlayerControls';

describe('shouldEmitTimeTick', () => {
  it('emits only 1 update for 4 timeupdate ticks inside the same whole second', () => {
    const ticks = [10.1, 10.35, 10.6, 10.85];
    let lastTime = 9.9;
    let updates = 0;

    for (const nextTime of ticks) {
      if (shouldEmitTimeTick(lastTime, nextTime)) {
        lastTime = nextTime;
        updates += 1;
      }
    }

    expect(updates).toBe(1);
    expect(lastTime).toBe(10.1);
  });

  it('emits when crossing a whole-second boundary and ignores non-finite values', () => {
    expect(shouldEmitTimeTick(10.85, 11.0)).toBe(true);
    expect(shouldEmitTimeTick(11.0, 10.95)).toBe(true);
    expect(shouldEmitTimeTick(-1, 0)).toBe(true);
    expect(shouldEmitTimeTick(10.2, Number.NaN)).toBe(false);
    expect(shouldEmitTimeTick(10.2, Number.POSITIVE_INFINITY)).toBe(false);
    expect(shouldEmitTimeTick(Number.NaN, 10.2)).toBe(true);
  });
});
