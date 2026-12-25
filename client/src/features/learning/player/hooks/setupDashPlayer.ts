/** Dynamic dash.js / EME player initialization and cleanup. */
import type * as DashJsTypes from 'dashjs';
import type { MutableRefObject } from 'react';
import { awaitsEncryptionInitData } from '../errors';
import { videoQualityOptions, type VideoQualityOption } from '../playbackOptions';
import { protectedRequestUrl } from '../requests';
import { authHeaders, clear as clearSession } from '../session';
import type { reducePlayerState } from '../state';

export type MediaPlayerClass = ReturnType<ReturnType<typeof DashJsTypes.MediaPlayer>['create']>;
type Interceptor = Parameters<MediaPlayerClass['addRequestInterceptor']>[0];
type InterceptedRequest = Parameters<Interceptor>[0];
type Dispatch = (event: Parameters<typeof reducePlayerState>[1]) => void;

export function setupDashPlayer({
  video,
  playerRef,
  keySystem,
  manifestUrl,
  licenseUrl,
  dispatch,
  onErrorRef,
  setCanPlay,
  setQualities,
  captureProgress,
  reportProgress,
}: {
  video: HTMLVideoElement;
  playerRef: MutableRefObject<MediaPlayerClass | null>;
  keySystem: string;
  manifestUrl: string;
  licenseUrl: string;
  dispatch: Dispatch;
  onErrorRef: MutableRefObject<((code: string) => void) | undefined>;
  setCanPlay: (ready: boolean) => void;
  setQualities: (options: VideoQualityOption[]) => void;
  captureProgress: (video: HTMLVideoElement, completed?: boolean) => void;
  reportProgress: (completed: boolean, keepalive?: boolean) => void;
}): () => void {
  let player: MediaPlayerClass | null = null;
  let active = true;

  const interceptor: Interceptor = async (request: InterceptedRequest) => {
    const url = protectedRequestUrl(request.url, manifestUrl, licenseUrl);
    const headers = authHeaders();
    if (Object.keys(headers).length === 0) return { ...request, url };
    return { ...request, url, headers: { ...(request.headers ?? {}), ...headers } };
  };

  const initialize = async () => {
    try {
      const dashjs = await import('dashjs');
      if (!active) return;
      player = dashjs.MediaPlayer().create();
      playerRef.current = player;
      player.setProtectionData({
        [keySystem]: {
          serverURL: licenseUrl,
          httpRequestHeaders: { 'Content-Type': 'application/octet-stream', ...authHeaders() },
        },
      });
      player.updateSettings({
        debug: { logLevel: 0 },
        streaming: {
          lastBitrateCachingInfo: { enabled: false },
          lastMediaSettingsCachingInfo: { enabled: false },
          retryAttempts: { MPD: 2, MediaSegment: 2 },
          buffer: { fastSwitchEnabled: true },
        },
      });
      player.addRequestInterceptor(interceptor);
      player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
        if (playerRef.current !== player || !player) return;
        try { setQualities(videoQualityOptions(player.getRepresentationsByType('video'))); } catch { setQualities([]); }
        setCanPlay(true);
        dispatch({ type: 'LOADING' });
      });
      player.on(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, () => {
        dispatch({ type: 'READY' });
      });
      player.on(dashjs.MediaPlayer.events.STREAM_ACTIVATED, () => {
        if (playerRef.current !== player || !player) return;
        try { setQualities(videoQualityOptions(player.getRepresentationsByType('video'))); } catch { setQualities([]); }
      });
      player.on(dashjs.MediaPlayer.events.PLAYBACK_ERROR, () => {
        dispatch({ type: 'FAILED', code: 'PLAYBACK_ERROR' });
        onErrorRef.current?.('PLAYBACK_ERROR');
      });
      player.on(dashjs.MediaPlayer.events.ERROR, (event: { error?: unknown }) => {
        const detail = event.error;
        if (awaitsEncryptionInitData(detail)) return;
        const numeric = detail && typeof detail === 'object' && 'code' in detail ? detail.code : null;
        const code =
          typeof numeric === 'number' && Number.isSafeInteger(numeric)
            ? `DASH_${numeric}`
            : 'STREAM_SETUP_ERROR';
        dispatch({ type: 'FAILED', code });
        onErrorRef.current?.(code);
      });
      player.initialize(video, manifestUrl, false);
    } catch {
      if (!active) return;
      playerRef.current = null;
      dispatch({ type: 'FAILED', code: 'PLAYER_INIT_FAILED' });
      onErrorRef.current?.('PLAYER_INIT_FAILED');
    }
  };
  void initialize();

  return () => {
    active = false;
    captureProgress(video);
    reportProgress(false, true);
    try {
      player?.removeRequestInterceptor(interceptor);
      player?.reset();
      player?.destroy();
    } catch {
      // A teardown failure must never break navigation.
    }
    playerRef.current = null;
    clearSession();
  };
}
