import type { RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Badge';
import { FormActions } from '../../../components/ui/FormActions';
import { IconCheck, IconEdit, IconPlus } from '../../../components/ui/Icons';
import { modeName } from '../../ide/types';
import { EditorFieldErrors, type EditorIssue } from '../EditorFeedback';
import { AssessmentMetaFields } from './AssessmentMetaFields';
import { QuestionEditorCard } from './QuestionEditorCard';
import type { Content, Question } from './types';

interface AssessmentEditorWorkspaceProps {
  editorRef: RefObject<HTMLDivElement>;
  ar: boolean;
  codingEnabled: boolean;
  busy: boolean;
  dirty: boolean;
  editing: string | null;
  error: string;
  errorOccurrence: number;
  issues: EditorIssue[];
  content: Content;
  kind: string;
  required: string;
  requirementGroup: string;
  activeQuestion: string | null;
  label: (a: string, e: string) => string;
  onSetLang: (lang: 'ar' | 'en') => void;
  onClose: () => void;
  onRawEdited: () => void;
  onClearFeedback: () => void;
  onContentChange: (next: Content) => void;
  onKindChange: (value: string) => void;
  onRequiredChange: (value: string) => void;
  onActiveQuestionChange: (id: string | null) => void;
  onQuestionTypeChange: (index: number, type: Question['type']) => void;
  onUpdateQuestion: (index: number, next: Question) => void;
  onRemoveQuestion: (q: Question) => void;
  onAddQuestion: () => void;
  onSave: () => void;
}

export function AssessmentEditorWorkspace({
  editorRef,
  ar,
  codingEnabled,
  busy,
  dirty,
  editing,
  error,
  errorOccurrence,
  issues,
  content,
  kind,
  required,
  requirementGroup,
  activeQuestion,
  label,
  onSetLang,
  onClose,
  onRawEdited,
  onClearFeedback,
  onContentChange,
  onKindChange,
  onRequiredChange,
  onActiveQuestionChange,
  onQuestionTypeChange,
  onUpdateQuestion,
  onRemoveQuestion,
  onAddQuestion,
  onSave,
}: AssessmentEditorWorkspaceProps): JSX.Element {
  return (
    <div
      ref={editorRef}
      data-testid="assessment-editor"
      onInvalid={(event) => event.preventDefault()}
      onInput={(event) => {
        /* Native selects fire input before change: rerendering here restores the old controlled value. */
        if (
          !(event.target instanceof HTMLSelectElement) &&
          (event.target as HTMLElement).closest('[data-testid="typed-value"]')
        ) {
          onRawEdited();
        }
      }}
      onChange={onClearFeedback}
      className="admin-focused-workspace !m-0 space-y-4 text-start"
      aria-label={label('محرر التقييم', 'Assessment workspace')}
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-admin-border bg-admin-surface px-4 py-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink sm:text-xl">
          <IconEdit size={18} className="text-admin" />
          <span>
            {label('تعديل التقييم', 'Edit assessment')} ·{' '}
            {codingEnabled
              ? modeName(content.ide ?? 'javascript')
              : label('اختيار من متعدد', 'Multiple choice')}
          </span>
        </h2>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSetLang(ar ? 'en' : 'ar')}
            aria-label={ar ? 'Switch to English' : 'التبديل إلى العربية'}
          >
            {ar ? 'EN' : 'ع'}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={onClose}>
            {label('رجوع للدروس', 'Back to lessons')}
          </Button>
        </div>
      </div>

      <p className="rounded-xl border border-admin-border/70 bg-admin-surface p-3.5 text-sm text-ink">
        {codingEnabled
          ? label(
              '١. احفظ المسودة ← ٢. جهّز الاختبارات ← ٣. راجعها ← ٤. انشر. النسخة المنشورة بتفضل شغّالة للطلاب لحد ما تنشر التعديل.',
              '1. Save draft → 2. Prepare tests → 3. Review → 4. Publish. The current published revision remains available until you publish the changes.',
            )
          : label(
              '١. أضف الأسئلة والاختيارات وحدّد الإجابة الصحيحة ← ٢. احفظ المسودة ← ٣. انشر. النسخة المنشورة بتفضل متاحة للطلاب وإنت بتعدّل.',
              '1. Add questions and choices; select correct answers → 2. Save draft → 3. Publish. The published revision remains available while editing.',
            )}
      </p>

      <div role="status" data-testid="admin-draft-status" className="text-sm font-semibold">
        <StatusBadge
          tone={busy ? 'info' : dirty ? 'pending' : editing ? 'success' : 'info'}
          text={
            busy
              ? label('جاري حفظ المسودة…', 'Saving draft…')
              : dirty
                ? label('تعديلات غير محفوظة', 'Unsaved changes')
                : editing
                  ? label('المسودة محفوظة — مفيش تعديلات جديدة', 'Saved draft — no new changes')
                  : label('مسودة جديدة — لسه ما اتحفظتش', 'New draft — not saved yet')
          }
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-control border border-error-fg bg-error-bg p-3 text-sm font-semibold text-error-fg"
          key={errorOccurrence}
        >
          <p>{error}</p>
        </div>
      ) : null}

      <EditorFieldErrors issues={issues} />

      <AssessmentMetaFields
        content={content}
        kind={kind}
        required={required}
        requirementGroup={requirementGroup}
        label={label}
        onContentChange={onContentChange}
        onKindChange={onKindChange}
        onRequiredChange={onRequiredChange}
      />

      <section
        className="space-y-1.5"
        aria-label={label('أسئلة التقييم', 'Assessment questions')}
      >
        <h3 className="text-lg font-extrabold tabular-nums text-ink">
          {label('الأسئلة', 'Questions')} · {content.questions.length}/50
        </h3>
        <p className="text-sm text-muted">
          {label(
            'افتح أي سؤال عشان تعدّله. كل الأسئلة بتتراجع تلقائيًا وقت الحفظ.',
            'Open one question to edit. All questions are checked when you save.',
          )}
        </p>
      </section>

      {content.questions.map((q, index) => (
        <QuestionEditorCard
          key={q.id}
          question={q}
          index={index}
          isOpen={activeQuestion === q.id}
          ar={ar}
          codingEnabled={codingEnabled}
          ide={content.ide ?? 'javascript'}
          label={label}
          onToggle={() => onActiveQuestionChange(activeQuestion === q.id ? null : q.id)}
          onChangeType={(type) => onQuestionTypeChange(index, type)}
          onUpdate={(next) => onUpdateQuestion(index, next)}
          onRemove={() => onRemoveQuestion(q)}
        />
      ))}

      <FormActions className="mt-4">
        <Button
          variant="secondary"
          data-admin-add-question
          disabled={busy || content.questions.length >= 50}
          disabledReason={
            busy
              ? undefined
              : {
                  ar: 'الحد الأقصى ٥٠ سؤالًا في التقييم الواحد.',
                  en: 'Maximum: 50 questions per assessment.',
                }
          }
          onClick={onAddQuestion}
        >
          <IconPlus size={16} />
          <span>{label('إضافة سؤال', 'Add question')}</span>
        </Button>
        <Button type="button" variant="admin" disabled={busy} onClick={onSave}>
          <IconCheck size={16} />
          <span>{label('حفظ مسودة', 'Save draft')}</span>
        </Button>
        <Button disabled={busy} variant="secondary" onClick={onClose}>
          {label('إلغاء', 'Cancel')}
        </Button>
      </FormActions>
    </div>
  );
}
