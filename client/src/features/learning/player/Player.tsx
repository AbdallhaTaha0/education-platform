/**
 * DASH/EME lesson player (M5).
 *
 * Uses dashjs for DRM/DASH playback or native <video> for No-DRM lessons.
 * All manifest, segment and license requests carry the transient bearer token
 * that lives in player/session.ts.
 */
import { useCallback, useRef, useState } from 'react';
import { IconPlay } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import type { PlaybackGrant, PlayerState } from '../types/models';
import { usePlayerFullscreen } from './fullscreen';
import type { MediaPlayerClass } from './hooks/setupDashPlayer';
import { usePlayerEngine } from './hooks/usePlayerEngine';
import { usePlayerInteractions } from './hooks/usePlayerInteractions';
import { usePlayerTracking } from './hooks/usePlayerTracking';
import type { VideoQualityOption } from './playbackOptions';
import { PlayerOverlay, WatermarkOverlay, type PlayerLabels } from './PlayerChrome';
import { PlayerControls } from './PlayerControls';
import { PlayerStatusBar } from './PlayerStatusBar';
import { clear as clearSession } from './session';
import { INITIAL_PLAYER_STATE, reducePlayerState } from './state';

export type { PlayerLabels };

export interface PlayerProps {
  grant: PlaybackGrant;
  labels: PlayerLabels;
  entitlementLost?: boolean;
  autoPlay?: boolean;
  courseRef?: string | null;
  lessonId?: string | null;
  onProgress?: (
    positionSeconds: number,
    durationSeconds: number | null,
    completed: boolean,
    keepalive?: boolean,
  ) => void;
  onEnded?: () => void;
  onError?: (code: string) => void;
  onExpire?: () => void;
  onRetry?: () => void;
  nextAction?: { label: string; onClick: () => void } | null;
  seekRequest?: { id: number; seconds: number } | null;
  timeGetterRef?: React.MutableRefObject<() => number>;
}

export function DashLessonPlayer({
  grant,
  labels,
  entitlementLost = false,
  autoPlay = false,
  courseRef = null,
  lessonId = null,
  onProgress,
  onEnded,
  onError,
  onExpire,
  onRetry,
  nextAction = null,
  seekRequest = null,
  timeGetterRef,
}: PlayerProps): JSX.Element {
  const { lang } = useLang();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<MediaPlayerClass | null>(null);
  const resumeAppliedRef = useRef(false);
  const grantPositionRef = useRef(0);

  const [state, setState] = useState<PlayerState>(INITIAL_PLAYER_STATE);
  const [canPlay, setCanPlay] = useState(false);
  const [qualities, setQualities] = useState<VideoQualityOption[]>([]);
  const [quality, setQuality] = useState('auto');
  const [qualityFailed, setQualityFailed] = useState(false);
  const { fullscreen, expanded, toggle: toggleFullscreen } = usePlayerFullscreen(frameRef);

  const stateRef = useRef<PlayerState>(INITIAL_PLAYER_STATE);
  const dispatch = useCallback((event: Parameters<typeof reducePlayerState>[1]) => {
    const result = reducePlayerState(stateRef.current, event);
    stateRef.current = result.state;
    setState(result.state);
    if (result.clearCredentials) clearSession();
  }, []);

  const onErrorRef = useRef(onError);
  const onExpireRef = useRef(onExpire);
  const onEndedRef = useRef(onEnded);
  const onProgressRef = useRef(onProgress);
  onErrorRef.current = onError;
  onExpireRef.current = onExpire;
  onEndedRef.current = onEnded;
  onProgressRef.current = onProgress;

  const tr = usePlayerTracking({
    videoRef,
    grant,
    courseRef,
    lessonId,
    resumeAppliedRef,
    grantPositionRef,
    dispatch,
    onProgressRef,
    onEndedRef,
  });

  usePlayerEngine({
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
    captureProgress: tr.captureProgress,
    reportProgress: tr.reportProgress,
  });

  const ix = usePlayerInteractions({
    referenceId: grant.referenceId,
    phase: state.phase,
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
  });

  return (
    <div className="w-full">
      <div
        ref={frameRef}
        tabIndex={0}
        onKeyDown={(event) => { ix.revealControls(); ix.handleFrameKeyDown(event); }}
        onPointerMove={(event) => { if (event.pointerType !== 'touch') ix.revealControls(); }}
        onFocus={ix.revealControls}
        className={`relative aspect-video w-full overflow-hidden rounded-card border border-player-border/70 shadow-lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus learning-video-surface learning-video-frame ${expanded ? 'learning-video-frame--expanded' : ''}`}
        data-reference-id={grant.referenceId}
      >
        <video
          ref={(element: HTMLVideoElement | null) => { videoRef.current = element; }}
          className="h-full w-full select-none"
          playsInline
          preload="metadata"
          controlsList="nodownload noremoteplayback"
          disablePictureInPicture
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
          aria-label={labels.playerLabel}
          onTimeUpdate={tr.handleTimeUpdate}
          onPause={tr.handlePause}
          onCanPlay={tr.handleReady}
          onLoadedMetadata={tr.handleLoadedMetadata}
          onWaiting={tr.handleWaiting}
          onSeeking={tr.observePlayback}
          onSeeked={tr.observePlayback}
          onPlaying={tr.handlePlaying}
          onEnded={tr.handleEnded}
          onPointerUp={ix.handleVideoPointerUp}
          onDoubleClick={() => { if (ix.lastPointerType.current !== 'touch') void toggleFullscreen(); }}
        />
        {ix.seekHint ? (
          <div
            aria-hidden="true"
            dir="ltr"
            data-testid={`player-seek-hint-${ix.seekHint}`}
            className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/25 bg-player-surface/95 px-4 py-2 text-sm font-extrabold tabular-nums text-player-text shadow-lift backdrop-blur-sm ${ix.seekHint === 'left' ? 'left-6' : 'right-6'}`}
          >
            {ix.seekHint === 'left' ? '−10s' : '+10s'}
          </div>
        ) : null}
        <PlayerOverlay phase={state.phase} labels={labels} code={state.errorCode ?? ix.playFailure} canPlay={canPlay} />
        {state.phase === 'ended' && nextAction ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-4 sm:bottom-20">
            <button
              type="button"
              data-testid="player-ended-next-action"
              onClick={nextAction.onClick}
              className="pointer-events-auto inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-ink shadow-lift transition-colors hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            >
              <IconPlay size={16} />
              <span>{nextAction.label}</span>
            </button>
          </div>
        ) : null}
        <PlayerControls
          videoRef={videoRef}
          labels={labels}
          disabled={state.phase === 'expired' || state.phase === 'error'}
          fullscreen={fullscreen}
          qualities={qualities}
          quality={quality}
          onQualityChange={ix.changeQuality}
          onTogglePlayback={ix.toggle}
          onToggleFullscreen={() => void toggleFullscreen()}
          visible={ix.controlsVisible}
          onSettingsOpenChange={ix.setSettingsOpen}
        />
        <WatermarkOverlay grant={grant} />
      </div>
      <PlayerStatusBar
        phase={state.phase}
        labels={labels}
        needsGesture={ix.needsGesture}
        qualityFailed={qualityFailed}
        onRetry={onRetry}
        lang={lang}
      />
    </div>
  );
}
