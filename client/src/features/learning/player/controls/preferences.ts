/** Persisted playback preferences and time-tick throttling for PlayerControls. */
import { PLAYBACK_SPEEDS } from '../playbackOptions';

const PLAYER_RATE_KEY = 'fayq_player_rate';
const PLAYER_VOLUME_KEY = 'fayq_player_volume';

export function readStoredRate(): number | null {
  try {
    const raw = window.localStorage.getItem(PLAYER_RATE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return (PLAYBACK_SPEEDS as readonly number[]).includes(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function readStoredVolume(): number | null {
  try {
    const raw = window.localStorage.getItem(PLAYER_VOLUME_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStoredRate(rate: number): void {
  try {
    if ((PLAYBACK_SPEEDS as readonly number[]).includes(rate)) {
      window.localStorage.setItem(PLAYER_RATE_KEY, String(rate));
    }
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function saveStoredVolume(volume: number): void {
  try {
    if (Number.isFinite(volume) && volume > 0 && volume <= 1) {
      window.localStorage.setItem(PLAYER_VOLUME_KEY, String(Math.round(volume * 100) / 100));
    }
  } catch {
    /* ignore storage quota / private mode */
  }
}

/** Emits only when playback crosses into a different whole second. */
export function shouldEmitTimeTick(prevTimeSec: number, nextTimeSec: number): boolean {
  if (!Number.isFinite(nextTimeSec)) return false;
  if (!Number.isFinite(prevTimeSec)) return true;
  return Math.floor(prevTimeSec) !== Math.floor(nextTimeSec);
}
