import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { IconChevronDown } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { Pagination, type PageInfo } from '../../../components/ui/Pagination';
import type { HistoryEntry } from './types';

interface SubmissionHistoryProps {
  history: HistoryEntry[];
  historyPaging: PageInfo;
  historyError: boolean;
  historyLoading: boolean;
  ar: boolean;
  label: (a: string, e: string) => string;
  onToggle: (open: boolean) => void;
  onRetry: () => void;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function SubmissionHistory({
  history,
  historyPaging,
  historyError,
  historyLoading,
  ar,
  label,
  onToggle,
  onRetry,
  onPage,
  onSize,
}: SubmissionHistoryProps): JSX.Element {
  const passedCount = history.filter((h) => h.state === 'CORRECT').length;
  const ordered = history.slice().reverse();

  return (
    <details
      className="group mt-6 rounded-card border border-border bg-surface p-4 sm:p-5"
      onToggle={(e) => onToggle(e.currentTarget.open)}
    >
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-bold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <span>{label('سجل المحاولات', 'Submission history')}</span>
        <IconChevronDown
          size={18}
          className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
        />
      </summary>
      {history.length > 0 ? (
        <div
          data-testid="assessment-progress-trend"
          className="mt-3 rounded-control border border-border bg-field/50 p-3"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
            <span className="text-ink">
              {label(
                `تطوّر المحاولات (${history.length} محاولة · ${passedCount} ناجحة)`,
                `Attempt progression (${history.length} attempts · ${passedCount} passed)`,
              )}
            </span>
            <span className="text-primary-strong">
              {Math.round((passedCount / history.length) * 100)}%
            </span>
          </div>
          <div className="flex items-end gap-1.5" aria-hidden="true">
            {ordered.map((h, idx) => (
              <div
                key={h.id}
                title={`#${idx + 1}: ${h.state}`}
                className={`h-5 flex-1 rounded-sm transition-all ${
                  h.state === 'CORRECT'
                    ? 'bg-success-fg'
                    : h.state === 'PENDING_REVIEW'
                      ? 'bg-pending-fg'
                      : 'bg-error-fg/65'
                }`}
              />
            ))}
          </div>
        </div>
      ) : null}
      <ul className="mt-3 space-y-2 border-t border-border/70 pt-3">
        {history.map((h) => {
          const tone =
            h.state === 'CORRECT'
              ? 'success'
              : h.state === 'PENDING_REVIEW' || ['PENDING', 'RUNNING'].includes(h.state)
                ? 'pending'
                : 'error';
          const text =
            h.state === 'CORRECT'
              ? label('حل صحيح', 'Correct')
              : h.state === 'PENDING_REVIEW'
                ? label('في انتظار مراجعة المدرس', 'Pending teacher review')
                : h.state === 'INCORRECT'
                  ? label('حل غير صحيح', 'Incorrect')
                  : ['PENDING', 'RUNNING'].includes(h.state)
                    ? label('جاري التصحيح', 'Checking')
                    : label('فشل التصحيح', 'Checking failed');
          return (
            <li
              key={h.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-field/60 px-3.5 py-2.5 text-sm"
            >
              <time dateTime={h.createdAt} className="font-medium text-muted tabular-nums">
                {new Date(h.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}
              </time>
              <StatusBadge tone={tone} text={text} />
            </li>
          );
        })}
      </ul>
      {historyError ? (
        <div className="mt-3">
          <Notice kind="error">
            <p>{label('ما قدرناش نحمّل سجل المحاولات دلوقتي.', 'Could not load submission history.')}</p>
            <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
              {label('إعادة المحاولة', 'Retry')}
            </Button>
          </Notice>
        </div>
      ) : null}
      <Pagination
        {...historyPaging}
        id="submission-history"
        disabled={historyLoading}
        onPage={onPage}
        onSize={onSize}
      />
    </details>
  );
}
