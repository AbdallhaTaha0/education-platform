import { describe, expect, it } from 'vitest';
import { resolveRoute } from '../../../routes';
import { buildAnalyticsTabHash, resolveAnalyticsTab } from './analyticsTabs';

describe('analyticsTabs', () => {
  it('resolves tab from hash query and notification deep links', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    expect(resolveAnalyticsTab('#/admin/analytics')).toBe('revenue');
    expect(resolveAnalyticsTab('#/admin/analytics?tab=security')).toBe('security');
    expect(resolveAnalyticsTab('#/admin/analytics?focus=security')).toBe('security');
    expect(resolveAnalyticsTab(`#/admin/analytics?anomalyStudent=${id}`)).toBe('security');
    expect(resolveAnalyticsTab('#/admin/analytics?tab=at-risk')).toBe('at-risk');
    expect(resolveAnalyticsTab('#/admin/analytics?tab=unknown')).toBe('revenue');
  });

  it('builds canonical tab hashes while preserving anomalyStudent deep link on security tab', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    expect(buildAnalyticsTabHash('revenue')).toBe('#/admin/analytics');
    expect(buildAnalyticsTabHash('at-risk')).toBe('#/admin/analytics?tab=at-risk');
    expect(buildAnalyticsTabHash('security')).toBe('#/admin/analytics?tab=security');
    expect(buildAnalyticsTabHash('security', `#/admin/analytics?anomalyStudent=${id}`)).toBe(
      `#/admin/analytics?tab=security&anomalyStudent=${id}`,
    );
  });

  it('all analytics tab hashes resolve cleanly to admin-analytics route', () => {
    expect(resolveRoute('#/admin/analytics').route).toBe('admin-analytics');
    expect(resolveRoute('#/admin/analytics?tab=security').route).toBe('admin-analytics');
    expect(resolveRoute('#/admin/analytics?tab=at-risk').route).toBe('admin-analytics');
  });
});
