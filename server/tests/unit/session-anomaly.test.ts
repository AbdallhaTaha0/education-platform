import { describe, expect, it } from 'vitest';
import express from 'express';
import { dispatchExpress } from '../../src/worker/bridge.js';
import { extractSessionMeta } from '../../src/modules/identity/session-meta.js';
import {
  ANOMALY_HIGH_THRESHOLD,
  NEW_LOGIN_REVOKE_REASON,
  scoreStudentSessions,
  type SessionForScoring,
} from '../../src/modules/platform-ops/session-anomaly-scoring.js';

function makeSession(overrides: Partial<SessionForScoring> = {}): SessionForScoring {
  const createdAt = overrides.createdAt ?? new Date('2026-12-26T10:00:00.000Z');
  return {
    id: overrides.id ?? crypto.randomUUID(),
    createdAt,
    revokedAt: overrides.revokedAt ?? null,
    revokeReason: overrides.revokeReason ?? null,
    deviceClass: overrides.deviceClass ?? 'mobile',
    deviceSignature: overrides.deviceSignature ?? 'android:chrome:mobile',
    cfAsn: overrides.cfAsn ?? 8452,
    cfCountry: overrides.cfCountry ?? 'EG',
    cfCity: overrides.cfCity ?? 'Cairo',
  };
}

describe('extractSessionMeta', () => {
  it('parses Android Chrome mobile, iPadOS tablet, and Windows Edge desktop', () => {
    const android = extractSessionMeta({
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
        'x-fayq-cf-asn': '36935',
        'x-fayq-cf-country': 'eg',
        'x-fayq-cf-city': 'Giza',
      },
    });
    expect(android).toEqual({
      deviceClass: 'mobile',
      deviceSignature: 'android:chrome:mobile',
      cfAsn: 36935,
      cfCountry: 'EG',
      cfCity: 'Giza',
    });

    const ipad = extractSessionMeta({
      headers: {
        'user-agent': 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
      },
    });
    expect(ipad.deviceClass).toBe('tablet');
    expect(ipad.deviceSignature).toBe('ipados:safari:tablet');

    const edge = extractSessionMeta({
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0',
      },
    });
    expect(edge.deviceClass).toBe('desktop');
    expect(edge.deviceSignature).toBe('windows:edge:desktop');
  });

  it('returns safe defaults and ignores Cloudflare XX/T1 sentinel country codes', () => {
    const empty = extractSessionMeta({
      headers: {
        'x-fayq-cf-asn': 'not-a-number',
        'x-fayq-cf-country': 'EGYPT',
      },
    });
    expect(empty).toEqual({
      deviceClass: 'unknown',
      deviceSignature: 'other:other:unknown',
      cfAsn: null,
      cfCountry: null,
      cfCity: null,
    });

    expect(extractSessionMeta({ headers: { 'x-fayq-cf-country': 'XX' } }).cfCountry).toBeNull();
    expect(extractSessionMeta({ headers: { 'x-fayq-cf-country': 'T1' } }).cfCountry).toBeNull();
  });
});

describe('dispatchExpress Cloudflare header spoofing protection', () => {
  it('strips client-supplied x-fayq-cf-* headers and injects trusted request.cf values', async () => {
    const app = express();
    app.get('/echo-meta', (req, res) => {
      res.json(extractSessionMeta(req));
    });

    const req = new Request('http://127.0.0.1/echo-meta', {
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36',
        'x-fayq-cf-asn': '99999',
        'x-fayq-cf-country': 'US',
        'x-fayq-cf-city': 'SpoofCity',
      },
    });
    Object.defineProperty(req, 'cf', {
      value: { asn: 36935, country: 'EG', city: 'Alexandria' },
      configurable: true,
    });

    const response = await dispatchExpress(app, req, '/echo-meta', '127.0.0.1');
    const json = (await response.json()) as Record<string, unknown>;
    expect(json).toEqual({
      deviceClass: 'mobile',
      deviceSignature: 'android:chrome:mobile',
      cfAsn: 36935,
      cfCountry: 'EG',
      cfCity: 'Alexandria',
    });

    // Without request.cf, spoofed headers must be completely absent (never passed through).
    const reqNoCf = new Request('http://127.0.0.1/echo-meta', {
      headers: {
        'x-fayq-cf-asn': '99999',
        'x-fayq-cf-country': 'US',
        'x-fayq-cf-city': 'SpoofCity',
      },
    });
    const resNoCf = await dispatchExpress(app, reqNoCf, '/echo-meta', '127.0.0.1');
    const jsonNoCf = (await resNoCf.json()) as Record<string, unknown>;
    expect(jsonNoCf['cfAsn']).toBeNull();
    expect(jsonNoCf['cfCountry']).toBeNull();
    expect(jsonNoCf['cfCity']).toBeNull();
  });
});

describe('scoreStudentSessions', () => {
  const now = new Date('2026-12-26T18:00:00.000Z');

  it('scores honest student (2 devices, 2 Egyptian ASNs, 1 kick/day) as LOW (0)', () => {
    const result = scoreStudentSessions({
      now,
      windowDays: 7,
      sessions: [
        makeSession({
          createdAt: new Date('2026-12-26T09:00:00.000Z'),
          revokedAt: new Date('2026-12-26T13:00:00.000Z'),
          revokeReason: NEW_LOGIN_REVOKE_REASON,
          deviceSignature: 'android:chrome:mobile',
          cfAsn: 36935,
          cfCity: 'Cairo',
        }),
        makeSession({
          createdAt: new Date('2026-12-26T13:00:00.000Z'),
          deviceSignature: 'windows:chrome:desktop',
          cfAsn: 8452,
          cfCity: 'Giza',
        }),
      ],
      playbacks: [{ startedAt: new Date('2026-12-26T10:00:00.000Z') }],
    });
    expect(result.score).toBe(0);
    expect(result.band).toBe('LOW');
    expect(result.reasons).toEqual([]);
  });

  it('does NOT penalize Egyptian CGNAT city-hopping on the same device and ASN', () => {
    const cities = ['Cairo', 'Alexandria', 'Mansoura', 'Tanta', 'Zagazig'];
    const sessions = cities.map((city, idx) =>
      makeSession({
        createdAt: new Date(now.getTime() - (cities.length - idx) * 3_600_000),
        deviceSignature: 'android:chrome:mobile',
        cfAsn: 36935,
        cfCity: city,
      }),
    );
    const result = scoreStudentSessions({ now, windowDays: 7, sessions, playbacks: [] });
    expect(result.score).toBe(0);
    expect(result.band).toBe('LOW');
  });

  it('counts sessions created >24h ago that were kicked within 24h in windowDays=1 and detects MULTI_COUNTRY within 6h', () => {
    const result = scoreStudentSessions({
      now,
      windowDays: 1,
      sessions: [
        makeSession({
          createdAt: new Date(now.getTime() - 48 * 3_600_000),
          revokedAt: new Date(now.getTime() - 2 * 3_600_000),
          revokeReason: NEW_LOGIN_REVOKE_REASON,
          cfCountry: 'EG',
        }),
        makeSession({
          createdAt: new Date(now.getTime() - 3 * 3_600_000),
          cfCountry: 'EG',
        }),
        makeSession({
          createdAt: new Date(now.getTime() - 1 * 3_600_000),
          cfCountry: 'SA',
        }),
      ],
      playbacks: [],
    });
    expect(result.metrics.forcedKicks24h).toBe(1);
    expect(result.metrics.distinctCountries).toBe(2);
    expect(result.reasons).toContain('MULTI_COUNTRY');
  });

  it('flags sequential sharing ring with multi-device kicks, ISP churn, and playback ping-pong as HIGH', () => {
    const devices = [
      'android:chrome:mobile',
      'ios:safari:mobile',
      'windows:edge:desktop',
      'macos:safari:desktop',
    ];
    const asns = [8452, 36935, 37069, 24835];
    const sessions: SessionForScoring[] = [];
    const playbacks: Array<{ startedAt: Date }> = [];

    for (let i = 0; i < 10; i += 1) {
      const startMs = now.getTime() - (10 - i) * 60 * 60_000;
      const revokeMs = i < 9 ? startMs + 55 * 60_000 : null;
      sessions.push(
        makeSession({
          createdAt: new Date(startMs),
          revokedAt: revokeMs ? new Date(revokeMs) : null,
          revokeReason: revokeMs ? NEW_LOGIN_REVOKE_REASON : null,
          deviceSignature: devices[i % devices.length]!,
          cfAsn: asns[i % asns.length]!,
        }),
      );
      playbacks.push({ startedAt: new Date(startMs + 10 * 60_000) });
    }

    const result = scoreStudentSessions({ now, windowDays: 7, sessions, playbacks });
    expect(result.score).toBeGreaterThanOrEqual(ANOMALY_HIGH_THRESHOLD);
    expect(result.band).toBe('HIGH');
    expect(result.reasons).toContain('HIGH_KICK_VELOCITY');
    expect(result.reasons).toContain('MULTI_DEVICE');
    expect(result.reasons).toContain('MULTI_ISP_CHURN');
    expect(result.reasons).toContain('PLAYBACK_PING_PONG');
  });
});
