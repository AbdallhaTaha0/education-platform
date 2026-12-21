import { describe, expect, it } from 'vitest';
import { activeCourseIdsFromSubscriptions } from './useOwnedCourseIds';

describe('activeCourseIdsFromSubscriptions', () => {
  const now = Date.parse('2026-12-21T00:00:00.000Z');

  it('includes started non-expired and UNTIL_REMOVAL (null expiresAt) courses', () => {
    const active = activeCourseIdsFromSubscriptions(
      [
        {
          courseId: 'c-active',
          startsAt: '2026-12-01T00:00:00.000Z',
          expiresAt: '2027-01-01T00:00:00.000Z',
        },
        {
          courseId: 'c-open',
          startsAt: '2026-12-21T00:00:00.000Z',
          expiresAt: null,
        },
      ],
      now,
    );
    expect([...active].sort()).toEqual(['c-active', 'c-open']);
  });

  it('excludes expired and not-yet-started subscriptions', () => {
    const active = activeCourseIdsFromSubscriptions(
      [
        {
          courseId: 'c-expired',
          startsAt: '2026-10-01T00:00:00.000Z',
          expiresAt: '2026-12-20T23:59:59.000Z',
        },
        {
          courseId: 'c-boundary',
          startsAt: '2026-10-01T00:00:00.000Z',
          expiresAt: '2026-12-21T00:00:00.000Z',
        },
        {
          courseId: 'c-future',
          startsAt: '2026-12-22T00:00:00.000Z',
          expiresAt: '2027-06-01T00:00:00.000Z',
        },
      ],
      now,
    );
    expect(active.size).toBe(0);
  });
});
