import { useEffect, useRef, useState, type RefObject } from 'react';
import { IconChevronDown } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import type { PlayerLabels } from './PlayerChrome';
import { PLAYBACK_SPEEDS, type VideoQualityOption } from './playbackOptions';

const PLAYER_RATE_KEY = 'fayq_player_rate';
const PLAYER_VOLUME_KEY = 'fayq_player_volume';

function readStoredRate(): number | null {
  try {
    const raw = window.localStorage.getItem(PLAYER_RATE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return (PLAYBACK_SPEEDS as readonly number[]).includes(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readStoredVolume(): number | null {
  try {
    const raw = window.localStorage.getItem(PLAYER_VOLUME_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 1 ? parsed : null;
  } catch {
    return null;
  }
}

function saveStoredRate(rate: number): void {
  try {
    if ((PLAYBACK_SPEEDS as readonly number[]).includes(rate)) {
      window.localStorage.setItem(PLAYER_RATE_KEY, String(rate));
    }
  } catch {
    /* ignore storage quota / private mode */
  }
}

function saveStoredVolume(volume: number): void {
  try {
    if (Number.isFinite(volume) && volume > 0 && volume <= 1) {
      window.localStorage.setItem(PLAYER_VOLUME_KEY, String(Math.round(volume * 100) / 100));
    }
  } catch {
    /* ignore storage quota / private mode */
  }
}

const clock = (seconds: number) => {
  const whole = Math.floor(Number.isFinite(seconds) ? Math.max(0, seconds) : 0);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
};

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<'main' | 'speed' | 'quality' | 'volume'>('main');
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (disabled) setSettingsOpen(false); }, [disabled]);
  useEffect(() => { onSettingsOpenChange?.(settingsOpen); }, [settingsOpen, onSettingsOpenChange]);
  useEffect(() => {
    if (!settingsOpen) return;
    const panel = settingsRef.current;
    (panel?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? panel?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node) && !settingsButtonRef.current?.contains(event.target as Node)) setSettingsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSettingsOpen(false); settingsButtonRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
  }, [settingsOpen, settingsPage]);
  const [media, setMedia] = useState({ paused: true, time: 0, duration: 0, muted: false, volume: 1, rate: 1 });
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
    const sync = () =>
      setMedia({
        paused: video.paused,
        time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        muted: video.muted || video.volume === 0,
        volume: video.volume,
        rate: video.playbackRate,
      });
    const events = [
      'play',
      'pause',
      'ended',
      'timeupdate',
      'loadedmetadata',
      'durationchange',
      'volumechange',
      'ratechange',
      'emptied',
    ];
    events.forEach((event) => video.addEventListener(event, sync));
    video.addEventListener('loadedmetadata', applyStoredPrefs);
    video.addEventListener('ratechange', onRateChange);
    video.addEventListener('volumechange', onVolumeChange);
    sync();
    return () => {
      events.forEach((event) => video.removeEventListener(event, sync));
      video.removeEventListener('loadedmetadata', applyStoredPrefs);
      video.removeEventListener('ratechange', onRateChange);
      video.removeEventListener('volumechange', onVolumeChange);
    };
  }, [videoRef]);
  const playLabel = media.paused ? labels.play : labels.pause;
  const muteLabel = media.muted
    ? lang === 'ar'
      ? 'تشغيل الصوت'
      : 'Unmute'
    : lang === 'ar'
      ? 'كتم الصوت'
      : 'Mute';
  const fullscreenLabel = fullscreen ? labels.exitFullscreen : labels.fullscreen;
  const skip = (seconds: number) => {
    const video = videoRef.current;
    if (disabled || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const time = Math.min(video.duration, Math.max(0, video.currentTime + seconds));
    video.currentTime = time;
    setMedia(current => ({ ...current, time }));
  };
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
        aria-valuetext={clock(media.time) + ' / ' + clock(media.duration)}
        min="0"
        max={media.duration || 0}
        step="0.1"
        value={Math.min(media.time, media.duration)}
        disabled={disabled || media.duration <= 0}
        className="mb-1 cursor-pointer accent-[var(--fayq-cyan)] disabled:cursor-not-allowed disabled:opacity-45"
        onChange={(event) => {
          const video = videoRef.current;
          if (video) {
            const time = Number(event.currentTarget.value);
            video.currentTime = time;
            setMedia(current => ({ ...current, time }));
          }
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
        {([-10, 10] as const).map(seconds => {
          const label = seconds < 0
            ? (lang === 'ar' ? 'رجوع 10 ثواني' : 'Rewind 10 seconds')
            : (lang === 'ar' ? 'تقديم 10 ثواني' : 'Forward 10 seconds');
          return <button key={seconds} type="button" data-testid={seconds < 0 ? 'player-rewind' : 'player-forward'}
            aria-label={label} title={label} disabled={disabled || media.duration <= 0}
            className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed [@container(max-width:560px)]:hidden"
            onClick={() => skip(seconds)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <g transform={seconds > 0 ? 'translate(24 0) scale(-1 1)' : undefined}>
                <path d="M4 3v5h5M4.5 7.5A8 8 0 0 1 20 10" />
              </g>
              <text x="12" y="21" textAnchor="middle" fill="currentColor" stroke="none" fontSize="11" fontFamily="Arial, sans-serif">10</text>
            </svg>
          </button>;
        })}
        <span className="learning-player-controls__time px-1.5 font-semibold tabular-nums text-player-text">
          {clock(media.time)} / {clock(media.duration)}
        </span>
        <div className="learning-player-controls__spacer" />
        <button type="button" ref={settingsButtonRef} data-testid="player-settings" disabled={disabled}
          aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'} aria-expanded={settingsOpen}
          title={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
          className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
          onClick={() => { setSettingsPage('main'); setSettingsOpen(open => !open); }}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 7h5m6 0h5M4 17h9m6 0h1" /><circle cx="12" cy="7" r="3" /><circle cx="16" cy="17" r="3" />
          </svg>
        </button>
        {settingsOpen && <div ref={settingsRef} className="learning-player-settings space-y-1 text-player-text" data-testid="player-settings-panel" dir={lang === 'ar' ? 'rtl' : 'ltr'} role="group" aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
          onBlur={event => { const next = event.relatedTarget; if (next && !event.currentTarget.contains(next) && !settingsButtonRef.current?.contains(next)) setSettingsOpen(false); }}>
        {settingsPage === 'main' ? <>
          <button type="button" className="learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated" data-testid="player-speed" onClick={() => setSettingsPage('speed')}>
            <span>{lang === 'ar' ? 'السرعة' : 'Speed'}</span>
            <span className="learning-player-settings__value inline-flex items-center gap-1 tabular-nums" dir="ltr">
              <span>{media.rate}x</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 text-player-muted" />
            </span>
          </button>
          <button type="button" className="learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated" data-testid="player-quality" disabled={qualities.length === 0} onClick={() => setSettingsPage('quality')}>
            <span>{lang === 'ar' ? 'الجودة' : 'Quality'}</span>
            <span className="learning-player-settings__value inline-flex items-center gap-1 tabular-nums">
              <span className="truncate">{quality === 'auto' ? (lang === 'ar' ? 'تلقائي' : 'Auto') : qualities.find(option => `representation:${option.id}` === quality)?.label}</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 text-player-muted" />
            </span>
          </button>
          <button type="button" className="learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated" data-testid="player-volume-settings" onClick={() => setSettingsPage('volume')}>
            <span>{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
            <span className="learning-player-settings__value inline-flex items-center gap-1 tabular-nums" dir="ltr">
              <span>{Math.round((media.muted ? 0 : media.volume) * 100)}%</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 text-player-muted" />
            </span>
          </button>
        </> : <>
          <button type="button" className="learning-player-settings__back rounded-control font-bold transition-colors hover:bg-player-elevated" data-testid="player-settings-back" onClick={() => setSettingsPage('main')}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="rtl:rotate-180"><path d="m14 6-6 6 6 6" /></svg>
            <span>{settingsPage === 'speed' ? (lang === 'ar' ? 'السرعة' : 'Speed') : settingsPage === 'quality' ? (lang === 'ar' ? 'الجودة' : 'Quality') : (lang === 'ar' ? 'مستوى الصوت' : 'Volume')}</span>
          </button>
          <div className={`learning-player-settings__options learning-player-settings__options--${settingsPage}`}>
            {settingsPage === 'speed' ? PLAYBACK_SPEEDS.map(rate => <button key={rate} type="button" data-testid={`player-speed-${rate}`} aria-pressed={media.rate === rate}
              className="rounded-control tabular-nums transition-colors"
              onClick={() => { const video = videoRef.current; if (video) video.playbackRate = rate; setSettingsPage('main'); }}>
              <span dir="ltr">{rate}x</span>
              {media.rate === rate ? (
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              ) : null}
            </button>) :
              settingsPage === 'quality' ? [{ id: 'auto', label: lang === 'ar' ? 'تلقائي' : 'Auto' }, ...qualities.map(option => ({ id: `representation:${option.id}`, label: option.label }))].map(option =>
                <button key={option.id} type="button" data-testid={`player-quality-${option.id}`} aria-pressed={quality === option.id}
                  className="rounded-control tabular-nums transition-colors"
                  onClick={() => { onQualityChange(option.id); setSettingsPage('main'); }}>{option.label}</button>) :
              <label className="block px-1 py-1 text-xs font-semibold text-player-text">
                <span className="tabular-nums">{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}: {Math.round((media.muted ? 0 : media.volume) * 100)}%</span>
                <input type="range" className="mt-1 min-h-11 w-full cursor-pointer accent-[var(--fayq-cyan)]" dir="ltr" data-testid="player-settings-volume" min="0" max="1" step="0.05" value={media.muted ? 0 : media.volume}
                  aria-valuetext={`${Math.round((media.muted ? 0 : media.volume) * 100)}%`} disabled={disabled}
                  onChange={event => { const video = videoRef.current; if (!video) return; video.volume = Number(event.currentTarget.value); video.muted = video.volume === 0; }} />
              </label>}
          </div>
        </>}
        </div>}
        <button
          type="button"
          data-testid="player-mute"
          aria-label={muteLabel}
          title={muteLabel}
          disabled={disabled}
          className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed [@container(max-width:560px)]:hidden"
          onClick={() => {
            const video = videoRef.current;
            if (!video) return;
            if (video.volume === 0) video.volume = 1;
            video.muted = !media.muted;
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path
              d={media.muted ? 'm16 9 6 6m0-6-6 6' : 'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14'}
            />
          </svg>
        </button>
        <label className="learning-player-controls__volume [@container(max-width:560px)]:hidden">
          <span className="sr-only">{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
          <input
            type="range"
            data-testid="player-volume"
            min="0"
            max="1"
            step="0.05"
            value={media.muted ? 0 : media.volume}
            aria-valuetext={`${Math.round((media.muted ? 0 : media.volume) * 100)}%`}
            disabled={disabled}
            className="cursor-pointer accent-[var(--fayq-cyan)] disabled:cursor-not-allowed disabled:opacity-45"
            onChange={event => { const video = videoRef.current; if (!video) return; video.volume = Number(event.currentTarget.value); video.muted = video.volume === 0; }}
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
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d={
                fullscreen
                  ? 'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6'
                  : 'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6'
              }
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
