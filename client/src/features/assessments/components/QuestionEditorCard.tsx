import { lazy, Suspense } from 'react';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconTrash } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import { CodeBlockView } from '../../exams/components/CodeBlockView';
import type { ExamCodeLanguage } from '../../exams/types';
import type { IDEMode } from '../../ide/types';
import { ProgramSettings } from '../ProgramSettings';
import { CheckBuilder } from './CheckBuilder';
import { ChoiceOptionsEditor } from './ChoiceOptionsEditor';
import type { Question } from './types';

const WebIDE = lazy(() =>
  import('../../ide/WebIDE').then((m) => ({ default: m.WebIDE })),
);

function questionTypeSummary(type: Question['type'], label: (a: string, e: string) => string): string {
  switch (type) {
    case 'CHOICE':
      return label('اختيار من متعدد', 'Multiple choice');
    case 'TRUE_FALSE':
      return label('صح أم خطأ', 'True / False');
    case 'MULTI_SELECT':
      return label('اختيار أكثر من إجابة', 'Multi-select');
    case 'SHORT_ANSWER':
      return label('إجابة قصيرة / أكمل', 'Short answer');
    case 'ORDERING':
      return label('ترتيب الخطوات / الكود', 'Ordering');
    case 'MATCHING':
      return label('توصيل / مطابقة', 'Matching');
    case 'ESSAY':
      return label('مقالي (كتابة أو صورة)', 'Essay (text or photo)');
    case 'PROGRAM':
      return label('مدخلات ومخرجات', 'Input/output');
    case 'CODING':
      return label('اختبارات سلوك', 'Behavior checks');
  }
}

interface QuestionEditorCardProps {
  question: Question;
  index: number;
  isOpen: boolean;
  ar: boolean;
  codingEnabled: boolean;
  ide: IDEMode;
  label: (a: string, e: string) => string;
  onToggle: () => void;
  onChangeType: (type: Question['type']) => void;
  onUpdate: (next: Question) => void;
  onRemove: () => void;
}

export function QuestionEditorCard({
  question: q,
  index,
  isOpen,
  ar,
  codingEnabled,
  ide,
  label,
  onToggle,
  onChangeType,
  onUpdate,
  onRemove,
}: QuestionEditorCardProps): JSX.Element {
  return (
    <details
      open={isOpen}
      data-admin-question={index + 1}
      className={`rounded-xl border bg-surface transition-colors ${
        isOpen ? 'border-admin-border' : 'border-border'
      }`}
    >
      <summary
        className="cursor-pointer p-4 font-bold tabular-nums text-ink"
        onClick={(event) => {
          event.preventDefault();
          onToggle();
        }}
      >
        <span className="text-admin">
          {label('السؤال', 'Question')} {index + 1}
        </span>{' '}
        · {(ar ? q.titleAr : q.titleEn) || label('سؤال جديد', 'New question')}{' '}
        <span className="text-sm font-normal text-muted">
          · {questionTypeSummary(q.type, label)}
        </span>
      </summary>
      <div className="space-y-4 border-t border-border p-4">
        <div className="flex flex-wrap items-end gap-3">
          <h3 className="font-bold tabular-nums text-ink">
            {label('السؤال', 'Question')} {index + 1}
          </h3>
          <label className="block min-w-[200px] flex-1 text-start">
            <span className="text-sm font-semibold text-ink">
              {label('نوع السؤال', 'Question type')}
            </span>
            <FayqSelect
              testId="question-type"
              ariaLabel={label('نوع السؤال', 'Question type')}
              className="mt-1.5"
              value={q.type}
              onChange={(val) => onChangeType(val as Question['type'])}
              options={[
                ...(codingEnabled
                  ? [
                      {
                        value: 'PROGRAM',
                        label: label('مسألة مدخلات ومخرجات', 'Input/output problem'),
                      },
                    ]
                  : []),
                ...(codingEnabled && ide !== 'python'
                  ? [
                      {
                        value: 'CODING',
                        label: label('اختبارات سلوك', 'Behavior checks'),
                      },
                    ]
                  : []),
                { value: 'CHOICE', label: label('اختيار من متعدد', 'Multiple choice') },
                { value: 'TRUE_FALSE', label: label('صح أم خطأ', 'True / False') },
                { value: 'MULTI_SELECT', label: label('اختيار أكثر من إجابة', 'Multi-select') },
                { value: 'SHORT_ANSWER', label: label('أكمل / إجابة قصيرة', 'Short answer') },
                { value: 'ORDERING', label: label('ترتيب الخطوات / الكود', 'Ordering') },
                { value: 'MATCHING', label: label('توصيل / مطابقة', 'Matching') },
                { value: 'ESSAY', label: label('مقالي (كتابة أو صورة الحل)', 'Essay (text or photo)') },
              ]}
            />
          </label>
          <Button variant="secondary" size="sm" onClick={onRemove}>
            <IconTrash size={15} />
            <span>{label('حذف السؤال', 'Remove question')}</span>
          </Button>
          <p className="basis-full text-sm text-muted">
            {label(
              'تقدر تغيّر نوع السؤال من غير ما تخسر العناوين. إعدادات كل نوع بتفضل محفوظة خلال الجلسة، بس النوع المختار حاليًا هو اللي بيتحفظ.',
              'Switch freely without losing titles. Each type’s settings stay in this editing session; only the selected type is saved.',
            )}
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="block text-start">
            <span className="text-sm font-semibold text-ink">السؤال بالعربية</span>
            <input
              required
              maxLength={2000}
              dir="rtl"
              className={`${textInputClassName(false)} mt-1.5`}
              value={q.titleAr}
              onChange={(e) => onUpdate({ ...q, titleAr: e.target.value })}
            />
          </label>
          <label className="block text-start">
            <span className="text-sm font-semibold text-ink">Question in English</span>
            <input
              required
              maxLength={2000}
              dir="ltr"
              className={`${textInputClassName(false)} mt-1.5`}
              value={q.titleEn}
              onChange={(e) => onUpdate({ ...q, titleEn: e.target.value })}
            />
          </label>
        </div>

        {/* Optional Code Snippet */}
        <details className="rounded-xl border border-border bg-field/40 p-3" open={Boolean(q.codeSnippet?.code)}>
          <summary className="cursor-pointer text-xs font-bold text-primary-strong">
            {q.codeSnippet?.code
              ? label(`كود برمجي مرفق (${q.codeSnippet.language})`, `Attached code snippet (${q.codeSnippet.language})`)
              : label('+ إضافة بلوك كود برمجي (اختياري)', '+ Add code snippet (optional)')}
          </summary>
          <div className="mt-2.5 space-y-2">
            <select
              dir="ltr"
              className="min-w-[140px] rounded-lg border border-border-strong bg-surface pe-8 ps-3 py-1.5 text-xs font-bold text-ink"
              value={q.codeSnippet?.language ?? 'javascript'}
              onChange={(e) =>
                onUpdate({
                  ...q,
                  codeSnippet: {
                    language: e.target.value as ExamCodeLanguage,
                    code: q.codeSnippet?.code ?? '',
                  },
                })
              }
            >
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="html">HTML</option>
              <option value="css">CSS</option>
              <option value="sql">SQL</option>
              <option value="pseudocode">Pseudocode</option>
              <option value="text">Text</option>
            </select>
            <textarea
              dir="ltr"
              rows={4}
              className={`${textInputClassName(false)} font-mono text-xs`}
              placeholder="let x = 5;\nconsole.log(x * 2);"
              value={q.codeSnippet?.code ?? ''}
              onChange={(e) =>
                onUpdate({
                  ...q,
                  codeSnippet: e.target.value
                    ? { language: q.codeSnippet?.language ?? 'javascript', code: e.target.value }
                    : undefined,
                })
              }
            />
            {q.codeSnippet?.code ? <CodeBlockView snippet={q.codeSnippet} /> : null}
          </div>
        </details>

        {/* Optional Reading Passage */}
        <details className="rounded-xl border border-border bg-field/40 p-3" open={Boolean(q.passageAr || q.passageEn)}>
          <summary className="cursor-pointer text-xs font-bold text-muted">
            {label('+ إضافة قطعة قراءة / سياق (اختياري)', '+ Add reading passage / context (optional)')}
          </summary>
          <div className="mt-2.5 grid gap-3 md:grid-cols-2">
            <textarea
              dir="rtl"
              rows={3}
              placeholder={label('القطعة بالعربية…', 'Arabic passage…')}
              className={textInputClassName(false)}
              value={q.passageAr ?? ''}
              onChange={(e) => onUpdate({ ...q, passageAr: e.target.value || undefined })}
            />
            <textarea
              dir="ltr"
              rows={3}
              placeholder="English passage…"
              className={textInputClassName(false)}
              value={q.passageEn ?? ''}
              onChange={(e) => onUpdate({ ...q, passageEn: e.target.value || undefined })}
            />
          </div>
        </details>

        {/* Type-specific Answer Key Editors */}
        {q.type === 'ESSAY' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-field/50 p-3.5 text-sm text-muted">
              {label(
                'الطالب يقدر يجاوب على السؤال ده بالكتابة أو بتصوير الحل ورفعه كصورة (JPG / PNG / WebP بحد أقصى 5 ميجا). تقدر تراجع الإجابات وتقبلها من زر «الحلول».',
                'Students can answer by typing text or uploading a photo of their handwritten solution (JPG / PNG / WebP up to 5 MiB). Review and approve submissions from the Submissions panel.',
              )}
            </div>
            <label className="block text-start">
              <span className="text-sm font-semibold text-ink">
                {label(
                  'الإجابة النموذجية (اختياري — مرجع للإدارة فقط)',
                  'Model answer (optional — admin reference only)',
                )}
              </span>
              <textarea
                rows={3}
                maxLength={4000}
                dir="rtl"
                className={`${textInputClassName(false)} mt-1.5 min-h-[76px] py-2`}
                value={q.modelAnswer ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...q,
                    modelAnswer: e.target.value || undefined,
                  })
                }
              />
            </label>
          </div>
        ) : q.type === 'TRUE_FALSE' ? (
          <div className="flex flex-wrap gap-3 text-sm font-bold">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-field/50 px-4 py-2.5">
              <input
                type="radio"
                name={`tf-${q.id}`}
                checked={q.correctBool === true}
                onChange={() => onUpdate({ ...q, correctBool: true })}
              />
              <span>{label('صح (True)', 'True')}</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-field/50 px-4 py-2.5">
              <input
                type="radio"
                name={`tf-${q.id}`}
                checked={q.correctBool === false}
                onChange={() => onUpdate({ ...q, correctBool: false })}
              />
              <span>{label('خطأ (False)', 'False')}</span>
            </label>
          </div>
        ) : q.type === 'MULTI_SELECT' ? (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-muted">
              {label('حدّد جميع الاختيارات الصحيحة:', 'Check all correct options:')}
            </p>
            {(q.choices ?? []).map((ch, cIdx) => {
              const checked = (q.correctChoiceIds ?? []).includes(ch.id);
              return (
                <div key={ch.id} className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const prev = new Set(q.correctChoiceIds ?? []);
                      if (checked) prev.delete(ch.id);
                      else prev.add(ch.id);
                      onUpdate({ ...q, correctChoiceIds: [...prev] });
                    }}
                  />
                  <input
                    required
                    className={`${textInputClassName(false)} min-w-[160px] flex-1`}
                    placeholder={label('النص بالعربية', 'Arabic text')}
                    value={ch.textAr}
                    onChange={(e) => {
                      const nextChoices = (q.choices ?? []).map((x, i) =>
                        i === cIdx ? { ...x, textAr: e.target.value, textEn: x.textEn || e.target.value } : x,
                      );
                      onUpdate({ ...q, choices: nextChoices });
                    }}
                  />
                  <input
                    dir="ltr"
                    className={`${textInputClassName(false)} min-w-[140px] flex-1`}
                    placeholder="English text"
                    value={ch.textEn}
                    onChange={(e) => {
                      const nextChoices = (q.choices ?? []).map((x, i) =>
                        i === cIdx ? { ...x, textEn: e.target.value } : x,
                      );
                      onUpdate({ ...q, choices: nextChoices });
                    }}
                  />
                </div>
              );
            })}
            {(q.choices?.length ?? 0) < 8 ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const nextId = `c${(q.choices?.length ?? 0) + 1}`;
                  onUpdate({
                    ...q,
                    choices: [...(q.choices ?? []), { id: nextId, textAr: '', textEn: '' }],
                  });
                }}
              >
                {label('+ إضافة اختيار', '+ Add option')}
              </Button>
            ) : null}
          </div>
        ) : q.type === 'SHORT_ANSWER' ? (
          <div className="space-y-2.5">
            <label className="block text-start">
              <span className="text-sm font-semibold text-ink">
                {label('الإجابات المقبولة (مفصولة بفاصلة ,)', 'Accepted answers (comma-separated)')}
              </span>
              <input
                required
                className={`${textInputClassName(false)} mt-1.5`}
                placeholder={label('مثال: 40, اربعون', 'e.g. 40, forty')}
                value={(q.acceptedAnswers ?? []).join(', ')}
                onChange={(e) =>
                  onUpdate({
                    ...q,
                    acceptedAnswers: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <div className="flex flex-wrap gap-4 text-xs font-semibold text-muted">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={q.normalizeArabicDigits !== false}
                  onChange={(e) => onUpdate({ ...q, normalizeArabicDigits: e.target.checked })}
                />
                <span>{label('توحيد الأرقام العربية/الإنجليزية (٤٠ = 40)', 'Normalize Arabic digits')}</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={q.caseSensitive === true}
                  onChange={(e) => onUpdate({ ...q, caseSensitive: e.target.checked })}
                />
                <span>{label('حساس لحالة الأحرف (A ≠ a)', 'Case sensitive')}</span>
              </label>
            </div>
          </div>
        ) : q.type === 'ORDERING' ? (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-muted">
              {label('أدخل العناصر بالترتيب الصحيح (تُخلط تلقائيًا للطالب):', 'Enter items in the CORRECT order (auto-shuffled for students):')}
            </p>
            {(q.items ?? []).map((it, i) => (
              <div key={it.id} className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-selected text-xs font-black tabular-nums text-primary-strong">
                  {i + 1}
                </span>
                <input
                  required
                  className={`${textInputClassName(false)} min-w-[160px] flex-1`}
                  value={it.textAr}
                  onChange={(e) => {
                    const next = (q.items ?? []).map((x, idx) =>
                      idx === i ? { ...x, textAr: e.target.value, textEn: e.target.value } : x,
                    );
                    onUpdate({ ...q, items: next, correctOrder: next.map((x) => x.id) });
                  }}
                />
                <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-muted">
                  <input
                    type="checkbox"
                    checked={it.isCode === true}
                    onChange={(e) => {
                      const next = (q.items ?? []).map((x, idx) =>
                        idx === i ? { ...x, isCode: e.target.checked } : x,
                      );
                      onUpdate({ ...q, items: next });
                    }}
                  />
                  <span>{label('كود', 'Code')}</span>
                </label>
              </div>
            ))}
            {(q.items?.length ?? 0) < 12 ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const nextId = `i${(q.items?.length ?? 0) + 1}`;
                  const next = [...(q.items ?? []), { id: nextId, textAr: '', textEn: '' }];
                  onUpdate({ ...q, items: next, correctOrder: next.map((x) => x.id) });
                }}
              >
                {label('+ إضافة عنصر', '+ Add item')}
              </Button>
            ) : null}
          </div>
        ) : q.type === 'MATCHING' ? (
          <div className="space-y-2.5">
            {(q.pairs ?? []).map((p, i) => (
              <div key={p.id} className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  className={textInputClassName(false)}
                  placeholder={label('العمود الأول', 'Left item')}
                  value={p.leftAr}
                  onChange={(e) => {
                    const next = (q.pairs ?? []).map((x, idx) =>
                      idx === i ? { ...x, leftAr: e.target.value, leftEn: e.target.value } : x,
                    );
                    onUpdate({ ...q, pairs: next });
                  }}
                />
                <input
                  required
                  className={textInputClassName(false)}
                  placeholder={label('الإجابة المطابقة', 'Matching right item')}
                  value={p.rightAr}
                  onChange={(e) => {
                    const next = (q.pairs ?? []).map((x, idx) =>
                      idx === i ? { ...x, rightAr: e.target.value, rightEn: e.target.value } : x,
                    );
                    onUpdate({ ...q, pairs: next });
                  }}
                />
              </div>
            ))}
            {(q.pairs?.length ?? 0) < 10 ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const nextId = `p${(q.pairs?.length ?? 0) + 1}`;
                  onUpdate({
                    ...q,
                    pairs: [
                      ...(q.pairs ?? []),
                      { id: nextId, leftAr: '', leftEn: '', rightAr: '', rightEn: '' },
                    ],
                  });
                }}
              >
                {label('+ إضافة زوج', '+ Add pair')}
              </Button>
            ) : null}
          </div>
        ) : q.type !== 'CHOICE' ? (
          <>
            {q.type === 'PROGRAM' ? (
              <ProgramSettings
                mode={ide}
                value={q.program!}
                onChange={(program) => onUpdate({ ...q, program })}
              />
            ) : null}
            <details className="rounded-xl border border-border bg-field/40 p-3">
              <summary className="cursor-pointer font-semibold text-ink">
                {q.type === 'PROGRAM'
                  ? label(
                      'كود مبدئي اختياري للطالب — ما تحطش الحل الصحيح هنا',
                      'Optional student starter — keep the reference solution separate',
                    )
                  : label('كود الإدارة الخاص', 'Private admin code')}
              </summary>
              <Suspense
                fallback={
                  <Loading text={label('جاري تحميل المحرر…', 'Loading editor…')} />
                }
              >
                <WebIDE
                  mode={ide}
                  value={q.starter!}
                  onChange={(starter) => onUpdate({ ...q, starter })}
                />
              </Suspense>
            </details>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                checked={q.shareStarter === true}
                onChange={(e) =>
                  onUpdate({ ...q, shareStarter: e.target.checked })
                }
              />
              <span>
                {label(
                  'مشاركة الكود ده كبداية للطالب (ما تحطش الحل الصحيح)',
                  'Share this code as student starter code (do not include the solution)',
                )}
              </span>
            </label>
            <p className="text-sm text-muted">
              {label(
                'الكود ده خاص بالإدارة افتراضيًا. الطالب بيبدأ بمحرر فاضي، والتصحيح بيعتمد على الاختبارات الخاصة.',
                'Admin code is private by default. Students start with an empty editor; grading uses your private tests.',
              )}
            </p>
            {q.type === 'CODING' ? (
              <CheckBuilder
                mode={ide}
                checks={q.checks!}
                onChange={(checks) => onUpdate({ ...q, checks })}
              />
            ) : null}
          </>
        ) : (
          <ChoiceOptionsEditor question={q} ar={ar} onChange={onUpdate} />
        )}

        {/* Optional Explanation (shared across all non-essay types) */}
        {q.type !== 'ESSAY' && q.type !== 'CODING' && q.type !== 'PROGRAM' ? (
          <input
            className={textInputClassName(false)}
            placeholder={label(
              'شرح الإجابة (اختياري — يظهر للطالب بعد الحل)',
              'Explanation (optional — shown after submitting)',
            )}
            value={q.explanationAr ?? ''}
            onChange={(e) =>
              onUpdate({
                ...q,
                explanationAr: e.target.value || undefined,
                explanationEn: e.target.value || undefined,
              })
            }
          />
        ) : null}
      </div>
    </details>
  );
}
