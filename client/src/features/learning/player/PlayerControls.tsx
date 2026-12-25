import { useMemo, type RefObject } from 'react';
import { useLang } from '../../../i18n';
import { formatClock } from '../materials/duration';
import { PlayerSettingsMenu } from './controls/PlayerSettingsMenu';
import { PlayerSettingsSheet } from './controls/PlayerSettingsSheet';
import { usePlayerMediaState } from './controls/usePlayerMediaState';
import { useSettingsPopover } from './controls/useSettingsPopover';
import type { VideoQualityOption } from './playbackOptions';
import type { PlayerLabels } from './PlayerChrome';

export { shouldEmitTimeTick } from './controls/preferences';

/** One bottom bar. Fullscreen targets the frame, including its watermark. */
export function PlayerControls({
  videoRef,
  labels,
  disabled,
  fullscreen,
  onTogglePlayback,
  onToggleFullscreen,
  qualities,
  quality,
  onQualityChange,
  visible = true,
  onSettingsOpenChange,
}: {
  videoRef: RefObject<HTMLVideoElement>;
  labels: PlayerLabels;
  disabled: boolean;
  fullscreen: boolean;
  onTogglePlayback: () => void;
  onToggleFullscreen: () => void;
  qualities: VideoQualityOption[];
  quality: string;
  onQualityChange: (value: string) => void;
  visible?: boolean;
  onSettingsOpenChange?: (open: boolean) => void;
}) {
  const { lang } = useLang();
  const { media, setMedia, lastTimeRef } = usePlayerMediaState(videoRef);
  const {
    settingsOpen,
    setSettingsOpen,
    settingsPage,
    setSettingsPage,
    useMobileSheet,
    settingsRef,
    settingsButtonRef,
  } = useSettingsPopover({ disabled, fullscreen, onSettingsOpenChange });

  const playLabel = media.paused ? labels.play : labels.pause;
  const muteLabel = media.muted ? (lang === 'ar' ? 'تشغيل الصوت' : 'Unmute') : (lang === 'ar' ? 'كتم الصوت' : 'Mute');
  const fullscreenLabel = fullscreen ? labels.exitFullscreen : labels.fullscreen;
  const skip = (seconds: number) => {
    const video = videoRef.current;
    if (disabled || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const time = Math.min(video.duration, Math.max(0, video.currentTime + seconds));
    video.currentTime = time;
    lastTimeRef.current = time;
    setMedia((current) => ({ ...current, time }));
  };

  const qualityOptionsList = useMemo(
    () => [
      { id: 'auto', label: lang === 'ar' ? 'تلقائي' : 'Auto' },
      ...qualities.map((option) => ({ id: `representation:${option.id}`, label: option.label })),
    ],
    [lang, qualities],
  );
  const currentQualityLabel = useMemo(
    () =>
      quality === 'auto'
        ? lang === 'ar' ? 'تلقائي' : 'Auto'
        : qualities.find((option) => `representation:${option.id}` === quality)?.label,
    [lang, qualities, quality],
  );
  const volumePercent = Math.round((media.muted ? 0 : media.volume) * 100);
  const settingsMenuContent = (
    <PlayerSettingsMenu
      lang={lang}
      settingsPage={settingsPage}
      setSettingsPage={setSettingsPage}
      setSettingsOpen={setSettingsOpen}
      useMobileSheet={useMobileSheet}
      rate={media.rate}
      quality={quality}
      qualityOptionsList={qualityOptionsList}
      currentQualityLabel={currentQualityLabel}
      volumePercent={volumePercent}
      muted={media.muted}
      volume={media.volume}
      disabled={disabled}
      hasQualities={qualities.length > 0}
      videoRef={videoRef}
      onQualityChange={onQualityChange}
    />
  );

  return (
    <div
      className={`learning-player-controls transition-opacity duration-200 ${visible || settingsOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      dir="ltr"
      data-testid="player-controls"
    >
      <input
        type="range"
        data-testid="player-seek"
        aria-label={lang === 'ar' ? 'موضع التشغيل' : 'Playback position'}
        aria-valuetext={`${formatClock(media.time)} / ${formatClock(media.duration)}`}
        min="0"
        max={media.duration || 0}
        step="0.1"
        value={Math.min(media.time, media.duration)}
        disabled={disabled || media.duration <= 0}
        className="mb-1 cursor-pointer accent-[var(--fayq-cyan)] disabled:cursor-not-allowed disabled:opacity-45"
        onChange={(event) => {
          const video = videoRef.current;
          if (!video) return;
          const time = Number(event.currentTarget.value);
          video.currentTime = time;
          lastTimeRef.current = time;
          setMedia((current) => ({ ...current, time }));
        }}
      />
      <div className="learning-player-controls__row">
        <button
          type="button"
          data-testid="player-toggle-playback"
          aria-label={playLabel}
          title={playLabel}
          disabled={disabled}
          className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
          onClick={onTogglePlayback}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            {media.paused ? <path d="m7 4 14 8-14 8z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
          </svg>
        </button>
        {([-10, 10] as const).map((seconds) => {
          const label = seconds < 0
            ? (lang === 'ar' ? 'رجوع 10 ثواني' : 'Rewind 10 seconds')
            : (lang === 'ar' ? 'تقديم 10 ثواني' : 'Forward 10 seconds');
          return (
            <button
              key={seconds}
              type="button"
              data-testid={seconds < 0 ? 'player-rewind' : 'player-forward'}
              aria-label={label}
              title={label}
              disabled={disabled || media.duration <= 0}
              className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
              onClick={() => skip(seconds)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <g transform={seconds > 0 ? 'translate(24 0) scale(-1 1)' : undefined}>
                  <path d="M4 3v5h5M4.5 7.5A8 8 0 0 1 20 10" />
                </g>
                <text x="12" y="21" textAnchor="middle" fill="currentColor" stroke="none" fontSize="11" fontFamily="Arial, sans-serif">10</text>
              </svg>
            </button>
          );
        })}
        <span className="learning-player-controls__time px-1.5 font-semibold tabular-nums text-player-text">
          {formatClock(media.time)} / {formatClock(media.duration)}
        </span>
        <div className="learning-player-controls__spacer" />
        <div className="relative inline-flex">
          <button
            type="button"
            ref={settingsButtonRef}
            data-testid="player-settings"
            disabled={disabled}
            aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
            aria-expanded={settingsOpen}
            title={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
            className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
            onClick={() => { setSettingsPage('main'); setSettingsOpen((open) => !open); }}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 7h5m6 0h5M4 17h9m6 0h1" /><circle cx="12" cy="7" r="3" /><circle cx="16" cy="17" r="3" />
            </svg>
          </button>
          {settingsOpen && !useMobileSheet ? (
            <div
              ref={settingsRef}
              className="learning-player-settings space-y-1 text-player-text"
              data-testid="player-settings-panel"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              role="group"
              aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
              onBlur={(event) => {
                const next = event.relatedTarget;
                if (next && !event.currentTarget.contains(next) && !settingsButtonRef.current?.contains(next)) {
                  setSettingsOpen(false);
                }
              }}
            >
              {settingsMenuContent}
            </div>
          ) : null}
        </div>
        {settingsOpen && useMobileSheet ? (
          <PlayerSettingsSheet sheetRef={settingsRef} lang={lang} onClose={() => setSettingsOpen(false)}>
            {settingsMenuContent}
          </PlayerSettingsSheet>
        ) : null}
        <button
          type="button"
          data-testid="player-mute"
          aria-label={muteLabel}
          title={muteLabel}
          disabled={disabled}
          className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
          onClick={() => {
            const video = videoRef.current;
            if (!video) return;
            if (video.volume === 0) video.volume = 1;
            video.muted = !media.muted;
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path d={media.muted ? 'm16 9 6 6m0-6-6 6' : 'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14'} />
          </svg>
        </button>
        <label className="learning-player-controls__volume">
          <span className="sr-only">{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
          <input
            type="range"
            data-testid="player-volume"
            min="0"
            max="1"
            step="0.05"
            value={media.muted ? 0 : media.volume}
            aria-valuetext={`${volumePercent}%`}
            disabled={disabled}
            className="cursor-pointer accent-[var(--fayq-cyan)] disabled:cursor-not-allowed disabled:opacity-45"
            onChange={(event) => {
              const video = videoRef.current;
              if (!video) return;
              video.volume = Number(event.currentTarget.value);
              video.muted = video.volume === 0;
            }}
          />
        </label>
        <button
          type="button"
          data-testid="player-fullscreen"
          aria-label={fullscreenLabel}
          title={fullscreenLabel}
          aria-pressed={fullscreen}
          className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95"
          onClick={onToggleFullscreen}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d={fullscreen ? 'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6' : 'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6'} />
          </svg>
        </button>
      </div>
    </div>
  );
}
