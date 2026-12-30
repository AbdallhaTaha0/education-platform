import { lazy, Suspense, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { IconAlert, IconArrowEnd, IconCheck } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import { CodeBlockView } from '../../exams/components/CodeBlockView';
import {
  IconCheckCircle,
  IconChevronDown,
  IconChevronUp,
  IconGripVertical,
  IconXCircle,
} from '../../exams/components/ExamIcons';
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
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  return (
    <section
      className="mb-6 rounded-2xl border border-border bg-surface p-5 focus:outline-none sm:p-6"
      tabIndex={-1}
      ref={onRef}
    >
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-3">
        <h2 className="max-w-prose text-lg font-extrabold leading-snug text-ink sm:text-xl">
          {renderInlineCode(ar ? q.titleAr : q.titleEn, ar)}
        </h2>
        <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-extrabold tabular-nums text-primary-strong">
          {label(
            `السؤال ${questionIndex + 1} من ${totalQuestions}`,
            `Question ${questionIndex + 1} of ${totalQuestions}`,
          )}
        </span>
      </div>

      {(ar ? q.passageAr : q.passageEn) ? (
        <div className="mb-4 max-w-prose whitespace-pre-wrap rounded-xl border border-border border-s-4 border-s-primary-strong bg-elevated/70 p-4 text-sm leading-relaxed text-ink">
          {ar ? q.passageAr : q.passageEn}
        </div>
      ) : null}

      {q.codeSnippet ? <CodeBlockView snippet={q.codeSnippet} /> : null}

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
                <h4 className="text-sm font-bold tabular-nums text-ink">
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
                <h4 className="text-sm font-bold tabular-nums text-ink">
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
      ) : q.type === 'TRUE_FALSE' ? (
        <div className="space-y-3">
          {isUnanswered ? (
            <p role="alert" className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg">
              <IconAlert size={16} className="shrink-0" />
              <span>{label('اختر صح أو خطأ للإجابة عن السؤال.', 'Choose True or False.')}</span>
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { val: true, text: label('صح', 'True'), icon: 'check' as const },
              { val: false, text: label('خطأ', 'False'), icon: 'x' as const },
            ].map((opt) => {
              const selected = answer?.boolValue === opt.val;
              return (
                <button
                  key={String(opt.val)}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange({ boolValue: opt.val })}
                  className={`flex min-h-[58px] cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-5 py-3 text-base font-extrabold transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                    selected
                      ? opt.val
                        ? 'border-success-fg bg-success-bg text-success-fg shadow-rest'
                        : 'border-error-fg bg-error-bg text-error-fg shadow-rest'
                      : 'border-border bg-elevated/60 text-ink hover:border-primary-strong/50 hover:bg-elevated'
                  }`}
                >
                  {opt.icon === 'check' ? <IconCheckCircle size={20} /> : <IconXCircle size={20} />}
                  <span>{opt.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : q.type === 'MULTI_SELECT' ? (
        <div className="space-y-2.5">
          <p className="text-xs font-bold text-primary-strong">
            {label('يمكنك اختيار أكثر من إجابة صحيحة', 'Select all that apply')}
          </p>
          {isUnanswered ? (
            <p role="alert" className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg">
              <IconAlert size={16} className="shrink-0" />
              <span>{label('اختر إجابة واحدة على الأقل.', 'Select at least one option.')}</span>
            </p>
          ) : null}
          {(q.choices ?? []).map((ch) => {
            const selectedSet = new Set(answer?.choiceIds ?? []);
            const checked = selectedSet.has(ch.id);
            return (
              <label
                key={ch.id}
                className={`flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-xl border p-3.5 transition-colors ${
                  checked ? 'border-primary-strong bg-selected shadow-rest' : 'border-border bg-elevated/50 hover:border-primary-strong/50 hover:bg-elevated'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  className="sr-only"
                  onChange={() => {
                    const next = new Set(selectedSet);
                    if (checked) next.delete(ch.id);
                    else next.add(ch.id);
                    onChange({ choiceIds: [...next] });
                  }}
                />
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                    checked ? 'border-primary-strong bg-primary text-primary-ink' : 'border-border-strong bg-surface text-transparent'
                  }`}
                >
                  <IconCheck size={14} />
                </span>
                <span className="flex-1 text-sm font-semibold text-ink sm:text-base">
                  {renderInlineCode(ar ? ch.textAr : ch.textEn, ar)}
                </span>
              </label>
            );
          })}
        </div>
      ) : q.type === 'SHORT_ANSWER' ? (
        <div className="space-y-2">
          {isUnanswered ? (
            <p role="alert" className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg">
              <IconAlert size={16} className="shrink-0" />
              <span>{label('اكتب إجابتك القصيرة أولًا.', 'Enter your short answer first.')}</span>
            </p>
          ) : null}
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-ink">
              {label('اكتب إجابتك القصيرة (الناتج أو الكلمة الناقصة)', 'Type your short answer')}
            </span>
            <input
              type="text"
              dir="auto"
              maxLength={500}
              value={answer?.text ?? ''}
              onChange={(e) => onChange({ text: e.target.value })}
              placeholder={label('اكتب الإجابة هنا…', 'Enter answer here…')}
              className={`${textInputClassName(isUnanswered)} min-h-[48px] text-base font-semibold ${q.codeSnippet ? 'font-mono' : ''}`}
            />
          </label>
          <p className="text-xs text-muted">
            {label(
              'يقبل النظام الأرقام العربية (٠-٩) أو الإنجليزية (0-9).',
              'Both Arabic-Indic (٠-٩) and Western (0-9) digits are accepted.',
            )}
          </p>
        </div>
      ) : q.type === 'ORDERING' ? (
        (() => {
          const items = q.items ?? [];
          const orderedIds =
            answer?.orderedIds && answer.orderedIds.length === items.length
              ? answer.orderedIds
              : items.map((it) => it.id);
          const itemMap = new Map(items.map((it) => [it.id, it]));
          const move = (idx: number, delta: number) => {
            const target = idx + delta;
            if (target < 0 || target >= orderedIds.length) return;
            const next = [...orderedIds];
            const tmp = next[idx]!;
            next[idx] = next[target]!;
            next[target] = tmp;
            onChange({ orderedIds: next });
          };
          const dropAt = (fromIdx: number, toIdx: number) => {
            if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= orderedIds.length) return;
            const next = [...orderedIds];
            const [moved] = next.splice(fromIdx, 1);
            if (moved) {
              next.splice(toIdx, 0, moved);
              onChange({ orderedIds: next });
            }
          };
          return (
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-primary-strong">
                {label(
                  'رتّب العناصر بالتسلسل الصحيح عبر السحب أو أزرار الصعود والنزول',
                  'Arrange items in order by dragging or using the arrows',
                )}
              </p>
              {orderedIds.map((id, idx) => {
                const it = itemMap.get(id);
                if (!it) return null;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) dropAt(dragIdx, idx);
                      setDragIdx(null);
                    }}
                    onDragEnd={() => setDragIdx(null)}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 transition-colors ${
                      dragIdx === idx ? 'border-primary-strong bg-selected opacity-70' : 'border-border bg-elevated/60 hover:border-border-strong'
                    }`}
                  >
                    <span className="cursor-grab text-muted" aria-hidden="true">
                      <IconGripVertical size={18} />
                    </span>
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-selected text-xs font-black tabular-nums text-primary-strong">
                      {idx + 1}
                    </span>
                    <span
                      dir={it.isCode ? 'ltr' : 'auto'}
                      className={`flex-1 text-sm font-semibold text-ink ${it.isCode ? 'rounded-md bg-player px-2.5 py-1.5 text-left font-mono text-player-text' : ''}`}
                    >
                      {ar ? it.textAr : it.textEn}
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => move(idx, -1)}
                        aria-label={label('تحريك لأعلى', 'Move up')}
                        className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <IconChevronUp size={18} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedIds.length - 1}
                        onClick={() => move(idx, 1)}
                        aria-label={label('تحريك لأسفل', 'Move down')}
                        className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <IconChevronDown size={18} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()
      ) : q.type === 'MATCHING' ? (
        (() => {
          const leftItems = q.leftItems ?? [];
          const rightItems = q.rightItems ?? [];
          const matches = answer?.matches ?? {};
          return (
            <div className="space-y-3">
              <p className="text-xs font-bold text-primary-strong">
                {label('وصّل كل عنصر بما يناسبه من القائمة المقابلة', 'Match each item with the correct option')}
              </p>
              {isUnanswered ? (
                <p role="alert" className="flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-sm font-semibold text-error-fg">
                  <IconAlert size={16} className="shrink-0" />
                  <span>{label('أكمل توصيل جميع العناصر قبل التسليم.', 'Match every item before submitting.')}</span>
                </p>
              ) : null}
              {leftItems.map((left, idx) => {
                const matched = Boolean(matches[left.id]);
                return (
                  <div
                    key={left.id}
                    className={`grid items-center gap-3 rounded-xl border p-3.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${
                      matched ? 'border-success-fg/35 bg-success-bg/25' : 'border-border bg-elevated/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 text-sm font-bold text-ink">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface text-xs font-black tabular-nums text-primary-strong">
                        {idx + 1}
                      </span>
                      <span>{ar ? left.textAr : left.textEn}</span>
                    </div>
                    <span className="hidden text-muted sm:inline-flex" aria-hidden="true">
                      {matched ? <IconCheckCircle size={18} className="text-success-fg" /> : <IconArrowEnd size={16} />}
                    </span>
                    <select
                      value={matches[left.id] ?? ''}
                      onChange={(e) => onChange({ matches: { ...matches, [left.id]: e.target.value } })}
                      className={`${textInputClassName(false)} min-h-[44px] pe-8 ps-3`}
                    >
                      <option value="">{label('— اختر الإجابة المطابقة —', '— Select match —')}</option>
                      {rightItems.map((r) => (
                        <option key={r.id} value={r.id}>
                          {ar ? r.textAr : r.textEn}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          );
        })()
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
              <span>{label('اختَر إجابة للسؤال ده الأول.', 'Choose an answer for this question first.')}</span>
            </p>
          ) : null}
          {q.choices?.map((choice) => {
            const selected = answer?.choiceId === choice.id;
            return (
              <label
                key={choice.id}
                className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition-colors ${
                  selected
                    ? 'border-primary-strong bg-selected font-bold text-ink shadow-rest'
                    : isUnanswered
                      ? 'border-error-fg/40 bg-field/60 hover:bg-interactive'
                      : 'border-border bg-elevated/50 hover:border-primary-strong/50 hover:bg-elevated'
                }`}
              >
                <input
                  type="radio"
                  name={`q-${q.id}`}
                  value={choice.id}
                  checked={selected}
                  onChange={() => onChange({ choiceId: choice.id })}
                />
                <span className="flex-1 text-sm sm:text-base">
                  {renderInlineCode(ar ? choice.textAr : choice.textEn, ar)}
                </span>
                {selected ? <IconCheck size={16} className="text-primary-strong" /> : null}
              </label>
            );
          })}
        </fieldset>
      )}
    </section>
  );
}
