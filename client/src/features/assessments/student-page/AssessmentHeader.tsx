import { Card } from '../../../components/ui/Card';
import { IconArrowStart, IconBook, IconCheck, IconClock, IconLock } from '../../../components/ui/Icons';
import { modeName } from '../../ide/types';
import type { Assessment } from './types';

interface AssessmentHeaderProps {
  assessment: Assessment;
  remainingSeconds: number | null;
  ar: boolean;
  label: (a: string, e: string) => string;
}

export function AssessmentHeader({
  assessment,
  remainingSeconds,
  ar,
  label,
}: AssessmentHeaderProps): JSX.Element {
  return (
    <Card className="mb-6 rounded-2xl border-border bg-surface !p-5 sm:!p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <a
          className="inline-flex min-h-[44px] items-center gap-2 rounded-control px-2 text-sm font-bold text-primary-strong no-underline transition-colors hover:bg-interactive hover:underline underline-offset-4"
          href={`#/learn/${encodeURIComponent(assessment.courseId)}?lesson=${encodeURIComponent(assessment.lessonId)}`}
        >
          <IconArrowStart size={16} />
          <span>{label('العودة إلى دروس الدورة', 'Return to course lessons')}</span>
        </a>
        <div className="flex flex-wrap items-center gap-2">
          {assessment.content.questions.some((q) => q.type === 'CODING' || q.type === 'PROGRAM') ? (
            <span
              dir="ltr"
              className="inline-flex items-center rounded-full border border-border bg-elevated px-3 py-1 text-xs font-extrabold text-ink"
            >
              {modeName(assessment.content.ide ?? 'javascript')}
            </span>
          ) : null}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
              assessment.required
                ? 'border-pending-fg/45 bg-pending-bg text-pending-fg'
                : 'border-border bg-elevated text-muted'
            }`}
          >
            {assessment.required ? <IconLock size={13} /> : <IconBook size={13} />}
            <span>
              {assessment.required
                ? label('اختبار مطلوب', 'Required to continue')
                : label('اختبار اختياري', 'Optional practice')}
            </span>
          </span>
          {assessment.passed ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success-fg/45 bg-success-bg px-3 py-1 text-xs font-bold text-success-fg">
              <IconCheck size={13} />
              <span>{label('تم الاجتياز', 'Passed')}</span>
            </span>
          ) : null}
        </div>
      </div>
      <h1 className="page-title text-ink">
        {ar ? assessment.content.titleAr : assessment.content.titleEn}
      </h1>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted sm:text-base">
        {ar ? assessment.content.instructionsAr : assessment.content.instructionsEn}
      </p>
      {assessment.content.timeLimitMinutes ? (
        <p
          role={remainingSeconds === 0 ? 'alert' : 'status'}
          className={`mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tabular-nums ${
            remainingSeconds === 0
              ? 'border-error-fg/50 bg-error-bg text-error-fg'
              : 'border-pending-fg/40 bg-pending-bg/50 text-pending-fg'
          }`}
        >
          <IconClock size={13} />
          <span>
            {remainingSeconds !== null
              ? remainingSeconds === 0
                ? label('انتهى الوقت المحدد — سلّم إجابتك الآن', 'Time expired — submit your answers now')
                : label(
                    `الوقت المتبقي: ${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`,
                    `Time remaining: ${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`,
                  )
              : ar
                ? `المدة المحددة: ${assessment.content.timeLimitMinutes} دقيقة`
                : `Time limit: ${assessment.content.timeLimitMinutes} min`}
          </span>
        </p>
      ) : null}
    </Card>
  );
}
