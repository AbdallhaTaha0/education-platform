/** Hook that syncs HTMLVideoElement state and persisted rate/volume prefs. */
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  readStoredRate,
  readStoredVolume,
  saveStoredRate,
  saveStoredVolume,
  shouldEmitTimeTick,
} from './preferences';

export interface PlayerMediaState {
  paused: boolean;
  time: number;
  duration: number;
  muted: boolean;
  volume: number;
  rate: number;
}

export function usePlayerMediaState(videoRef: RefObject<HTMLVideoElement>) {
  const [media, setMedia] = useState<PlayerMediaState>({
    paused: true,
    time: 0,
    duration: 0,
    muted: false,
    volume: 1,
    rate: 1,
  });
  const lastTimeRef = useRef(-1);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const applyStoredPrefs = () => {
      const savedRate = readStoredRate();
      if (savedRate !== null && video.playbackRate !== savedRate) {
        video.playbackRate = savedRate;
      }
      const savedVol = readStoredVolume();
      if (savedVol !== null && !video.muted && Math.abs(video.volume - savedVol) > 0.01) {
        video.volume = savedVol;
      }
    };
    applyStoredPrefs();

    const onRateChange = () => saveStoredRate(video.playbackRate);
    const onVolumeChange = () => {
      if (!video.muted && video.volume > 0) saveStoredVolume(video.volume);
    };
    const syncImmediate = () => {
      const nextTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      lastTimeRef.current = nextTime;
      setMedia({
        paused: video.paused,
        time: nextTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        muted: video.muted || video.volume === 0,
        volume: video.volume,
        rate: video.playbackRate,
      });
    };
    const syncTime = () => {
      const nextTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (!shouldEmitTimeTick(lastTimeRef.current, nextTime)) return;
      lastTimeRef.current = nextTime;
      setMedia((current) => (current.time === nextTime ? current : { ...current, time: nextTime }));
    };

    const events = [
      'play',
      'pause',
      'ended',
      'loadedmetadata',
      'durationchange',
      'volumechange',
      'ratechange',
      'emptied',
    ];
    events.forEach((event) => video.addEventListener(event, syncImmediate));
    video.addEventListener('timeupdate', syncTime);
    video.addEventListener('loadedmetadata', applyStoredPrefs);
    video.addEventListener('ratechange', onRateChange);
    video.addEventListener('volumechange', onVolumeChange);
    syncImmediate();

    return () => {
      events.forEach((event) => video.removeEventListener(event, syncImmediate));
      video.removeEventListener('timeupdate', syncTime);
      video.removeEventListener('loadedmetadata', applyStoredPrefs);
      video.removeEventListener('ratechange', onRateChange);
      video.removeEventListener('volumechange', onVolumeChange);
    };
  }, [videoRef]);

  return { media, setMedia, lastTimeRef };
}
