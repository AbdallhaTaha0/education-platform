import { IconArrowEnd } from '../../../components/ui/Icons';
import { ChoiceBreakdown } from './ChoiceBreakdown';
import type { Assessment } from './types';

interface LatestFeedbackBannerProps {
  assessment: Assessment;
  ar: boolean;
  label: (a: string, e: string) => string;
}

export function LatestFeedbackBanner({
  assessment,
  ar,
  label,
}: LatestFeedbackBannerProps): JSX.Element | null {
  const latest = assessment.latestSubmission;
  if (
    !latest ||
    (!latest.result?.feedback &&
      latest.state !== 'PENDING_REVIEW' &&
      latest.state !== 'INCORRECT')
  ) {
    return null;
  }

  const subQuestions = latest.result?.questions;
  const essayCount = assessment.content.questions.filter((q) => q.type === 'ESSAY').length;
  const showEssayPending = essayCount > 0 && latest.state === 'PENDING_REVIEW';
  const hasChoiceRows = Boolean(
    subQuestions?.some((qr) => assessment.content.questions.find((x) => x.id === qr.questionId)?.type === 'CHOICE'),
  );
  const prevEssays = (latest.answers ?? []).filter((a) => Boolean(a.text?.trim() || a.image));

  return (
    <div
      data-testid="latest-teacher-feedback"
      className={`mb-5 rounded-2xl border p-4 sm:p-5 ${
        latest.state === 'CORRECT'
          ? 'border-success-fg/60 bg-success-bg text-success-fg'
          : latest.state === 'INCORRECT'
            ? 'border-error-fg/60 bg-error-bg text-error-fg'
            : 'border-pending-fg/60 bg-pending-bg text-pending-fg'
      }`}
      role="status"
    >
      <p className="text-sm font-extrabold sm:text-base">
        {latest.state === 'CORRECT'
          ? label('آخر مراجعة للمدرس: تم قبول إجابتك بنجاح.', 'Latest teacher review: Your submission was approved.')
          : latest.state === 'PENDING_REVIEW'
            ? label('محاولتك الأخيرة قيد مراجعة المدرس حاليًا.', 'Your latest submission is still pending teacher review.')
            : label('آخر مراجعة للمدرس: يرجى تعديل إجابتك وإعادة إرسالها.', 'Latest teacher review: Please revise your answer and resubmit.')}
      </p>
      {latest.state === 'CORRECT' ? (
        <div className="mt-3">
          <a
            href={`#/learn/${encodeURIComponent(assessment.courseId)}?lesson=${encodeURIComponent(assessment.lessonId)}`}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
          >
            <span>{label('متابعة الدرس', 'Continue to lesson')}</span>
            <IconArrowEnd size={16} />
          </a>
        </div>
      ) : null}
      {latest.result?.feedback ? (
        <p className="mt-2 whitespace-pre-wrap rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-medium">
          <strong>{label('ملاحظة المدرس:', 'Teacher feedback:')}</strong> {latest.result.feedback}
        </p>
      ) : null}
      {hasChoiceRows || showEssayPending ? (
        latest.state === 'CORRECT' && hasChoiceRows && !showEssayPending ? (
          <details className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-sm text-ink">
            <summary className="cursor-pointer font-extrabold text-ink">
              {label(
                `عرض تفاصيل النتيجة (${(subQuestions ?? []).filter((qr) => qr.correct).length} من ${(subQuestions ?? []).length} إجابة صحيحة)`,
                `View result breakdown (${(subQuestions ?? []).filter((qr) => qr.correct).length} of ${(subQuestions ?? []).length} correct)`,
              )}
            </summary>
            <div className="mt-2.5">
              <ChoiceBreakdown
                assessment={assessment}
                questionResults={subQuestions}
                submittedAnswers={latest.answers}
                ar={ar}
                label={label}
              />
            </div>
          </details>
        ) : (
          <div className="mt-3 space-y-2 text-sm">
            <ChoiceBreakdown
              assessment={assessment}
              questionResults={subQuestions}
              submittedAnswers={latest.answers}
              ar={ar}
              label={label}
            />
            {showEssayPending ? (
              <p className="rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-xs font-bold sm:text-sm">
                {label(
                  `الأسئلة المقالية (${essayCount}): في انتظار تصحيح المدرس.`,
                  `Essay questions (${essayCount}): pending teacher review.`,
                )}
              </p>
            ) : null}
          </div>
        )
      ) : null}
      {prevEssays.length > 0 ? (
        <details
          className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-ink"
          open={latest.state === 'INCORRECT'}
        >
          <summary className="cursor-pointer text-xs font-extrabold text-ink">
            {label('إجابتك السابقة المُرسَلة', 'Your previous submitted answer')}
          </summary>
          <div className="mt-2.5 space-y-3">
            {prevEssays.map((prev) => {
              const qIdx = assessment.content.questions.findIndex((item) => item.id === prev.questionId);
              return (
                <div key={prev.questionId} className="space-y-2 text-sm">
                  {prevEssays.length > 1 && qIdx >= 0 ? (
                    <p className="text-xs font-bold text-muted">
                      {label(`السؤال ${qIdx + 1}`, `Question ${qIdx + 1}`)}
                    </p>
                  ) : null}
                  {prev.text?.trim() ? (
                    <p className="whitespace-pre-wrap rounded-control border border-border bg-field px-3 py-2 text-sm text-ink">
                      {prev.text}
                    </p>
                  ) : null}
                  {prev.image ? (
                    <div className="space-y-1">
                      <p dir="ltr" className="font-mono text-xs text-muted">
                        {prev.image.filename}
                      </p>
                      <img
                        src={`/api/assessments/submissions/${encodeURIComponent(latest.id)}/images/${encodeURIComponent(prev.questionId)}`}
                        alt={label('صورة إجابتك السابقة', 'Your previously submitted photo')}
                        className="max-h-64 w-auto rounded-control border border-border object-contain"
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </details>
      ) : null}
    </div>
  );
}
