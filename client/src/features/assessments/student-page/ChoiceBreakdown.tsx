import { IconAlert, IconCheck } from '../../../components/ui/Icons';
import { renderInlineCode } from './renderInlineCode';
import type { Answer, Assessment, Result } from './types';

interface ChoiceBreakdownProps {
  assessment: Assessment;
  questionResults: NonNullable<Result['result']>['questions'];
  submittedAnswers: Answer[] | undefined;
  ar: boolean;
  label: (a: string, e: string) => string;
}

export function ChoiceBreakdown({
  assessment,
  questionResults,
  submittedAnswers,
  ar,
  label,
}: ChoiceBreakdownProps): JSX.Element | null {
  if (!questionResults?.length) return null;
  const choiceRows = questionResults.filter((qr) => {
    const q = assessment.content.questions.find((x) => x.id === qr.questionId);
    return q?.type === 'CHOICE';
  });
  if (!choiceRows.length) return null;
  const correctChoices = choiceRows.filter((qr) => qr.correct).length;
  return (
    <div className="rounded-control border border-current/25 bg-surface/90 p-3 text-ink">
      <p className="font-extrabold">
        {label(
          `نتيجة الأسئلة الموضوعية (اختر / صح وخطأ): ${correctChoices} من ${choiceRows.length} إجابة صحيحة`,
          `Objective questions (MCQ / True-False): ${correctChoices} of ${choiceRows.length} correct`,
        )}
      </p>
      <ul className="mt-2 space-y-1.5">
        {choiceRows.map((qr) => {
          const qIdx = assessment.content.questions.findIndex((x) => x.id === qr.questionId);
          const q = qIdx >= 0 ? assessment.content.questions[qIdx] : undefined;
          const chosenId = submittedAnswers?.find((a) => a.questionId === qr.questionId)?.choiceId;
          const chosenChoice = q?.choices?.find((c) => c.id === chosenId);
          return (
            <li
              key={qr.questionId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-field/60 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-start gap-2 font-semibold text-ink">
                  {qIdx >= 0 ? (
                    <span
                      dir="ltr"
                      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded border border-border-strong bg-elevated px-1 text-xs font-bold tabular-nums text-muted"
                    >
                      {qIdx + 1}
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    {q ? renderInlineCode(ar ? q.titleAr : q.titleEn, ar) : qr.questionId}
                  </span>
                </p>
                {chosenChoice ? (
                  <p className="mt-0.5 text-xs text-muted">
                    {label('إجابتك:', 'Your answer:')} {ar ? chosenChoice.textAr : chosenChoice.textEn}
                  </p>
                ) : null}
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  qr.correct
                    ? 'border-success-fg/45 bg-success-bg text-success-fg'
                    : 'border-error-fg/45 bg-error-bg text-error-fg'
                }`}
              >
                {qr.correct ? <IconCheck size={12} /> : <IconAlert size={12} />}
                <span>{qr.correct ? label('صحيح', 'Correct') : label('غير صحيح', 'Incorrect')}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
