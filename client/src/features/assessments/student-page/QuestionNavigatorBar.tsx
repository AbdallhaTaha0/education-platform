import { IconClock } from '../../../components/ui/Icons';
import { isQuestionAnswered, type Answer, type Assessment } from './types';

interface QuestionNavigatorBarProps {
  assessment: Assessment;
  answers: Answer[];
  activeQuestionIndex: number;
  viewAllQuestions: boolean;
  unanswered: string[];
  saveStatus: string;
  ar: boolean;
  label: (a: string, e: string) => string;
  onSelectQuestion: (index: number, questionId: string) => void;
  onToggleViewAll: () => void;
  onRetrySave: () => void;
}

export function QuestionNavigatorBar({
  assessment,
  answers,
  activeQuestionIndex,
  viewAllQuestions,
  unanswered,
  saveStatus,
  ar,
  label,
  onSelectQuestion,
  onToggleViewAll,
  onRetrySave,
}: QuestionNavigatorBarProps): JSX.Element {
  const totalQ = assessment.content.questions.length;
  const clampedIndex = Math.min(activeQuestionIndex, Math.max(0, totalQ - 1));
  const answeredCount = assessment.content.questions.filter((q) =>
    isQuestionAnswered(q, answers.find((item) => item.questionId === q.id)),
  ).length;
  const saveFailed =
    saveStatus.includes('فشل') ||
    saveStatus.toLowerCase().includes('fail') ||
    saveStatus.toLowerCase().includes('error');

  return (
    <>
      {assessment.passed ? (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-border/70 pt-3">
          <h2 className="text-sm font-extrabold text-ink">
            {label('محاولة جديدة للتدريب (اختياري)', 'New practice attempt (optional)')}
          </h2>
          <p className="text-xs font-medium text-ink/75">
            {label(
              'الإجابات الجديدة للتدريب فقط ولا تلغي اجتيازك المعتمد.',
              'Practice answers will not overwrite your approved result.',
            )}
          </p>
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-surface/95 px-4 py-2.5 shadow-rest backdrop-blur-md md:sticky md:top-[74px] md:z-20">
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto">
          <span className="text-xs font-extrabold tabular-nums text-ink sm:text-sm">
            {ar ? (
              <>
                أجبت <bdi dir="ltr" className="inline-block">{answeredCount}</bdi> من{' '}
                <bdi dir="ltr" className="inline-block">{totalQ}</bdi>
              </>
            ) : (
              `Answered ${answeredCount} of ${totalQ}`
            )}
          </span>
          {totalQ > 1 ? (
            <div
              className="flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 md:w-auto md:flex-wrap md:overflow-visible md:pb-0"
              role="navigation"
              aria-label={label('التنقل بين الأسئلة', 'Question navigator')}
            >
              {assessment.content.questions.map((q, idx) => {
                const done = isQuestionAnswered(q, answers.find((item) => item.questionId === q.id));
                const isCurrent = !viewAllQuestions && idx === clampedIndex;
                const isMissing = unanswered.includes(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={label(`الانتقال للسؤال ${idx + 1}`, `Jump to question ${idx + 1}`)}
                    onClick={() => onSelectQuestion(idx, q.id)}
                    className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-control border px-2 text-xs tabular-nums transition-colors sm:min-h-[36px] sm:min-w-[36px] ${
                      isCurrent
                        ? 'border-2 border-primary-strong bg-selected font-extrabold text-primary-strong'
                        : isMissing
                          ? 'border-error-fg bg-error-bg font-bold text-error-fg'
                          : done
                            ? 'border-primary-strong/50 bg-selected/60 font-bold text-primary-strong'
                            : 'border-border bg-field font-semibold text-muted hover:border-border-strong hover:text-ink'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="assessment-view-mode-toggle"
                onClick={onToggleViewAll}
                className="ms-1 inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-control border border-border bg-elevated px-3 text-xs font-bold text-primary-strong transition-colors hover:border-primary-strong/50 sm:min-h-[36px]"
              >
                {viewAllQuestions ? label('سؤال بسؤال', 'One by one') : label('عرض الكل', 'View all')}
              </button>
            </div>
          ) : null}
        </div>
        {saveStatus ? (
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${saveFailed ? 'text-error-fg' : 'text-muted'}`}
              aria-live="polite"
            >
              <IconClock size={13} className="shrink-0" />
              <span>{saveStatus}</span>
            </span>
            {saveFailed ? (
              <button
                type="button"
                onClick={onRetrySave}
                className="min-h-[36px] rounded-control border border-error-fg/50 px-2.5 text-xs font-bold text-error-fg hover:bg-error-bg"
              >
                {label('إعادة الحفظ', 'Retry save')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
