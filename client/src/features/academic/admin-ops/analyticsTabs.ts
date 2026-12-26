export type AnalyticsTabId = 'revenue' | 'security' | 'at-risk';

const UUID_RE = /^[0-9a-f-]{36}$/i;

export function readAnalyticsHashParams(hash: string): URLSearchParams {
  const qIdx = hash.indexOf('?');
  if (qIdx === -1) return new URLSearchParams();
  return new URLSearchParams(hash.slice(qIdx + 1));
}

/**
 * Determine which tab of `#/admin/analytics` should be active from the hash query.
 * Deep links from notifications (`?anomalyStudent=<uuid>`) and legacy `?focus=security`
 * both route straight to the `security` tab.
 */
export function resolveAnalyticsTab(hash: string): AnalyticsTabId {
  const params = readAnalyticsHashParams(hash);
  const tab = params.get('tab');
  if (tab === 'security' || params.get('focus') === 'security') return 'security';
  const anomalyStudent = params.get('anomalyStudent');
  if (anomalyStudent && UUID_RE.test(anomalyStudent)) return 'security';
  if (tab === 'at-risk') return 'at-risk';
  return 'revenue';
}

export function buildAnalyticsTabHash(tab: AnalyticsTabId, currentHash = ''): string {
  if (tab === 'revenue') return '#/admin/analytics';
  if (tab === 'at-risk') return '#/admin/analytics?tab=at-risk';
  const params = readAnalyticsHashParams(currentHash);
  const anomalyStudent = params.get('anomalyStudent');
  if (anomalyStudent && UUID_RE.test(anomalyStudent)) {
    return `#/admin/analytics?tab=security&anomalyStudent=${encodeURIComponent(anomalyStudent)}`;
  }
  return '#/admin/analytics?tab=security';
}
