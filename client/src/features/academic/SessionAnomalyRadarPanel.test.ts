import { describe, expect, it } from 'vitest';
import { resolveRoute } from '../../routes';
import { anomalyReasonLabel } from './SessionTimelineDialog';
import { notificationHref } from '../notifications/inbox';
import type { NotificationItem } from '../notifications/types';

describe('SessionAnomalyRadar helpers', () => {
  it('renders bilingual Arabic and English reason labels', () => {
    expect(anomalyReasonLabel('HIGH_KICK_VELOCITY', true)).toBe('تكرار إخراج الجلسات');
    expect(anomalyReasonLabel('HIGH_KICK_VELOCITY', false)).toBe('High session kicks');
    expect(anomalyReasonLabel('MULTI_DEVICE', true)).toBe('تعدد الأجهزة');
    expect(anomalyReasonLabel('PLAYBACK_PING_PONG', false)).toBe('Playback ping-pong');
  });

  it('resolves Command Palette security radar route cleanly (never not-found)', () => {
    const resolved = resolveRoute('#/admin/analytics?focus=security');
    expect(resolved.route).toBe('admin-analytics');
    expect(resolved.query.get('focus')).toBe('security');
  });

  it('builds admin notification deep link to the flagged student timeline', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    const item = {
      id: 'n1',
      type: 'SESSION_ANOMALY_DETECTED',
      schemaVersion: 1,
      sequence: '1',
      titleAr: 't',
      titleEn: 't',
      bodyAr: 'b',
      bodyEn: 'b',
      createdAt: '2026-12-26T00:00:00.000Z',
      occurredAt: '2026-12-26T00:00:00.000Z',
      expiresAt: '2027-06-26T00:00:00.000Z',
      readAt: null,
      target: { kind: 'ADMIN_SESSION_ANOMALY', studentId: id },
    } satisfies NotificationItem;
    expect(notificationHref(item)).toBe(`#/admin/analytics?anomalyStudent=${id}`);
    expect(notificationHref({ ...item, target: { kind: 'ADMIN_SESSION_ANOMALY' } })).toBe(
      '#/admin/analytics',
    );
  });
});
