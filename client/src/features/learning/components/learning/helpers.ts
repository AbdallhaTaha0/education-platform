/** Shared types and formatting helpers for learning components. */

export interface LearningLabels {
  active: string;
  expired: string;
  continueLearning: string;
  renew: string;
  expiresOn: string;
  progress: string;
  completed: string;
  notStarted: string;
  resume: string;
  lessonCount: string;
  emptyActive: string;
  emptyExpired: string;
  noSubscription: string;
  browseCourses: string;
}

export function formatResumeClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatDailyPace(
  remainingDurationSeconds: number | null | undefined,
  expiresAt: string | null,
  lang: 'ar' | 'en',
): string | null {
  if (!remainingDurationSeconds || remainingDurationSeconds <= 0 || !expiresAt) return null;
  const daysLeft = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (!Number.isFinite(daysLeft) || daysLeft <= 0 || daysLeft > 60) return null;
  const minsPerDay = Math.max(1, Math.ceil(remainingDurationSeconds / 60 / daysLeft));
  if (minsPerDay >= 60) {
    const hours = Math.floor(minsPerDay / 60);
    const remMins = minsPerDay % 60;
    return lang === 'ar'
      ? `~${hours} س${remMins > 0 ? ` ${remMins} د` : ''}/يوم قبل الانتهاء`
      : `~${hours}h${remMins > 0 ? ` ${remMins}m` : ''}/day to finish on time`;
  }
  return lang === 'ar'
    ? `~${minsPerDay} د/يوم قبل الانتهاء`
    : `~${minsPerDay}m/day to finish on time`;
}

export function formatDate(value: string, lang: 'ar' | 'en'): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Cairo',
  }).format(date);
}
