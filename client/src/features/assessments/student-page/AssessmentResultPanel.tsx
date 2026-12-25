import type { RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { AnimatedCheck } from '../../../components/ui/ErrorFeedback';
import { FormActions } from '../../../components/ui/FormActions';
import { IconAlert, IconArrowEnd, IconCheck } from '../../../components/ui/Icons';
import { ChoiceBreakdown } from './ChoiceBreakdown';
import type { Answer, Assessment, PendingSnapshot, Result } from './types';

interface AssessmentResultPanelProps {
  resultRef: RefObject<HTMLDivElement>;
  assessment: Assessment;
  answers: Answer[];
  result: Result | null;
  persistedPass: boolean;
  pendingSnapshot: PendingSnapshot | null;
  ar: boolean;
  label: (a: string, e: string) => string;
}

export function AssessmentResultPanel({
  resultRef,
  assessment,
  answers,
  result,
  persistedPass,
  pendingSnapshot,
  ar,
  label,
}: AssessmentResultPanelProps): JSX.Element {
  const qResults = result?.result?.questions ?? [];
  const explanations = qResults.filter((qr) => (ar ? qr.explanationAr : qr.explanationEn));
  const otherRows = qResults.filter((qr) => {
    const q = assessment.content.questions.find((x) => x.id === qr.questionId);
    return q?.type !== 'CHOICE';
  });
  const essayCount = assessment.content.questions.filter((q) => q.type === 'ESSAY').length;
  const submittedEssays =
    result?.state === 'PENDING_REVIEW' &&
    pendingSnapshot &&
    pendingSnapshot.submissionId === result.id
      ? pendingSnapshot.answers.filter((a) => {
          const q = assessment.content.questions.find((item) => item.id === a.questionId);
          return q?.type === 'ESSAY' && Boolean(a.text?.trim() || a.image);
        })
      : [];

  return (
    <div
      ref={resultRef}
      tabIndex={-1}
      data-testid="assessment-result"
      className={`mt-5 rounded-2xl border p-5 focus:outline-none ${
        persistedPass || result?.state === 'CORRECT'
          ? 'border-success-fg/70 bg-success-bg text-success-fg'
          : result?.state === 'ERROR'
            ? 'border-error-fg/70 bg-error-bg text-error-fg'
            : 'border-pending-fg/70 bg-pending-bg text-pending-fg'
      }`}
      role="status"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-current/35 bg-canvas/25"
        >
          {persistedPass || result?.state === 'CORRECT' ? (
            <AnimatedCheck size={18} />
          ) : (
            <IconAlert size={18} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold leading-relaxed">
            {persistedPass
              ? label(
                  'لقد اجتزت هذا الاختبار مسبقًا. يمكنك متابعة الدرس أو إرسال محاولة جديدة للتدريب.',
                  'You previously passed this assessment. You can continue to the lesson, or submit another attempt for practice.',
                )
              : result?.state === 'CORRECT'
                ? label('أحسنت! إجابتك صحيحة واجتزت الاختبار بنجاح.', 'Well done! You passed.')
                : result?.state === 'PENDING_REVIEW'
                  ? label(
                      'تم إرسال إجابتك بنجاح — في انتظار مراجعة المدرس.',
                      'Your solution has been submitted — pending teacher review.',
                    )
                  : result?.state === 'ERROR'
                    ? label('تعذّر تصحيح الإجابة حاليًا. يرجى المحاولة مرة أخرى.', 'Checking failed. You can retry.')
                    : label(
                        'الإجابة غير صحيحة بعد. راجع حلك وعدّله ثم حاول مرة أخرى.',
                        'Not correct yet. Edit your answer and retry.',
                      )}
          </p>
          {result?.result?.feedback || (persistedPass && assessment.latestSubmission?.result?.feedback) ? (
            <p className="mt-2 whitespace-pre-wrap rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-medium">
              <strong>{label('ملاحظة المدرس:', 'Teacher feedback:')}</strong>{' '}
              {result?.result?.feedback ?? assessment.latestSubmission?.result?.feedback}
            </p>
          ) : null}
          {typeof result?.result?.scorePercent === 'number' ? (
            <p className="mt-1.5 text-sm font-extrabold tabular-nums">
              {label(`النتيجة: ${result.result.scorePercent}%`, `Score: ${result.result.scorePercent}%`)}
            </p>
          ) : null}
          {qResults.some((qr) => assessment.content.questions.find((x) => x.id === qr.questionId)?.type === 'CHOICE') ? (
            <div className="mt-3 text-sm">
              <ChoiceBreakdown
                assessment={assessment}
                questionResults={qResults}
                submittedAnswers={assessment.latestSubmission?.answers ?? answers}
                ar={ar}
                label={label}
              />
            </div>
          ) : null}
          {explanations.length > 0 ? (
            <div className="mt-3 space-y-2 text-sm">
              <p className="text-xs font-extrabold">{label('شرح الإجابات:', 'Explanations:')}</p>
              {explanations.map((qr) => {
                const qMeta = assessment.content.questions.find((x) => x.id === qr.questionId);
                return (
                  <div
                    key={qr.questionId}
                    className="rounded-control border border-current/25 bg-canvas/20 px-3 py-2"
                  >
                    <p className="text-xs font-bold">{ar ? qMeta?.titleAr : qMeta?.titleEn}</p>
                    <p className="mt-1 text-xs leading-relaxed opacity-90">
                      {ar ? qr.explanationAr : qr.explanationEn}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}
          {essayCount > 0 && result?.state === 'PENDING_REVIEW' ? (
            <p className="mt-2.5 rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-bold">
              {label(
                `الأسئلة المقالية (${essayCount}): في انتظار تصحيح المدرس.`,
                `Essay questions (${essayCount}): pending teacher review.`,
              )}
            </p>
          ) : null}
          {submittedEssays.length > 0 && pendingSnapshot ? (
            <details className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-ink" open>
              <summary className="cursor-pointer text-xs font-extrabold text-ink">
                {label('إجابتك المُرسَلة', 'Your submitted answer')}
              </summary>
              <div className="mt-2.5 space-y-3">
                {submittedEssays.map((prev) => {
                  const qIdx = assessment.content.questions.findIndex((item) => item.id === prev.questionId);
                  return (
                    <div key={prev.questionId} className="space-y-2 text-sm">
                      {submittedEssays.length > 1 && qIdx >= 0 ? (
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
                            src={
                              pendingSnapshot.previews[prev.questionId] ??
                              `/api/assessments/submissions/${encodeURIComponent(pendingSnapshot.submissionId)}/images/${encodeURIComponent(prev.questionId)}`
                            }
                            alt={label('صورة إجابتك المُرسَلة', 'Your submitted solution photo')}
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
          {otherRows.length > 0 ? (
            <ul className="mt-3 space-y-1.5 text-sm">
              {otherRows.map((q) => (
                <li
                  key={q.questionId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-current/25 bg-canvas/20 px-3 py-2"
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    {q.correct ? <IconCheck size={15} /> : <IconAlert size={15} />}
                    <span>
                      {ar
                        ? assessment.content.questions.find((x) => x.id === q.questionId)?.titleAr
                        : assessment.content.questions.find((x) => x.id === q.questionId)?.titleEn}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums">
                    {q.checksPassed}/{q.checksTotal} {label('اختبارات ناجحة', 'checks passed')}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      {persistedPass || result?.state === 'CORRECT' || result?.state === 'PENDING_REVIEW' ? (
        <FormActions>
          <Button
            data-testid="assessment-continue"
            onClick={() => {
              window.location.hash = `#/learn/${encodeURIComponent(assessment.courseId)}`;
            }}
          >
            <span>
              {result?.state === 'PENDING_REVIEW'
                ? label('العودة للكورس', 'Return to course')
                : label('كمّل الدرس', 'Continue to lesson')}
            </span>
            <IconArrowEnd size={16} />
          </Button>
        </FormActions>
      ) : null}
    </div>
  );
}
