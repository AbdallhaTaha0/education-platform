import { lazy, Suspense } from 'react';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconTrash } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import type { IDEMode } from '../../ide/types';
import { ProgramSettings } from '../ProgramSettings';
import { CheckBuilder } from './CheckBuilder';
import { ChoiceOptionsEditor } from './ChoiceOptionsEditor';
import type { Question } from './types';

const WebIDE = lazy(() =>
  import('../../ide/WebIDE').then((m) => ({ default: m.WebIDE })),
);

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
          ·{' '}
          {q.type === 'CHOICE'
            ? label('اختيار من متعدد', 'Multiple choice')
            : q.type === 'ESSAY'
              ? label('مقالي (كتابة أو صورة)', 'Essay (text or photo)')
              : q.type === 'PROGRAM'
                ? label('مدخلات ومخرجات', 'Input/output')
                : label('اختبارات سلوك', 'Behavior checks')}
        </span>
      </summary>
      <div className="space-y-4 border-t border-border p-4">
        <div className="flex flex-wrap items-end gap-3">
          <h3 className="font-bold tabular-nums text-ink">
            {label('السؤال', 'Question')} {index + 1}
          </h3>
          <label className="block min-w-[180px] flex-1 text-start">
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
                {
                  value: 'CHOICE',
                  label: label('اختيار من متعدد', 'Multiple choice'),
                },
                {
                  value: 'ESSAY',
                  label: label('مقالي (كتابة أو صورة الحل)', 'Essay (text or photo)'),
                },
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
      </div>
    </details>
  );
}
