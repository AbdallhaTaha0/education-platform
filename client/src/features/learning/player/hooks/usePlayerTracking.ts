/** View tracking and throttled progress reporting callbacks for DashLessonPlayer. */
import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { PlaybackGrant } from '../../types/models';
import { finishAfterViewFlush } from '../finalViewFlush';
import { shouldFlushProgress, type reducePlayerState } from '../state';
import { useViewTracking } from '../useViewTracking';

const PROGRESS_INTERVAL_MS = 25_000;
type Dispatch = (event: Parameters<typeof reducePlayerState>[1]) => void;

export function usePlayerTracking({
  videoRef,
  grant,
  courseRef,
  lessonId,
  resumeAppliedRef,
  grantPositionRef,
  dispatch,
  onProgressRef,
  onEndedRef,
}: {
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  grant: PlaybackGrant;
  courseRef: string | null;
  lessonId: string | null;
  resumeAppliedRef: MutableRefObject<boolean>;
  grantPositionRef: MutableRefObject<number>;
  dispatch: Dispatch;
  onProgressRef: MutableRefObject<
    ((position: number, duration: number | null, completed: boolean, keepalive?: boolean) => void) | undefined
  >;
  onEndedRef: MutableRefObject<(() => void) | undefined>;
}) {
  const lastFlush = useRef(0);
  const endingGeneration = useRef(0);
  const waitingRef = useRef(false);
  const lastPosition = useRef<{ position: number; duration: number | null; completed: boolean } | null>(null);

  useEffect(() => {
    endingGeneration.current += 1;
    return () => { endingGeneration.current += 1; };
  }, [grant.referenceId]);

  const captureProgress = useCallback((video: HTMLVideoElement, completed = false) => {
    if (!Number.isFinite(video.currentTime) || video.currentTime < 0) return;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
    if (video.currentTime === 0 && !completed && lastPosition.current === null) return;
    lastPosition.current = {
      position: video.currentTime,
      duration,
      completed: completed || lastPosition.current?.completed === true,
    };
  }, []);

  const reportProgress = useCallback(
    (completed: boolean, keepalive = false) => {
      if (videoRef.current) captureProgress(videoRef.current, completed);
      const snapshot = lastPosition.current;
      if (snapshot) onProgressRef.current?.(snapshot.position, snapshot.duration, snapshot.completed, keepalive);
    },
    [captureProgress, videoRef, onProgressRef],
  );

  const tracking = useViewTracking(videoRef, grant, courseRef ?? null, lessonId ?? null);
  const trackingRef = useRef(tracking);
  trackingRef.current = tracking;

  const observePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    trackingRef.current.observe({
      paused: video.paused,
      seeking: video.seeking,
      ended: video.ended,
      waiting: waitingRef.current || video.readyState < 2,
      nowMs: performance.now(),
    });
  }, [videoRef]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (video) captureProgress(video);
    observePlayback();
    const now = Date.now();
    if (!shouldFlushProgress(lastFlush.current, now, PROGRESS_INTERVAL_MS)) return;
    lastFlush.current = now;
    reportProgress(false);
  }, [reportProgress, captureProgress, observePlayback, videoRef]);

  const handlePause = useCallback(() => {
    observePlayback();
    dispatch({ type: 'PAUSED' });
    reportProgress(false);
    void trackingRef.current.flush();
  }, [dispatch, reportProgress, observePlayback]);

  const handleReady = useCallback(() => dispatch({ type: 'READY' }), [dispatch]);
  const handleWaiting = useCallback(() => { waitingRef.current = true; observePlayback(); }, [observePlayback]);
  const handlePlaying = useCallback(() => { waitingRef.current = false; observePlayback(); dispatch({ type: 'PLAYING' }); }, [dispatch, observePlayback]);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (video === null || resumeAppliedRef.current) return;
    resumeAppliedRef.current = true;
    const target = grantPositionRef.current;
    if (target > 0 && Number.isFinite(video.duration) && target < video.duration) video.currentTime = target;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      onProgressRef.current?.(video.currentTime, video.duration, false, false);
    }
  }, [videoRef, resumeAppliedRef, grantPositionRef, onProgressRef]);

  const handleEnded = useCallback(() => {
    observePlayback();
    dispatch({ type: 'ENDED' });
    reportProgress(true);
    const generation = endingGeneration.current;
    const flush = trackingRef.current.flush;
    const finish = onEndedRef.current;
    void finishAfterViewFlush(() => flush({ keepalive: true }), () => finish?.(), () => generation === endingGeneration.current);
  }, [dispatch, reportProgress, observePlayback, onEndedRef]);

  useEffect(() => {
    const flush = () => reportProgress(false, true);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [reportProgress]);

  return {
    captureProgress,
    reportProgress,
    observePlayback,
    handleTimeUpdate,
    handlePause,
    handleReady,
    handleWaiting,
    handlePlaying,
    handleLoadedMetadata,
    handleEnded,
  };
}
