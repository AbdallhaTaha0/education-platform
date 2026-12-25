/** Status bar below the player frame showing retry button, live phase, and quality errors. */
import { IconAlert, IconCheck, IconClock, IconPlay } from '../../../components/ui/Icons';
import type { PlayerState } from '../types/models';
import { phaseLabel, type PlayerLabels } from './PlayerChrome';

export function PlayerStatusBar({
  phase,
  labels,
  needsGesture,
  qualityFailed,
  onRetry,
  lang,
}: {
  phase: PlayerState['phase'];
  labels: PlayerLabels;
  needsGesture: boolean;
  qualityFailed: boolean;
  onRetry?: () => void;
  lang: 'ar' | 'en';
}): JSX.Element {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        {phase === 'error' && onRetry ? (
          <button
            type="button"
            data-testid="player-retry"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            {labels.retry}
          </button>
        ) : null}
        <span aria-live="polite" className="inline-flex items-center gap-2 text-sm font-medium text-muted">
          <span aria-hidden="true" className="text-primary-strong">
            {phase === 'error' ? (
              <IconAlert size={15} className="text-error-fg" />
            ) : phase === 'ended' ? (
              <IconCheck size={15} className="text-success-fg" />
            ) : phase === 'loading' || phase === 'requesting' || phase === 'expired' ? (
              <IconClock size={15} />
            ) : (
              <IconPlay size={14} />
            )}
          </span>
          <span>
            {needsGesture && labels.needsGesture
              ? labels.needsGesture
              : phaseLabel(phase, labels)}
          </span>
        </span>
      </div>
      {qualityFailed ? (
        <span role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-error-fg">
          <IconAlert size={15} />
          <span>
            {lang === 'ar'
              ? 'ما قدرناش نغيّر الجودة دلوقتي. جرّب تاني.'
              : 'Could not change quality. Try again.'}
          </span>
        </span>
      ) : null}
    </div>
  );
}
