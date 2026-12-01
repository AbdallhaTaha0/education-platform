import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { IconChevronDown } from '../../../components/ui/Icons';

interface OrderingControlsProps {
  onMoveUp: () => void;
  onMoveDown: () => void;
  upDisabled: boolean;
  downDisabled: boolean;
  busy: boolean;
  blockedReason?: string;
}

/** Deterministic ordering controls with accessible labels. */
export function OrderingControls({
  onMoveUp,
  onMoveDown,
  upDisabled,
  downDisabled,
  busy,
  blockedReason,
}: OrderingControlsProps): JSX.Element {
  const { t } = useLang();
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <Button
        variant="secondary"
        size="sm"
        className="min-w-[44px] !px-2.5"
        disabled={busy || upDisabled || !!blockedReason}
        disabledReason={
          blockedReason ??
          (busy
            ? undefined
            : {
                ar: 'ده أول عنصر؛ ما ينفعش يطلع لفوق أكتر.',
                en: 'This is the first item; it cannot move up.',
              })
        }
        onClick={onMoveUp}
        aria-label={t.actionMoveUp}
      >
        <IconChevronDown size={16} className="rotate-180" />
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className="min-w-[44px] !px-2.5"
        disabled={busy || downDisabled || !!blockedReason}
        disabledReason={
          blockedReason ??
          (busy
            ? undefined
            : {
                ar: 'ده آخر عنصر؛ ما ينفعش ينزل لتحت أكتر.',
                en: 'This is the last item; it cannot move down.',
              })
        }
        onClick={onMoveDown}
        aria-label={t.actionMoveDown}
      >
        <IconChevronDown size={16} />
      </Button>
    </span>
  );
}
