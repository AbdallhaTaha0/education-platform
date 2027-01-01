import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import type { Detail } from './types';

interface EssayAnswerEntry {
  questionId: string;
  text?: string;
  image?: { storageKey: string; filename: string; mime: string; size: number };
}

interface EssayGradingPanelProps {
  assessmentId: string;
  detail: Detail;
  ar: boolean;
  label: (a: string, e: string) => string;
  feedback: string;
  reviewBusy: boolean;
  claimedByOther: boolean;
  onFeedbackChange: (value: string) => void;
  onSubmitReview: (decision: 'CORRECT' | 'INCORRECT') => void;
}

export function EssayGradingPanel({
  assessmentId,
  detail,
  ar,
  label,
  feedback,
  reviewBusy,
  claimedByOther,
  onFeedbackChange,
  onSubmitReview,
}: EssayGradingPanelProps): JSX.Element {
  const entries = (detail.answers as EssayAnswerEntry[]).filter(
    (entry) => entry && (entry.text || entry.image),
  );
  const presets = [
    label('ممتاز، الحل كامل وواضح', 'Excellent, complete and clear solution'),
    label(
      'الحل صحيح — راجع الخطوة الأخيرة بس',
      'Correct — just double-check the final step',
    ),
    label(
      'الصورة مش واضحة، ارفع صورة أوضح وجرّب تاني',
      'Photo is unclear — please upload a clearer photo and retry',
    ),
    label(
      'محاولة كويسة بس راجع الشرح وجرّب تاني',
      'Good effort — review the lesson and try again',
    ),
  ];

  return (
    <section
      aria-label={label('إجابات الأسئلة المقالية', 'Essay answers')}
      className="space-y-3 rounded-xl border border-admin-border/70 bg-admin-surface/40 p-3.5"
    >
      <h4 className="font-bold text-ink">
        {label('إجابات الطالب المقالية وصور الحل', 'Essay answers & solution photos')}
      </h4>
      {entries.map((entry, idx) => {
        const questionMeta = detail.version?.content?.questions?.find(
          (q) => q.id === entry.questionId,
        );
        const questionTitle = questionMeta
          ? ar
            ? questionMeta.titleAr || questionMeta.titleEn
            : questionMeta.titleEn || questionMeta.titleAr
          : null;
        const imgUrl = entry.image
          ? `/api/admin/assessments/${encodeURIComponent(assessmentId)}/submissions/${encodeURIComponent(detail.id)}/images/${encodeURIComponent(entry.questionId)}`
          : null;
        return (
          <div
            key={`${entry.questionId}-${idx}`}
            className="space-y-2.5 rounded-control border border-border bg-surface p-3"
          >
            <p className="text-xs font-bold text-muted tabular-nums">
              {label('السؤال', 'Question')} <bdi dir="ltr">#{idx + 1}</bdi> (<bdi dir="ltr">{entry.questionId}</bdi>)
            </p>
            {questionTitle ? (
              <p className="text-sm font-semibold text-ink">{questionTitle}</p>
            ) : null}
            {questionMeta?.modelAnswer ? (
              <div className="rounded-control border border-admin-border/60 bg-admin-surface/60 p-2.5 text-xs">
                <p className="font-bold text-admin-fg">
                  {label('الإجابة النموذجية (مرجع للإدارة):', 'Model answer (admin reference):')}
                </p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink">
                  {questionMeta.modelAnswer}
                </p>
              </div>
            ) : null}
            {entry.text ? (
              <p className="whitespace-pre-wrap rounded-control border border-border/70 bg-field/50 p-3 text-sm leading-relaxed text-ink">
                {entry.text}
              </p>
            ) : null}
            {entry.image && imgUrl ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span dir="ltr" className="min-w-0 break-all font-mono font-semibold text-ink">
                    {entry.image.filename} ({Math.max(1, Math.round(entry.image.size / 1024))} KB)
                  </span>
                  <a
                    href={imgUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline"
                  >
                    {label('فتح الصورة بالحجم الكامل', 'Open full image')}
                  </a>
                </div>
                <img
                  src={imgUrl}
                  alt={label('صورة حل الطالب', 'Student solution photo')}
                  className="max-h-80 w-auto rounded-control border border-border object-contain"
                />
              </div>
            ) : null}
          </div>
        );
      })}

      <div className="space-y-3 border-t border-border/70 pt-3">
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label={label('ردود سريعة للمدرّس', 'Quick teacher feedback templates')}
        >
          {presets.map((preset, idx) => (
            <button
              key={idx}
              type="button"
              data-testid={`essay-feedback-chip-${idx}`}
              onClick={() =>
                onFeedbackChange(feedback.trim() ? `${feedback.trim()} — ${preset}` : preset)
              }
              className="min-h-[40px] cursor-pointer rounded-full border border-border bg-field px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin"
            >
              {preset}
            </button>
          ))}
        </div>
        <label className="block text-start">
          <span className="text-sm font-semibold text-ink">
            {label('ملاحظة للطالب (اختياري)', 'Feedback for student (optional)')}
          </span>
          <textarea
            rows={2}
            maxLength={2000}
            value={feedback}
            onChange={(e) => onFeedbackChange(e.target.value)}
            placeholder={label(
              'اكتب تعليق أو سبب التقييم للطالب…',
              'Write a short note or feedback for the student…',
            )}
            className={`${textInputClassName(false)} mt-1.5 min-h-[72px] resize-y py-2`}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="admin"
            size="sm"
            disabled={reviewBusy || claimedByOther}
            onClick={() => onSubmitReview('CORRECT')}
          >
            {reviewBusy
              ? label('جاري الحفظ…', 'Saving…')
              : label('قبول الحل (صحيح)', 'Approve (Pass)')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={reviewBusy || claimedByOther}
            onClick={() => onSubmitReview('INCORRECT')}
          >
            {reviewBusy
              ? label('جاري الحفظ…', 'Saving…')
              : label('غير صحيح (إعادة محاولة)', 'Incorrect (Request retry)')}
          </Button>
        </div>
      </div>
    </section>
  );
}
