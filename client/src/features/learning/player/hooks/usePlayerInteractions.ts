/** User interactions: play/toggle, quality switching, seek hints, keyboard, touch, controls auto-hide. */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { PlayerState } from '../../types/models';
import type { VideoQualityOption } from '../playbackOptions';
import { classifyPlayRejection } from '../playRejection';
import type { reducePlayerState } from '../state';
import type { MediaPlayerClass } from './setupDashPlayer';

type Dispatch = (event: Parameters<typeof reducePlayerState>[1]) => void;

export function usePlayerInteractions({
  referenceId,
  phase,
  entitlementLost,
  canPlay,
  autoPlay,
  qualities,
  seekRequest,
  timeGetterRef,
  videoRef,
  playerRef,
  stateRef,
  dispatch,
  onErrorRef,
  toggleFullscreen,
  setQuality,
  setQualityFailed,
}: {
  referenceId: string;
  phase: PlayerState['phase'];
  entitlementLost: boolean;
  canPlay: boolean;
  autoPlay: boolean;
  qualities: VideoQualityOption[];
  seekRequest: { id: number; seconds: number } | null;
  timeGetterRef?: MutableRefObject<() => number>;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  playerRef: MutableRefObject<MediaPlayerClass | null>;
  stateRef: MutableRefObject<PlayerState>;
  dispatch: Dispatch;
  onErrorRef: MutableRefObject<((code: string) => void) | undefined>;
  toggleFullscreen: () => Promise<void> | void;
  setQuality: (value: string) => void;
  setQualityFailed: (failed: boolean) => void;
}) {
  const [needsGesture, setNeedsGesture] = useState(false);
  const [playFailure, setPlayFailure] = useState<string | null>(null);
  const grantIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const autoPlayAttempt = useRef<string | null>(null);
  const lastTouchTap = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const seekHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [seekHint, setSeekHint] = useState<'left' | 'right' | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const controlsTimer = useRef<number | null>(null);
  const lastPointerType = useRef<string>('mouse');

  useEffect(() => {
    grantIdRef.current = referenceId;
    setNeedsGesture(false);
    setPlayFailure(null);
  }, [referenceId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => () => { if (seekHintTimer.current) clearTimeout(seekHintTimer.current); }, []);

  const play = useCallback(() => {
    const video = videoRef.current;
    if (video === null || !video.paused) return;
    setNeedsGesture(false);
    setPlayFailure(null);
    const capturedGrantId = grantIdRef.current;
    const attempt = video.play();
    if (attempt && typeof (attempt as Promise<void>).catch === 'function') {
      (attempt as Promise<void>).catch((err: unknown) => {
        if (!mountedRef.current || grantIdRef.current !== capturedGrantId) return;
        const outcome = classifyPlayRejection((err as { name?: string })?.name ?? '');
        if (outcome.action === 'gesture') { setNeedsGesture(true); return; }
        setPlayFailure(outcome.code);
        dispatch({ type: 'FAILED', code: outcome.code });
        onErrorRef.current?.(outcome.code);
      });
    }
  }, [dispatch, videoRef, onErrorRef]);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) play();
    else video.pause();
  }, [play, videoRef]);

  const changeQuality = useCallback((value: string) => {
    const player = playerRef.current;
    if (!player || !canPlay || entitlementLost || stateRef.current.phase === 'expired' || stateRef.current.phase === 'error') return;
    const id = value.startsWith('representation:') ? value.slice('representation:'.length) : null;
    if (value !== 'auto' && !qualities.some((option) => option.id === id)) return;
    try {
      player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: value === 'auto' } } } });
      if (id !== null) player.setRepresentationForTypeById('video', id, true);
      setQuality(value);
      setQualityFailed(false);
    } catch {
      try { player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } }); setQuality('auto'); } catch { /* preserve existing error handling */ }
      setQualityFailed(true);
    }
  }, [canPlay, entitlementLost, qualities, playerRef, stateRef, setQuality, setQualityFailed]);

  const flashSeekHint = useCallback((side: 'left' | 'right') => {
    setSeekHint(side);
    if (seekHintTimer.current) clearTimeout(seekHintTimer.current);
    seekHintTimer.current = setTimeout(() => setSeekHint(null), 650);
  }, []);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta));
    flashSeekHint(delta < 0 ? 'left' : 'right');
  }, [flashSeekHint, videoRef]);

  const clearControlsTimer = useCallback(() => {
    if (controlsTimer.current !== null) {
      window.clearTimeout(controlsTimer.current);
      controlsTimer.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearControlsTimer();
    const video = videoRef.current;
    if (video && !video.paused && !video.ended && !settingsOpen) {
      controlsTimer.current = window.setTimeout(() => { setControlsVisible(false); }, 3000);
    }
  }, [clearControlsTimer, settingsOpen, videoRef]);

  useEffect(() => {
    if (phase === 'playing' && !settingsOpen) revealControls();
    else { clearControlsTimer(); setControlsVisible(true); }
    return clearControlsTimer;
  }, [phase, settingsOpen, revealControls, clearControlsTimer]);

  const handleVideoPointerUp = useCallback((event: React.PointerEvent<HTMLVideoElement>) => {
    lastPointerType.current = event.pointerType;
    revealControls();
    if (event.pointerType !== 'touch' || !canPlay || entitlementLost) return;
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    const side: 'left' | 'right' | null = ratio < 0.35 ? 'left' : ratio > 0.65 ? 'right' : null;
    if (!side) { lastTouchTap.current = null; return; }
    const now = Date.now();
    const prev = lastTouchTap.current;
    if (prev && prev.side === side && now - prev.time <= 320) {
      lastTouchTap.current = null;
      seekBy(side === 'left' ? -10 : 10);
    } else {
      lastTouchTap.current = { time: now, side };
    }
  }, [canPlay, entitlementLost, seekBy, revealControls, videoRef]);

  const handleFrameKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || entitlementLost || stateRef.current.phase === 'expired' || stateRef.current.phase === 'error') return;
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    const video = videoRef.current;
    const key = event.key;
    if (key === ' ' || key === 'k' || key === 'K') {
      if (key === ' ' && target?.tagName === 'BUTTON') return;
      event.preventDefault();
      toggle();
    } else if (key === 'ArrowLeft' || key === 'j' || key === 'J') { event.preventDefault(); seekBy(-10); }
    else if (key === 'ArrowRight' || key === 'l' || key === 'L') { event.preventDefault(); seekBy(10); }
    else if (key === 'ArrowUp' && video) { event.preventDefault(); video.volume = Math.min(1, Math.round((video.volume + 0.1) * 100) / 100); if (video.volume > 0) video.muted = false; }
    else if (key === 'ArrowDown' && video) { event.preventDefault(); video.volume = Math.max(0, Math.round((video.volume - 0.1) * 100) / 100); if (video.volume === 0) video.muted = true; }
    else if ((key === 'm' || key === 'M') && video) { event.preventDefault(); if (video.volume === 0) video.volume = 1; video.muted = !video.muted; }
    else if (key === 'f' || key === 'F') { event.preventDefault(); void toggleFullscreen(); }
  }, [entitlementLost, seekBy, toggle, toggleFullscreen, stateRef, videoRef]);

  useEffect(() => {
    if (!timeGetterRef) return;
    timeGetterRef.current = () => {
      const video = videoRef.current;
      return video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    };
    return () => { timeGetterRef.current = () => 0; };
  }, [timeGetterRef, videoRef]);

  useEffect(() => {
    if (!seekRequest) return;
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = Math.max(0, Math.min(video.duration, seekRequest.seconds));
  }, [seekRequest, videoRef]);

  useEffect(() => {
    if (!autoPlay || !canPlay || entitlementLost || autoPlayAttempt.current === referenceId) return;
    autoPlayAttempt.current = referenceId;
    play();
  }, [autoPlay, canPlay, entitlementLost, referenceId, play]);

  return {
    needsGesture,
    playFailure,
    seekHint,
    controlsVisible,
    settingsOpen,
    setSettingsOpen,
    lastPointerType,
    toggle,
    changeQuality,
    revealControls,
    handleVideoPointerUp,
    handleFrameKeyDown,
  };
}
