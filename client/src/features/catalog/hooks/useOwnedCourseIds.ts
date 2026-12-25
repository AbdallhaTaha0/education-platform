import { useEffect, useState } from 'react';
import { useAuth } from '../../../auth';
import { useRealtimeTick } from '../../notifications/context';
import { fetchMySubscriptions } from '../../purchase/api/client';
import type { SubscriptionView } from '../../purchase/types/models';

const EMPTY_OWNED: ReadonlySet<string> = new Set();

export function activeCourseIdsFromSubscriptions(
  rows: readonly Pick<SubscriptionView, 'courseId' | 'startsAt' | 'expiresAt'>[],
  nowMs: number = Date.now(),
): ReadonlySet<string> {
  const active = new Set<string>();
  for (const s of rows) {
    const started = !s.startsAt || Date.parse(s.startsAt) <= nowMs;
    const notExpired = s.expiresAt === null || Date.parse(s.expiresAt) > nowMs;
    if (started && notExpired) active.add(s.courseId);
  }
  return active;
}

let inflightSubs: { key: string; promise: Promise<SubscriptionView[]>; at: number } | null = null;

function fetchSubscriptionsShared(key: string): Promise<SubscriptionView[]> {
  const now = Date.now();
  if (inflightSubs && inflightSubs.key === key && now - inflightSubs.at < 5_000) {
    return inflightSubs.promise;
  }
  const promise = fetchMySubscriptions().finally(() => {
    if (inflightSubs?.promise === promise) {
      inflightSubs = null;
    }
  });
  inflightSubs = { key, promise, at: now };
  return promise;
}

export function useOwnedCourseIds(): ReadonlySet<string> {
  const { status, user } = useAuth();
  const realtimeTick = useRealtimeTick();
  const [ownedIds, setOwnedIds] = useState<ReadonlySet<string>>(EMPTY_OWNED);
  const isStudent = status === 'authenticated' && user?.role === 'STUDENT';

  useEffect(() => {
    if (!isStudent) {
      setOwnedIds(EMPTY_OWNED);
      return;
    }
    let live = true;
    const key = `${user?.id ?? ''}:${realtimeTick}`;
    void fetchSubscriptionsShared(key)
      .then((rows) => {
        if (!live) return;
        setOwnedIds(activeCourseIdsFromSubscriptions(rows));
      })
      .catch(() => {
        if (live) setOwnedIds(EMPTY_OWNED);
      });
    return () => {
      live = false;
    };
  }, [isStudent, user?.id, realtimeTick]);

  return ownedIds;
}
