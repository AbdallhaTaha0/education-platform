import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronDown } from '../../../components/ui/Icons';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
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

const TIMEUPDATE_THROTTLE_MS = 250;

const PlayerSettingsMenu = memo(function PlayerSettingsMenu({
  lang,
  settingsPage,
  setSettingsPage,
  setSettingsOpen,
  useMobileSheet,
  rate,
  quality,
  qualityOptionsList,
  currentQualityLabel,
  volumePercent,
  muted,
  volume,
  disabled,
  hasQualities,
  videoRef,
  onQualityChange,
}: {
  lang: 'ar' | 'en';
  settingsPage: 'main' | 'speed' | 'quality' | 'volume';
  setSettingsPage: (page: 'main' | 'speed' | 'quality' | 'volume') => void;
  setSettingsOpen: (open: boolean) => void;
  useMobileSheet: boolean;
  rate: number;
  quality: string;
  qualityOptionsList: Array<{ id: string; label: string }>;
  currentQualityLabel: string | undefined;
  volumePercent: number;
  muted: boolean;
  volume: number;
  disabled: boolean;
  hasQualities: boolean;
  videoRef: RefObject<HTMLVideoElement>;
  onQualityChange: (value: string) => void;
}) {
  const subPageTitle =
    settingsPage === 'speed'
      ? lang === 'ar'
        ? 'السرعة'
        : 'Speed'
      : settingsPage === 'quality'
        ? lang === 'ar'
          ? 'الجودة'
          : 'Quality'
        : lang === 'ar'
          ? 'مستوى الصوت'
          : 'Volume';

  return (
    <>
      {settingsPage === 'main' ? (
        <>
          <button
            type="button"
            className={
              useMobileSheet
                ? 'flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm font-bold text-ink transition-colors hover:border-border-strong'
                : 'learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated'
            }
            data-testid="player-speed"
            onClick={() => setSettingsPage('speed')}
          >
            <span>{lang === 'ar' ? 'السرعة' : 'Speed'}</span>
            <span
              className={
                useMobileSheet
                  ? 'inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-muted'
                  : 'learning-player-settings__value inline-flex items-center gap-1 tabular-nums'
              }
              dir="ltr"
            >
              <span>{rate}x</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
            </span>
          </button>
          <button
            type="button"
            className={
              useMobileSheet
                ? 'flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm font-bold text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50'
                : 'learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated'
            }
            data-testid="player-quality"
            disabled={!hasQualities}
            onClick={() => setSettingsPage('quality')}
          >
            <span>{lang === 'ar' ? 'الجودة' : 'Quality'}</span>
            <span
              className={
                useMobileSheet
                  ? 'inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-muted'
                  : 'learning-player-settings__value inline-flex items-center gap-1 tabular-nums'
              }
            >
              <span className="truncate">{currentQualityLabel}</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
            </span>
          </button>
          <button
            type="button"
            className={
              useMobileSheet
                ? 'flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm font-bold text-ink transition-colors hover:border-border-strong'
                : 'learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated'
            }
            data-testid="player-volume-settings"
            onClick={() => setSettingsPage('volume')}
          >
            <span>{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
            <span
              className={
                useMobileSheet
                  ? 'inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-muted'
                  : 'learning-player-settings__value inline-flex items-center gap-1 tabular-nums'
              }
              dir="ltr"
            >
              <span>{volumePercent}%</span>
              <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
            </span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={
              useMobileSheet
                ? 'mb-2 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control px-2 text-sm font-extrabold text-primary-strong hover:bg-interactive'
                : 'learning-player-settings__back rounded-control font-bold transition-colors hover:bg-player-elevated'
            }
            data-testid="player-settings-back"
            onClick={() => setSettingsPage('main')}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="rtl:rotate-180"><path d="m14 6-6 6 6 6" /></svg>
            <span>{subPageTitle}</span>
          </button>
          <div
            className={
              useMobileSheet
                ? settingsPage === 'speed'
                  ? 'grid grid-cols-3 gap-2'
                  : 'space-y-2'
                : `learning-player-settings__options learning-player-settings__options--${settingsPage}`
            }
          >
            {settingsPage === 'speed' ? (
              PLAYBACK_SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  data-testid={`player-speed-${speed}`}
                  aria-pressed={rate === speed}
                  className={
                    useMobileSheet
                      ? `flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm tabular-nums transition-colors ${
                          rate === speed
                            ? 'border-2 border-primary-strong bg-selected font-extrabold text-primary-strong'
                            : 'border-border bg-elevated font-semibold text-ink hover:border-border-strong'
                        }`
                      : 'rounded-control tabular-nums transition-colors'
                  }
                  onClick={() => {
                    const video = videoRef.current;
                    if (video) video.playbackRate = speed;
                    if (useMobileSheet) setSettingsOpen(false);
                    else setSettingsPage('main');
                  }}
                >
                  <span dir="ltr">{speed}x</span>
                  {!useMobileSheet && rate === speed ? (
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                  ) : null}
                </button>
              ))
            ) : settingsPage === 'quality' ? (
              qualityOptionsList.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`player-quality-${option.id}`}
                  aria-pressed={quality === option.id}
                  className={
                    useMobileSheet
                      ? `flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2 text-sm tabular-nums transition-colors ${
                          quality === option.id
                            ? 'border-2 border-primary-strong bg-selected font-extrabold text-primary-strong'
                            : 'border-border bg-elevated font-semibold text-ink hover:border-border-strong'
                        }`
                      : 'rounded-control tabular-nums transition-colors'
                  }
                  onClick={() => {
                    onQualityChange(option.id);
                    if (useMobileSheet) setSettingsOpen(false);
                    else setSettingsPage('main');
                  }}
                >
                  <span>{option.label}</span>
                </button>
              ))
            ) : (
              <label
                className={
                  useMobileSheet
                    ? 'block rounded-xl border border-border bg-elevated p-3.5 text-sm font-bold text-ink'
                    : 'block px-1 py-1 text-xs font-semibold text-player-text'
                }
              >
                <span className="flex items-center justify-between tabular-nums">
                  <span>{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
                  <span dir="ltr">{volumePercent}%</span>
                </span>
                <input
                  type="range"
                  className="mt-2 min-h-11 w-full cursor-pointer accent-[var(--fayq-cyan)]"
                  dir="ltr"
                  data-testid="player-settings-volume"
                  min="0"
                  max="1"
                  step="0.05"
                  value={muted ? 0 : volume}
                  aria-valuetext={`${volumePercent}%`}
                  disabled={disabled}
                  onChange={(event) => {
                    const video = videoRef.current;
                    if (!video) return;
                    video.volume = Number(event.currentTarget.value);
                    video.muted = video.volume === 0;
                  }}
                />
              </label>
            )}
          </div>
        </>
      )}
    </>
  );
});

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
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );
  const useMobileSheet = isMobileViewport && !fullscreen;
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobileViewport(event.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => { if (disabled) setSettingsOpen(false); }, [disabled]);
  useEffect(() => { onSettingsOpenChange?.(settingsOpen); }, [settingsOpen, onSettingsOpenChange]);
  useModalKeyboard(useMobileSheet && settingsOpen, () => setSettingsOpen(false), settingsRef);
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
    if (!useMobileSheet) document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      if (!useMobileSheet) document.removeEventListener('keydown', escape);
    };
  }, [settingsOpen, settingsPage, useMobileSheet]);
  const [media, setMedia] = useState({ paused: true, time: 0, duration: 0, muted: false, volume: 1, rate: 1 });
  const lastTimeUpdateRef = useRef(0);
  const lastWholeSecondRef = useRef(-1);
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
      lastTimeUpdateRef.current = performance.now();
      lastWholeSecondRef.current = Math.floor(Math.max(0, nextTime));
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
      const wholeSec = Math.floor(Math.max(0, nextTime));
      const now = performance.now();
      if (
        wholeSec === lastWholeSecondRef.current &&
        now - lastTimeUpdateRef.current < TIMEUPDATE_THROTTLE_MS
      ) {
        return;
      }
      lastTimeUpdateRef.current = now;
      lastWholeSecondRef.current = wholeSec;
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
    lastTimeUpdateRef.current = performance.now();
    lastWholeSecondRef.current = Math.floor(Math.max(0, time));
    setMedia(current => ({ ...current, time }));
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
        ? lang === 'ar'
          ? 'تلقائي'
          : 'Auto'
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
            lastTimeUpdateRef.current = performance.now();
            lastWholeSecondRef.current = Math.floor(Math.max(0, time));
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
            className="text-player-text transition-[background-color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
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
            onClick={() => {
              setSettingsPage('main');
              setSettingsOpen((open) => !open);
            }}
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
        {settingsOpen && useMobileSheet && typeof document !== 'undefined'
          ? createPortal(
              <>
                <div
                  className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[1px]"
                  aria-hidden="true"
                  onClick={() => setSettingsOpen(false)}
                />
                <div
                  ref={settingsRef}
                  tabIndex={-1}
                  role="dialog"
                  aria-modal="true"
                  aria-label={lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
                  data-testid="player-settings-panel"
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  className="fixed inset-x-0 bottom-0 z-[80] rounded-t-2xl border-t border-border bg-surface p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-2xl"
                >
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
                  <div className="mb-3 flex items-center justify-between gap-2 px-1">
                    <p className="text-sm font-extrabold text-ink">
                      {lang === 'ar' ? 'إعدادات التشغيل' : 'Playback settings'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(false)}
                      aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                      className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-control text-xs font-bold text-muted hover:bg-interactive hover:text-ink"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="space-y-2">{settingsMenuContent}</div>
                </div>
              </>,
              document.body,
            )
          : null}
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
        <label className="learning-player-controls__volume">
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
