export const ANOMALY_HIGH_THRESHOLD = 65;
export const ANOMALY_MEDIUM_THRESHOLD = 40;
export const NEW_LOGIN_REVOKE_REASON = 'new-login';

export type AnomalyRiskBand = 'HIGH' | 'MEDIUM' | 'LOW';

export type AnomalyReasonCode =
  | 'HIGH_KICK_VELOCITY'
  | 'MULTI_DEVICE'
  | 'MULTI_ISP_CHURN'
  | 'PLAYBACK_PING_PONG'
  | 'MULTI_COUNTRY';

export interface SessionForScoring {
  id: string;
  createdAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
  deviceClass: string | null;
  deviceSignature: string | null;
  cfAsn: number | null;
  cfCountry: string | null;
  cfCity: string | null;
}

export interface PlaybackForScoring {
  startedAt: Date;
}

export interface AnomalyMetrics {
  forcedKicks24h: number;
  forcedKicksWindow: number;
  distinctDevices: number;
  distinctAsns: number;
  distinctCountries: number;
  playbackPingPongs: number;
  totalSessions: number;
}

export interface AnomalyScoreResult {
  score: number;
  band: AnomalyRiskBand;
  reasons: AnomalyReasonCode[];
  metrics: AnomalyMetrics;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const COUNTRY_CHURN_WINDOW_MS = 6 * HOUR_MS;
const PING_PONG_WINDOW_MS = 4 * HOUR_MS;

function hadPlaybackDuringSession(
  session: SessionForScoring,
  nextSessionStartMs: number | null,
  playbacks: PlaybackForScoring[],
): boolean {
  const startMs = session.createdAt.getTime();
  const endMs = session.revokedAt
    ? session.revokedAt.getTime()
    : nextSessionStartMs !== null
      ? nextSessionStartMs
      : Number.POSITIVE_INFINITY;
  return playbacks.some((p) => {
    const t = p.startedAt.getTime();
    return t >= startMs && t <= endMs;
  });
}

/**
 * Egypt-aware deterministic risk scorer for sequential account sharing.
 *
 * Anti-false-positive rules:
 * - Never scores on cfCity alone (Egyptian mobile carriers use heavy CGNAT).
 * - Allows 1–2 devices (phone + laptop) and 1–2 ASNs (WE Wi-Fi + Vodafone 4G) with 0 penalty.
 * - Counts ISP/ASN churn only when paired with >= 3 distinct device signatures.
 * - Only counts `new-login` single-session replacements (ignores logout / password-reset).
 */
export function scoreStudentSessions(input: {
  sessions: SessionForScoring[];
  playbacks: PlaybackForScoring[];
  now: Date;
  windowDays: number;
}): AnomalyScoreResult {
  const nowMs = input.now.getTime();
  const windowCutoffMs = nowMs - Math.max(1, input.windowDays) * DAY_MS;
  const last24hCutoffMs = nowMs - DAY_MS;

  const sorted = [...input.sessions]
    .filter(
      (s) =>
        s.createdAt.getTime() >= windowCutoffMs ||
        (s.revokedAt !== null && s.revokedAt.getTime() >= windowCutoffMs),
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const reasons: AnomalyReasonCode[] = [];
  let score = 0;

  // Signal 1: Forced single-session kicks (0–35 pts)
  let forcedKicks24h = 0;
  let forcedKicksWindow = 0;
  for (const s of sorted) {
    if (s.revokeReason === NEW_LOGIN_REVOKE_REASON && s.revokedAt !== null) {
      forcedKicksWindow += 1;
      if (s.revokedAt.getTime() >= last24hCutoffMs) {
        forcedKicks24h += 1;
      }
    }
  }
  let kickScore = 0;
  if (forcedKicks24h >= 10) kickScore = 35;
  else if (forcedKicks24h >= 7) kickScore = 26;
  else if (forcedKicks24h >= 4) kickScore = 15;

  if (forcedKicksWindow >= 20) kickScore = Math.max(kickScore, 35);
  else if (forcedKicksWindow >= 14) kickScore = Math.max(kickScore, 24);
  else if (forcedKicksWindow >= 10) kickScore = Math.max(kickScore, 12);

  if (kickScore > 0) {
    score += kickScore;
    reasons.push('HIGH_KICK_VELOCITY');
  }

  // Signal 2: Distinct device signatures (0–30 pts)
  const deviceSet = new Set<string>();
  for (const s of sorted) {
    if (s.deviceSignature && s.deviceSignature !== 'other:other:unknown') {
      deviceSet.add(s.deviceSignature);
    }
  }
  const distinctDevices = deviceSet.size;
  let deviceScore = 0;
  if (distinctDevices >= 5) deviceScore = 30;
  else if (distinctDevices === 4) deviceScore = 18;
  else if (distinctDevices === 3) deviceScore = 8;

  if (deviceScore > 0) {
    score += deviceScore;
    reasons.push('MULTI_DEVICE');
  }

  // Signal 3: ISP/ASN churn (0–15 pts, ONLY with >= 3 distinct devices) + Multi-country within 6h (+15 pts)
  const asnSet = new Set<number>();
  const countrySet = new Set<string>();
  let multiCountryFast = false;
  let lastCountry: { code: string; atMs: number } | null = null;

  for (const s of sorted) {
    if (s.cfAsn !== null && s.cfAsn > 0) asnSet.add(s.cfAsn);
    if (s.cfCountry) {
      const code = s.cfCountry.toUpperCase();
      countrySet.add(code);
      const atMs = s.createdAt.getTime();
      if (lastCountry && lastCountry.code !== code && atMs - lastCountry.atMs <= COUNTRY_CHURN_WINDOW_MS) {
        multiCountryFast = true;
      }
      lastCountry = { code, atMs };
    }
  }
  const distinctAsns = asnSet.size;
  const distinctCountries = countrySet.size;

  if (distinctDevices >= 3 && distinctAsns >= 3) {
    score += distinctAsns >= 4 ? 15 : 10;
    reasons.push('MULTI_ISP_CHURN');
  }
  if (multiCountryFast) {
    score += 15;
    reasons.push('MULTI_COUNTRY');
  }

  // Signal 4: Active playback ping-pong across distinct devices within 4h (0–20 pts)
  let playbackPingPongs = 0;
  if (input.playbacks.length > 0 && sorted.length >= 2) {
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const curr = sorted[i]!;
      const next = sorted[i + 1]!;
      if (curr.revokeReason !== NEW_LOGIN_REVOKE_REASON || !curr.revokedAt) continue;
      if (!curr.deviceSignature || !next.deviceSignature) continue;
      if (curr.deviceSignature === next.deviceSignature) continue;
      const gapMs = next.createdAt.getTime() - curr.revokedAt.getTime();
      if (gapMs > PING_PONG_WINDOW_MS) continue;
      const currPlayed = hadPlaybackDuringSession(curr, next.createdAt.getTime(), input.playbacks);
      const nextEndStart = i + 2 < sorted.length ? sorted[i + 2]!.createdAt.getTime() : null;
      const nextPlayed = hadPlaybackDuringSession(next, nextEndStart, input.playbacks);
      if (currPlayed && nextPlayed) {
        playbackPingPongs += 1;
      }
    }
  }
  if (playbackPingPongs >= 4) {
    score += 20;
    reasons.push('PLAYBACK_PING_PONG');
  } else if (playbackPingPongs >= 2) {
    score += 12;
    reasons.push('PLAYBACK_PING_PONG');
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const band: AnomalyRiskBand =
    clampedScore >= ANOMALY_HIGH_THRESHOLD
      ? 'HIGH'
      : clampedScore >= ANOMALY_MEDIUM_THRESHOLD
        ? 'MEDIUM'
        : 'LOW';

  return {
    score: clampedScore,
    band,
    reasons,
    metrics: {
      forcedKicks24h,
      forcedKicksWindow,
      distinctDevices,
      distinctAsns,
      distinctCountries,
      playbackPingPongs,
      totalSessions: sorted.length,
    },
  };
}
