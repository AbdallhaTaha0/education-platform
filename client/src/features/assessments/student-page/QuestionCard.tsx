import { lazy, Suspense } from 'react';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { IconAlert, IconCheck } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import type { IDEMode } from '../../ide/types';
import { renderInlineCode } from './renderInlineCode';
import type { Answer, Question } from './types';

const WebIDE = lazy(() => import('../../ide/WebIDE').then((m) => ({ default: m.WebIDE })));

interface QuestionCardProps {
  assessmentId: string;
  ide: IDEMode;
  question: Question;
  questionIndex: number;
  totalQuestions: number;
  answer: Answer | undefined;
  isUnanswered: boolean;
  isUploading: boolean;
  uploadError?: string;
  localPreviewUrl?: string;
  ar: boolean;
  label: (a: string, e: string) => string;
  onRef: (element: HTMLElement | null) => void;
  onChange: (patch: Partial<Answer>) => void;
  onUploadPhoto: (file: File) => void;
  onRemovePhoto: () => void;
}

export function QuestionCard({
  assessmentId,
  ide,
  question: q,
  questionIndex,
  totalQuestions,
  answer,
  isUnanswered,
  isUploading,
  uploadError,
  localPreviewUrl,
  ar,
  label,
  onRef,
  onChange,
  onUploadPhoto,
  onRemovePhoto,
}: QuestionCardProps): JSX.Element {
  return (
    <section
      className="mb-6 rounded-2xl border border-border bg-surface p-5 focus:outline-none sm:p-6"
      tabIndex={-1}
      ref={onRef}
    >
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-extrabold leading-snug text-ink sm:text-xl">
          {renderInlineCode(ar ? q.titleAr : q.titleEn, ar)}
        </h2>
        <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-extrabold tabular-nums text-primary-strong">
          {label(
            `السؤال ${questionIndex + 1} من ${totalQuestions}`,
            `Question ${questionIndex + 1} of ${totalQuestions}`,
          )}
        </span>
      </div>

      {q.type === 'PROGRAM' && q.program ? (
        <div className="mb-4 space-y-3" data-testid="program-instructions">
          <p className="text-sm text-muted">
            {ide === 'python'
              ? label(
                  'اقرا المدخلات بـ input() واطبع الناتج بـ print(). ما تطبعش أي كلام أو رسائل زيادة.',
                  'Read with input() and print with print(). Do not print extra prompts.',
                )
              : label(
                  'اقرا سطور المدخلات بـ readline() واطبع الإجابة بس بـ console.log(). التشغيل بيجرّب على المدخل اللي قصادك، والإرسال بيتراجع باختبارات خاصة.',
                  'Read input lines with readline() and print only the answer using console.log(). Run uses local input; Submit checks private tests.',
                )}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-control border border-border bg-field/60 p-3.5">
              <h3 className="text-sm font-bold text-ink">{label('شكل المدخلات', 'Input format')}</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted">
                {ar ? q.program.inputAr : q.program.inputEn}
              </p>
            </div>
            <div className="rounded-control border border-border bg-field/60 p-3.5">
              <h3 className="text-sm font-bold text-ink">{label('شكل المخرجات', 'Output format')}</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted">
                {ar ? q.program.outputAr : q.program.outputEn}
              </p>
            </div>
          </div>
          {q.program.comparison === 'json' && ide !== 'python' ? (
            <p className="text-sm text-muted">
              {label(
                'اطبع الناتج بصيغة JSON باستخدام console.log(JSON.stringify(value)).',
                'Print JSON with console.log(JSON.stringify(value)).',
              )}
            </p>
          ) : null}
          {q.program.samples.map((sample, i) => (
            <div
              key={i}
              className="grid gap-3 rounded-control border border-border bg-field/60 p-3.5 md:grid-cols-2"
            >
              <div>
                <h4 className="text-sm font-bold text-ink tabular-nums">
                  {label('مثال للمدخل', 'Sample input')} {i + 1}
                </h4>
                <pre
                  dir="ltr"
                  className="mt-1.5 overflow-auto whitespace-pre-wrap rounded-control border border-border/70 bg-canvas/70 p-2.5 font-mono text-xs text-ink sm:text-sm"
                >
                  {sample.input}
                </pre>
              </div>
              <div>
                <h4 className="text-sm font-bold text-ink tabular-nums">
                  {label('مثال للمخرج', 'Sample output')} {i + 1}
                </h4>
                <pre
                  dir="ltr"
                  className="mt-1.5 overflow-auto whitespace-pre-wrap rounded-control border border-border/70 bg-canvas/70 p-2.5 font-mono text-xs text-ink sm:text-sm"
                >
                  {sample.output}
                </pre>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {q.type === 'ESSAY' ? (
        <div className="space-y-4">
          {isUnanswered ? (
            <p
              id={`question-error-${q.id}`}
              role="alert"
              className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg"
            >
              <IconAlert size={16} className="shrink-0" />
              <span>
                {label(
                  'اكتب إجابة أو ارفع صورة الحل للسؤال ده الأول.',
                  'Write an answer or upload a photo for this question first.',
                )}
              </span>
            </p>
          ) : null}
          <label className="block text-start">
            <span className="text-sm font-bold text-ink">
              {label('اكتب إجابتك (اختياري لو هترفع صورة الحل)', 'Type your answer (optional if uploading a photo)')}
            </span>
            <textarea
              rows={5}
              maxLength={16000}
              value={answer?.text ?? ''}
              onChange={(e) => onChange({ text: e.target.value })}
              placeholder={label('اكتب خطوات الحل أو الإجابة هنا…', 'Write your steps or answer here…')}
              className={`${textInputClassName(isUnanswered)} mt-1.5 min-h-[120px] resize-y py-3`}
            />
          </label>
          <div className="rounded-xl border border-dashed border-border-strong bg-field/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">
                  {label('أو صوّر الحل وارفعه كصورة', 'Or take/upload a photo of your solution')}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {label('صيغ مدعومة: JPG، PNG، WebP — بحد أقصى 5 ميجا.', 'Supported: JPG, PNG, WebP — up to 5 MiB.')}
                </p>
              </div>
              <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-control border border-primary-strong/50 bg-surface px-4 py-2 text-sm font-bold text-primary-strong transition-colors hover:bg-interactive">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={isUploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onUploadPhoto(file);
                  }}
                />
                <span>
                  {isUploading
                    ? label('جاري رفع الصورة…', 'Uploading photo…')
                    : answer?.image
                      ? label('تغيير الصورة', 'Replace photo')
                      : label('اختار أو صوّر صورة الحل', 'Choose or capture photo')}
                </span>
              </label>
            </div>
            {uploadError ? (
              <p
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg sm:text-sm"
              >
                <IconAlert size={15} className="shrink-0" />
                <span>{uploadError}</span>
              </p>
            ) : null}
            {answer?.image ? (
              <div className="mt-4 space-y-2 rounded-control border border-border bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span dir="ltr" className="min-w-0 break-all font-mono font-semibold text-ink">
                    {answer.image.filename} ({Math.max(1, Math.round(answer.image.size / 1024))} KB)
                  </span>
                  <Button type="button" variant="secondary" size="sm" onClick={onRemovePhoto}>
                    {label('حذف الصورة', 'Remove photo')}
                  </Button>
                </div>
                <img
                  src={
                    localPreviewUrl ??
                    `/api/assessments/${encodeURIComponent(assessmentId)}/essay-image?key=${encodeURIComponent(answer.image.storageKey)}`
                  }
                  alt={label('صورة حل الطالب', 'Student solution photo')}
                  className="max-h-72 w-auto rounded-control border border-border object-contain"
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : q.type !== 'CHOICE' ? (
        <Suspense fallback={<Loading text={label('جاري تحميل المحرر…', 'Loading editor…')} />}>
          <WebIDE
            mode={ide}
            assessmentId={assessmentId}
            defaultInput={q.program?.samples[0]?.input ?? ''}
            starter={q.starter!}
            value={answer?.source ?? q.starter!}
            onChange={(source) => onChange({ source })}
          />
        </Suspense>
      ) : (
        <fieldset
          className="space-y-2.5"
          aria-invalid={isUnanswered || undefined}
          aria-describedby={isUnanswered ? `question-error-${q.id}` : undefined}
        >
          <legend className="sr-only">{ar ? q.titleAr : q.titleEn}</legend>
          {isUnanswered ? (
            <p
              id={`question-error-${q.id}`}
              role="alert"
              className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg"
            >
              <IconAlert size={16} className="shrink-0" />
              <span>{label('يرجى اختيار إجابة لهذا السؤال أولًا.', 'Choose an answer for this question.')}</span>
            </p>
          ) : null}
          {q.choices?.map((c) => {
            const selected = answer?.choiceId === c.id;
            return (
              <label
                key={c.id}
                className={`flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-control border px-4 py-3 text-sm transition-[background-color,border-color] duration-150 sm:text-base ${
                  selected
                    ? 'border-primary-strong bg-selected font-semibold text-ink'
                    : isUnanswered
                      ? 'border-error-fg/50 bg-field/80 text-ink hover:border-border-strong'
                      : 'border-border bg-field/60 font-medium text-ink hover:border-border-strong hover:bg-elevated/60'
                }`}
              >
                <input
                  type="radio"
                  name={`question-${q.id}`}
                  value={c.id}
                  checked={selected}
                  className="h-4 w-4 shrink-0 accent-[var(--color-primary-strong)]"
                  onChange={() => onChange({ choiceId: c.id })}
                />
                <span className="min-w-0 flex-1">{ar ? c.textAr : c.textEn}</span>
                {selected ? (
                  <span className="fayq-icon-swap shrink-0 text-primary-strong" aria-hidden="true">
                    <IconCheck size={16} />
                  </span>
                ) : null}
              </label>
            );
          })}
        </fieldset>
      )}
    </section>
  );
}
