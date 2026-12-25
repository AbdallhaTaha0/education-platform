import type { RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Badge';
import { IconArrowEnd, IconArrowStart, IconClose } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import { EssayGradingPanel } from './EssayGradingPanel';
import { SubmissionValue } from './SubmissionValue';
import { hasEssayAnswers, submissionStateLabel, submissionStateTone } from './helpers';
import type { Detail, ReviewConflictState, Summary } from './types';

interface SubmissionDetailPanelProps {
  detailPanelRef: RefObject<HTMLDivElement>;
  assessmentId: string;
  detail: Detail | null;
  error: string;
  currentUserId?: string;
  ar: boolean;
  label: (a: string, e: string) => string;
  claimBusy: boolean;
  reviewBusy: boolean;
  conflict: ReviewConflictState | null;
  reviewNotice: string;
  reviewDecision: 'CORRECT' | 'INCORRECT' | null;
  feedback: string;
  nextPending: Summary | null;
  remainingPendingCount: number;
  onFeedbackChange: (value: string) => void;
  onBackToList: () => void;
  onTakeoverClaim: () => void;
  onReloadLatest: () => void;
  onSubmitReview: (decision: 'CORRECT' | 'INCORRECT', overrideVersion?: number) => void;
  onOpenSubmission: (id: string) => void;
}

export function SubmissionDetailPanel({
  detailPanelRef,
  assessmentId,
  detail,
  error,
  currentUserId,
  ar,
  label,
  claimBusy,
  reviewBusy,
  conflict,
  reviewNotice,
  reviewDecision,
  feedback,
  nextPending,
  remainingPendingCount,
  onFeedbackChange,
  onBackToList,
  onTakeoverClaim,
  onReloadLatest,
  onSubmitReview,
  onOpenSubmission,
}: SubmissionDetailPanelProps): JSX.Element {
  const claimedByOther = Boolean(detail?.reviewClaim && detail.reviewClaim.adminId !== currentUserId);
  const essaySubmission = detail ? hasEssayAnswers(detail.answers) : false;

  return (
    <div
      ref={detailPanelRef}
      tabIndex={-1}
      data-testid="submission-detail"
      className="scroll-mt-24 rounded-xl border border-admin-border bg-surface p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {!detail && !error ? <Loading text={label('جاري تحميل الحل…', 'Loading answer…')} /> : null}
      {detail ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-base font-extrabold text-ink">
                {detail.student.displayName}
              </strong>
              <StatusBadge tone={submissionStateTone(detail.state)} text={submissionStateLabel(detail.state, label)} />
            </div>
            <Button variant="secondary" size="sm" onClick={onBackToList}>
              <IconClose size={15} />
              <span>{label('إغلاق الحل', 'Close answer')}</span>
            </Button>
          </div>
          <div className="space-y-4">
            {claimedByOther && detail.reviewClaim ? (
              <div
                role="alert"
                data-testid="submission-claimed-banner"
                className="space-y-2.5 rounded-xl border border-pending-fg/50 bg-pending-bg/70 p-4 text-pending-fg"
              >
                <p className="text-sm font-extrabold">
                  {label(
                    `هذا الحل قيد المراجعة حاليًا بواسطة ${detail.reviewClaim.adminName}.`,
                    `This submission is currently being reviewed by ${detail.reviewClaim.adminName}.`,
                  )}
                </p>
                <p className="text-xs text-ink">
                  {label(
                    'لتجنب الكتابة فوق تقييم زميلك، أزرار التقييم معطلة حتى تتولى المراجعة صراحةً أو ينتهي زميلك.',
                    'To avoid overwriting their work, grading actions are disabled unless you explicitly take over this review.',
                  )}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={claimBusy}
                  data-testid="submission-takeover-claim"
                  onClick={onTakeoverClaim}
                >
                  {claimBusy
                    ? label('جاري تولي المراجعة…', 'Taking over…')
                    : label('تولي المراجعة بدلًا منه', 'Take over review')}
                </Button>
              </div>
            ) : null}
            {conflict ? (
              <div
                role="alert"
                data-testid="submission-review-conflict"
                className="space-y-3 rounded-xl border border-danger-fg/50 bg-danger-bg/60 p-4 text-danger-fg"
              >
                <p className="text-sm font-extrabold">
                  {label(
                    'تعارض في التقييم: قام مسؤول آخر بتقييم هذا الحل أثناء مراجعتك.',
                    'Review conflict: another admin already saved a review while you were working.',
                  )}
                </p>
                <p className="text-xs text-ink">
                  {label('الحالة الحالية:', 'Current decision:')}{' '}
                  <strong>{submissionStateLabel(conflict.state, label)}</strong>
                  {conflict.reviewedByName ? ` — ${conflict.reviewedByName}` : ''}
                  {conflict.feedback ? ` (${conflict.feedback})` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-testid="submission-conflict-reload"
                    onClick={onReloadLatest}
                  >
                    {label('تحديث وعرض التقييم الحالي', 'Reload latest review')}
                  </Button>
                  <Button
                    type="button"
                    variant="admin"
                    size="sm"
                    disabled={reviewBusy}
                    data-testid="submission-conflict-override"
                    onClick={() => onSubmitReview(conflict.pendingDecision, conflict.reviewVersion)}
                  >
                    {label('اعتماد تقييمي بدلًا منه', 'Override with my review')}
                  </Button>
                </div>
              </div>
            ) : null}
            {reviewNotice ? (
              <div
                role="status"
                data-testid="submission-review-outcome"
                className={`space-y-3 rounded-xl border p-4 ${
                  reviewDecision === 'CORRECT'
                    ? 'border-success-fg/50 bg-success-bg/70 text-success-fg'
                    : 'border-pending-fg/50 bg-pending-bg/70 text-pending-fg'
                }`}
              >
                <p className="text-sm font-extrabold">{reviewNotice}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {nextPending ? (
                    <Button
                      type="button"
                      variant="admin"
                      size="sm"
                      data-testid="submission-next-pending"
                      onClick={() => onOpenSubmission(nextPending.id)}
                    >
                      <span>
                        {label(
                          `الحل التالي بانتظار المراجعة (${remainingPendingCount})`,
                          `Next pending submission (${remainingPendingCount})`,
                        )}
                      </span>
                      <IconArrowEnd size={15} />
                    </Button>
                  ) : (
                    <span className="text-xs font-bold text-ink">
                      {label(
                        '✓ مفيش حلول تانية بانتظار المراجعة في الصفحة دي.',
                        '✓ No more pending submissions on this page.',
                      )}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-testid="submission-back-to-list"
                    onClick={onBackToList}
                  >
                    <IconArrowStart size={15} />
                    <span>{label('رجوع لقائمة الحلول', 'Back to submissions list')}</span>
                  </Button>
                </div>
              </div>
            ) : null}
            {essaySubmission ? (
              <EssayGradingPanel
                assessmentId={assessmentId}
                detail={detail}
                ar={ar}
                label={label}
                feedback={feedback}
                reviewBusy={reviewBusy}
                claimedByOther={claimedByOther}
                onFeedbackChange={onFeedbackChange}
                onSubmitReview={(decision) => onSubmitReview(decision)}
              />
            ) : (
              <section aria-label={label('إجابات الطالب', 'Student answers')}>
                <h4 className="mb-2 font-bold text-ink">
                  {label('كود الطالب وإجاباته', 'Student code and answers')}
                </h4>
                <SubmissionValue value={detail.answers} ar={ar} />
              </section>
            )}
            <section aria-label={label('نتيجة التقييم', 'Grading result')}>
              <h4 className="mb-2 font-bold text-ink">
                {label('نتيجة التقييم', 'Grading result')}
              </h4>
              <SubmissionValue value={detail.result} ar={ar} />
            </section>
            <details className="rounded-control border border-border bg-field/50 p-3">
              <summary className="cursor-pointer font-semibold text-ink">
                {label('عرض البيانات الخام', 'View raw data')}
              </summary>
              <pre dir="ltr" className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-muted">
                {JSON.stringify({ answers: detail.answers, result: detail.result }, null, 2)}
              </pre>
            </details>
          </div>
        </>
      ) : null}
    </div>
  );
}
