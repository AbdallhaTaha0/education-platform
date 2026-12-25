/** Native HTML5 <video> setup for No-DRM lessons with renewed-URL fallback. */
import type { MutableRefObject } from 'react';
import { classifyMediaFailure } from '../mediaFailure';
import { clear as clearSession } from '../session';
import type { reducePlayerState } from '../state';

type Dispatch = (event: Parameters<typeof reducePlayerState>[1]) => void;

export function setupNoDrmVideo({
  video,
  latestUrlRef,
  fallbackRetriedRef,
  resumeAppliedRef,
  grantPositionRef,
  dispatch,
  onErrorRef,
  setCanPlay,
  captureProgress,
  reportProgress,
}: {
  video: HTMLVideoElement;
  latestUrlRef: MutableRefObject<string>;
  fallbackRetriedRef: MutableRefObject<boolean>;
  resumeAppliedRef: MutableRefObject<boolean>;
  grantPositionRef: MutableRefObject<number>;
  dispatch: Dispatch;
  onErrorRef: MutableRefObject<((code: string) => void) | undefined>;
  setCanPlay: (ready: boolean) => void;
  captureProgress: (video: HTMLVideoElement, completed?: boolean) => void;
  reportProgress: (completed: boolean, keepalive?: boolean) => void;
}): () => void {
  const onMetadata = () => {
    if (video.error === null && video.videoWidth === 0 && video.videoHeight === 0) {
      dispatch({ type: 'FAILED', code: 'UNSUPPORTED_MEDIA' });
      onErrorRef.current?.('UNSUPPORTED_MEDIA');
      return;
    }
    if (!resumeAppliedRef.current) {
      const target = grantPositionRef.current;
      if (target > 0 && Number.isFinite(video.duration) && target < video.duration) {
        video.currentTime = target;
      }
      resumeAppliedRef.current = true;
    }
    dispatch({ type: 'LOADING' });
  };

  const onCanPlay = () => setCanPlay(true);

  const onError = () => {
    if (!video.getAttribute('src')) return;
    const latestUrl = latestUrlRef.current;
    if (!fallbackRetriedRef.current && latestUrl && video.src !== latestUrl) {
      fallbackRetriedRef.current = true;
      const savedTime = Number.isFinite(video.currentTime)
        ? video.currentTime
        : grantPositionRef.current;
      grantPositionRef.current = savedTime;
      resumeAppliedRef.current = false;
      video.src = latestUrl;
      video.load();
      return;
    }
    const code = classifyMediaFailure({
      errorCode: video.error?.code ?? null,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
    });
    dispatch({ type: 'FAILED', code });
    onErrorRef.current?.(code);
  };

  video.addEventListener('loadedmetadata', onMetadata);
  video.addEventListener('canplay', onCanPlay);
  video.addEventListener('error', onError);
  video.src = latestUrlRef.current;
  video.load();

  return () => {
    captureProgress(video);
    reportProgress(false, true);
    if (Number.isFinite(video.currentTime)) grantPositionRef.current = video.currentTime;
    resumeAppliedRef.current = false;
    video.removeEventListener('loadedmetadata', onMetadata);
    video.removeEventListener('canplay', onCanPlay);
    video.removeEventListener('error', onError);
    video.pause();
    video.removeAttribute('src');
    video.load();
    clearSession();
  };
}
