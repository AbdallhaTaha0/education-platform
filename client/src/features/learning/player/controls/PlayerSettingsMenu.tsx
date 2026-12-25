/** Settings menu content for speed, quality, and volume inside PlayerControls. */
import { memo, type RefObject } from 'react';
import { IconChevronDown } from '../../../../components/ui/Icons';
import { PLAYBACK_SPEEDS } from '../playbackOptions';

export type PlayerSettingsPage = 'main' | 'speed' | 'quality' | 'volume';

export const PlayerSettingsMenu = memo(function PlayerSettingsMenu({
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
  settingsPage: PlayerSettingsPage;
  setSettingsPage: (page: PlayerSettingsPage) => void;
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
      ? lang === 'ar' ? 'السرعة' : 'Speed'
      : settingsPage === 'quality'
        ? lang === 'ar' ? 'الجودة' : 'Quality'
        : lang === 'ar' ? 'مستوى الصوت' : 'Volume';

  const rowClass = useMobileSheet
    ? 'flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm font-bold text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50'
    : 'learning-player-settings__row rounded-control font-semibold transition-colors hover:bg-player-elevated';
  const valueClass = useMobileSheet
    ? 'inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-muted'
    : 'learning-player-settings__value inline-flex items-center gap-1 tabular-nums';

  if (settingsPage === 'main') {
    return (
      <>
        <button type="button" className={rowClass} data-testid="player-speed" onClick={() => setSettingsPage('speed')}>
          <span>{lang === 'ar' ? 'السرعة' : 'Speed'}</span>
          <span className={valueClass}>
            <bdi dir="ltr">{rate}x</bdi>
            <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
          </span>
        </button>
        <button type="button" className={rowClass} data-testid="player-quality" disabled={!hasQualities} onClick={() => setSettingsPage('quality')}>
          <span>{lang === 'ar' ? 'الجودة' : 'Quality'}</span>
          <span className={valueClass}>
            <span className="truncate">{currentQualityLabel}</span>
            <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
          </span>
        </button>
        <button type="button" className={rowClass} data-testid="player-volume-settings" onClick={() => setSettingsPage('volume')}>
          <span>{lang === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
          <span className={valueClass}>
            <bdi dir="ltr">{volumePercent}%</bdi>
            <IconChevronDown size={14} className="-rotate-90 rtl:rotate-90 shrink-0 opacity-75" />
          </span>
        </button>
      </>
    );
  }

  return (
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
            ? settingsPage === 'speed' ? 'grid grid-cols-3 gap-2' : 'space-y-2'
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
  );
});
