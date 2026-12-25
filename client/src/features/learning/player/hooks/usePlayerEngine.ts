/** Coordinates playback session, token expiry, entitlement loss, and engine setup. */
import { useEffect, useRef, type MutableRefObject } from 'react';
import type { PlaybackGrant, PlayerState } from '../../types/models';
import { emeKeyForProvider, isUnsupportedProvider } from '../eme';
import type { VideoQualityOption } from '../playbackOptions';
import { authHeaders, isExpired, setSession } from '../session';
import type { reducePlayerState } from '../state';
import { setupDashPlayer, type MediaPlayerClass } from './setupDashPlayer';
import { setupNoDrmVideo } from './setupNoDrmVideo';

const MAX_TIMER_MS = 2_147_483_647;
type Dispatch = (event: Parameters<typeof reducePlayerState>[1]) => void;

export function usePlayerEngine({
  grant,
  entitlementLost,
  videoRef,
  playerRef,
  stateRef,
  dispatch,
  resumeAppliedRef,
  grantPositionRef,
  onErrorRef,
  onExpireRef,
  setCanPlay,
  setQualities,
  setQuality,
  setQualityFailed,
  captureProgress,
  reportProgress,
}: {
  grant: PlaybackGrant;
  entitlementLost: boolean;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  playerRef: MutableRefObject<MediaPlayerClass | null>;
  stateRef: MutableRefObject<PlayerState>;
  dispatch: Dispatch;
  resumeAppliedRef: MutableRefObject<boolean>;
  grantPositionRef: MutableRefObject<number>;
  onErrorRef: MutableRefObject<((code: string) => void) | undefined>;
  onExpireRef: MutableRefObject<(() => void) | undefined>;
  setCanPlay: (ready: boolean) => void;
  setQualities: (options: VideoQualityOption[]) => void;
  setQuality: (value: string) => void;
  setQualityFailed: (failed: boolean) => void;
  captureProgress: (video: HTMLVideoElement, completed?: boolean) => void;
  reportProgress: (completed: boolean, keepalive?: boolean) => void;
}): void {
  const lastReference = useRef<string | null>(null);
  const latestNoDrmUrlRef = useRef(grant.manifestUrl);
  latestNoDrmUrlRef.current = grant.manifestUrl;
  const noDrmFallbackRetriedRef = useRef(false);

  useEffect(() => {
    setSession({
      referenceId: grant.referenceId,
      playbackSessionId: grant.playbackSessionId,
      playbackToken: grant.playbackToken,
      manifestUrl: grant.manifestUrl,
      licenseUrl: grant.licenseUrl,
      drmProvider: grant.drmProvider,
      tokenExpiresAt: Date.parse(grant.tokenExpiresAt),
      sessionExpiresAt: Date.parse(grant.sessionExpiresAt),
    });
    if (lastReference.current !== grant.referenceId) {
      lastReference.current = grant.referenceId;
      resumeAppliedRef.current = false;
      grantPositionRef.current = grant.resumePositionSeconds;
    }
    if (isExpired()) {
      dispatch({ type: 'EXPIRED' });
      onExpireRef.current?.();
    }
  }, [grant, dispatch, resumeAppliedRef, grantPositionRef, onExpireRef]);

  useEffect(() => {
    const expiresAtMs = Date.parse(grant.tokenExpiresAt);
    if (!Number.isFinite(expiresAtMs) || stateRef.current.phase === 'expired') return;
    const wait = Math.min(expiresAtMs - Date.now(), MAX_TIMER_MS);
    const timer = setTimeout(
      () => {
        if (isExpired()) {
          playerRef.current?.reset();
          videoRef.current?.pause();
          dispatch({ type: 'EXPIRED' });
          onExpireRef.current?.();
        }
      },
      Math.max(wait, 0),
    );
    return () => clearTimeout(timer);
  }, [grant.tokenExpiresAt, dispatch, playerRef, videoRef, stateRef, onExpireRef]);

  useEffect(() => {
    const keySystem = emeKeyForProvider(grant.drmProvider);
    if (keySystem && playerRef.current) {
      playerRef.current.setProtectionData({
        [keySystem]: {
          serverURL: grant.licenseUrl,
          httpRequestHeaders: { 'Content-Type': 'application/octet-stream', ...authHeaders() },
        },
      });
    }
  }, [grant.playbackToken, grant.licenseUrl, grant.drmProvider, playerRef]);

  useEffect(() => {
    if (!entitlementLost) return;
    playerRef.current?.reset();
    videoRef.current?.pause();
    dispatch({ type: 'EXPIRED' });
    onExpireRef.current?.();
  }, [entitlementLost, dispatch, playerRef, videoRef, onExpireRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (video === null) return;
    setCanPlay(false);
    setQualities([]);
    setQuality('auto');
    setQualityFailed(false);
    noDrmFallbackRetriedRef.current = false;

    if (grant.drmProvider === 'NONE') {
      playerRef.current = null;
      return setupNoDrmVideo({
        video,
        latestUrlRef: latestNoDrmUrlRef,
        fallbackRetriedRef: noDrmFallbackRetriedRef,
        resumeAppliedRef,
        grantPositionRef,
        dispatch,
        onErrorRef,
        setCanPlay,
        captureProgress,
        reportProgress,
      });
    }

    const keySystem = emeKeyForProvider(grant.drmProvider);
    if (keySystem === null || isUnsupportedProvider(grant)) {
      dispatch({ type: 'FAILED', code: 'UNSUPPORTED_PROVIDER' });
      onErrorRef.current?.('UNSUPPORTED_PROVIDER');
      return;
    }

    return setupDashPlayer({
      video,
      playerRef,
      keySystem,
      manifestUrl: grant.manifestUrl,
      licenseUrl: grant.licenseUrl,
      dispatch,
      onErrorRef,
      setCanPlay,
      setQualities,
      captureProgress,
      reportProgress,
    });
  }, [
    grant.referenceId,
    grant.licenseUrl,
    grant.drmProvider,
    dispatch,
    captureProgress,
    reportProgress,
    videoRef,
    playerRef,
    resumeAppliedRef,
    grantPositionRef,
    onErrorRef,
    setCanPlay,
    setQualities,
    setQuality,
    setQualityFailed,
  ]);
}
