import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { useLang } from '../../i18n';
import { useCodingIde } from '../../features';
import { PaginatedCollection } from '../../components/ui/Pagination';
import { Button } from '../../components/ui/Button';
import { FormActions } from '../../components/ui/FormActions';
import { StatusBadge } from '../../components/ui/Dialog';
import { IconCheck, IconEdit, IconPlus, IconTrash, IconUpload } from '../../components/ui/Icons';
import { Notice, Loading } from '../../components/ui/Notice';
import { textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import { assessmentApi, errorLabel } from './api';
import { modeName, type IDEMode } from '../ide/types';
import { ModeTabs } from '../ide/ModeTabs';
import { ProgramSettings } from './ProgramSettings';
import { AdminSubmissionReview } from './AdminSubmissionReview';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
import { useFocusedWorkspace } from '../../components/ui/useFocusedWorkspace';
import { useSuccessFeedback } from '../../components/ui/ErrorFeedback';
import {
  EditorFieldErrors,
  focusIssue,
  inspectEditor,
  type EditorIssue,
} from './EditorFeedback';
import { AssessmentListRow } from './components/AssessmentListRow';
import { ChoiceOptionsEditor } from './components/ChoiceOptionsEditor';
import { CheckBuilder } from './components/CheckBuilder';
import {
  newQuestion,
  revisionSnapshot,
  type Content,
  type Entry,
  type Question,
  type TransitionFeedback,
} from './components/types';

const WebIDE = lazy(() =>
  import('../ide/WebIDE').then((m) => ({ default: m.WebIDE })),
);

export function AdminAssessmentPanel({
  lessonId,
  initiallyOpen = false,
  initialAssessmentId,
  initialSubmissionId,
}: {
  lessonId: string;
  initiallyOpen?: boolean;
  initialAssessmentId?: string;
  initialSubmissionId?: string;
}): JSX.Element {
  const { lang, setLang } = useLang();
  const codingEnabled = useCodingIde();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const [mode, setMode] = useState<IDEMode>('javascript');
  const [open, setOpen] = useState(initiallyOpen);
  const [list, setList] = useState<Entry[]>([]);
  const [editing, setEditing] = useState<string | null | false>(false);
  const [content, setContent] = useState<Content>({
    titleAr: '',
    titleEn: '',
    instructionsAr: '',
    instructionsEn: '',
    questions: [],
  });
  const [kind, setKind] = useState('ASSIGNMENT');
  const [required, setRequired] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [transitionFeedback, setTransitionFeedback] = useState<TransitionFeedback | null>(null);
  const [publishedSnapshots, setPublishedSnapshots] = useState<Record<string, string>>({});
  const success = useSuccessFeedback();
  const [review, setReview] = useState<Entry | null>(null);
  const [errorOccurrence, setErrorOccurrence] = useState(0);
  const editor = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const requirementGroup = useId();
  const [issues, setIssues] = useState<EditorIssue[]>([]);
  const [baseline, setBaseline] = useState('');
  const [rawEdited, setRawEdited] = useState(false);
  const [saved, setSaved] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);
  const questionVersions = useRef(
    new Map<string, Partial<Record<Question['type'], Question>>>(),
  );
  const snapshot = JSON.stringify({ content, kind, required });
  const latestSnapshot = useRef(snapshot);
  latestSnapshot.current = snapshot;
  const dirty = editing !== false && (snapshot !== baseline || rawEdited);

  useEffect(() => {
    if (editor.current) editor.current.inert = busy;
  }, [busy, editing]);

  const discard = useUnsavedChanges(
    dirty,
    label(
      'في تعديلات على التقييم لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟',
      'You have unsaved assessment changes. Discard them and continue?',
    ),
  );

  function clearFeedback(): void {
    setError('');
    setIssues([]);
  }

  async function closeEditor(): Promise<boolean> {
    if (busy || !(await discard())) return false;
    setEditing(false);
    clearFeedback();
    return true;
  }

  useFocusedWorkspace(editing !== false, editor, () => {
    void closeEditor();
  });

  const reload = async (): Promise<void> => {
    const r = await assessmentApi<{ assessments: Entry[] }>(
      `/admin/assessments/lessons/${lessonId}`,
    );
    setList(r.assessments);
  };

  const appliedDeepLink = useRef<string | null>(null);

  useEffect(() => {
    if (open) void reload().catch((e) => setError(errorLabel(e, ar)));
  }, [open, lessonId]);

  useEffect(() => {
    if (!initialAssessmentId || list.length === 0) return;
    const key = `${initialAssessmentId}:${initialSubmissionId ?? ''}`;
    if (appliedDeepLink.current === key) return;
    const match = list.find((entry) => entry.id === initialAssessmentId);
    if (match) {
      appliedDeepLink.current = key;
      setEditing(false);
      setReview(match);
    }
  }, [initialAssessmentId, initialSubmissionId, list]);

  async function edit(entry?: Entry): Promise<void> {
    if (busy || !(await discard())) return;
    if (!codingEnabled && entry?.content.questions.some((q) => q.type !== 'CHOICE' && q.type !== 'ESSAY')) return;
    const nextContent = entry?.content ?? {
      titleAr: '',
      titleEn: '',
      instructionsAr: '',
      instructionsEn: '',
      ide: mode,
      questions: [
        codingEnabled
          ? newQuestion(mode === 'web' ? 'CODING' : 'PROGRAM', mode)
          : {
              id: crypto.randomUUID(),
              type: 'CHOICE' as const,
              titleAr: '',
              titleEn: '',
              choices: [
                { id: 'a', textAr: '', textEn: '' },
                { id: 'b', textAr: '', textEn: '' },
              ],
              correctChoiceId: '',
            },
      ],
    };
    const nextKind = entry?.kind ?? 'ASSIGNMENT';
    const nextRequired = entry ? String(entry.draftRequired ?? entry.required) : '';
    setEditing(entry?.id ?? null);
    setContent(nextContent);
    setKind(nextKind);
    setRequired(nextRequired);
    setReview(null);
    setBaseline(
      JSON.stringify({
        content: nextContent,
        kind: nextKind,
        required: nextRequired,
      }),
    );
    setRawEdited(false);
    setSaved(false);
    clearFeedback();
    questionVersions.current.clear();
    setActiveQuestion(nextContent.questions[0]?.id ?? null);
  }

  function updateQuestion(index: number, q: Question): void {
    clearFeedback();
    setSaved(false);
    setContent((c) => ({
      ...c,
      questions: c.questions.map((old, i) => (i === index ? q : old)),
    }));
  }

  function changeQuestionType(index: number, type: Question['type']): void {
    if (!codingEnabled && type !== 'CHOICE' && type !== 'ESSAY') return;
    const current = content.questions[index]!;
    if (current.type === type) return;
    const versions = questionVersions.current.get(current.id) ?? {};
    versions[current.type] = current;
    questionVersions.current.set(current.id, versions);
    const next =
      versions[type] ??
      (type === 'CHOICE'
        ? {
            id: current.id,
            type,
            titleAr: '',
            titleEn: '',
            choices: [
              { id: 'a', textAr: '', textEn: '' },
              { id: 'b', textAr: '', textEn: '' },
            ],
            correctChoiceId: '',
          }
        : type === 'ESSAY'
          ? {
              id: current.id,
              type,
              titleAr: '',
              titleEn: '',
            }
          : newQuestion(type, content.ide ?? 'javascript'));
    updateQuestion(index, {
      ...next,
      id: current.id,
      titleAr: current.titleAr,
      titleEn: current.titleEn,
    });
  }

  async function save(): Promise<void> {
    if (busy || !editor.current) return;
    const invalid = inspectEditor(editor.current, ar);
    setIssues(invalid);
    setErrorOccurrence((n) => n + 1);
    if (invalid.length) {
      setError('');
      const questionIndex = Number(
        invalid[0]!.control
          .closest('[data-admin-question]')
          ?.getAttribute('data-admin-question'),
      );
      if (questionIndex) setActiveQuestion(content.questions[questionIndex - 1]!.id);
      requestAnimationFrame(() => focusIssue(invalid[0]!.control));
      return;
    }
    const submitted = snapshot;
    setBusy(true);
    setError('');
    try {
      const result = await assessmentApi<Entry>(
        editing
          ? `/admin/assessments/${editing}`
          : `/admin/assessments/lessons/${lessonId}`,
        editing ? 'PUT' : 'POST',
        { kind, required: required === 'true', content },
      );
      setBaseline(submitted);
      setSaved(true);
      setRawEdited(false);
      if (latestSnapshot.current === submitted) setEditing(false);
      else if (!editing) setEditing(result.id);
      await reload().catch(() =>
        setError(
          label(
            'المسودة اتحفظت، بس ما قدرناش نحدّث القائمة دلوقتي. اعمل تحديث للصفحة.',
            'Draft saved, but the list could not refresh. Reopen the page to refresh it.',
          ),
        ),
      );
    } catch (e) {
      setError(`${label('حفظ المسودة', 'Save draft')}: ${errorLabel(e, ar)}`);
    } finally {
      setBusy(false);
    }
  }

  async function importJsonFile(file: File): Promise<void> {
    if (busy) return;
    if (file.size > 256 * 1024) {
      setErrorOccurrence((n) => n + 1);
      setError(
        label(
          'حجم ملف JSON كبير جدًا (الحد الأقصى 256 كيلوبايت).',
          'JSON file is too large (maximum 256 KB).',
        ),
      );
      return;
    }
    setBusy(true);
    setError('');
    setSaved(false);
    setTransitionFeedback(null);
    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        setErrorOccurrence((n) => n + 1);
        setError(
          label(
            'ملف JSON غير صالح. تأكد من تنسيق الملف وحاول مرة تانية.',
            'Invalid JSON file. Check the file syntax and try again.',
          ),
        );
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setErrorOccurrence((n) => n + 1);
        setError(
          label(
            'يجب أن يحتوي الملف على كائن JSON واحد للأسئلة.',
            'The file must contain a single JSON object.',
          ),
        );
        return;
      }
      const created = await assessmentApi<Entry>(
        `/admin/assessments/lessons/${lessonId}/import-json`,
        'POST',
        parsed as Record<string, unknown>,
      );
      setList((current) => [...current, created]);
      const count = created.content.questions.length;
      const title = ar ? created.content.titleAr : created.content.titleEn;
      const message = label(
        `تم استيراد «${title}» (${count} سؤال) كمسودة. راجعه ثم اضغط «نشر».`,
        `Imported "${title}" (${count} questions) as a draft. Review and click Publish.`,
      );
      setTransitionFeedback({ id: created.id, message, kind: 'success' });
      success(message);
      await reload().catch(() => undefined);
    } catch (e) {
      setErrorOccurrence((n) => n + 1);
      const serverMsg =
        e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message
          ? e.message
          : '';
      setError(
        `${label('استيراد JSON', 'JSON import')}: ${errorLabel(e, ar)}${serverMsg ? ` (${serverMsg})` : ''}`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function transition(id: string, action: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved(false);
    setTransitionFeedback(null);
    try {
      const result = await assessmentApi<Entry>(`/admin/assessments/${id}/${action}`, 'POST', {});
      const message =
        action === 'publish'
          ? label(
              `تم نشر النسخة ${result.version} بنجاح.`,
              `Revision ${result.version} published successfully.`,
            )
          : label('تمت أرشفة التقييم.', 'Assessment archived.');
      // The mutation response is authoritative even if the subsequent list fetch fails.
      setList((current) => current.map((entry) => (entry.id === id ? result : entry)));
      if (action === 'publish') {
        setPublishedSnapshots((current) => ({ ...current, [id]: revisionSnapshot(result) }));
      }
      setTransitionFeedback({ id, message, kind: 'success' });
      success(message);
      await reload().catch(() =>
        setTransitionFeedback({
          id,
          kind: 'success',
          message: `${message} ${label(
            'ما قدرناش نحدّث القائمة؛ اقفلها وافتحها تاني.',
            'The list could not refresh; reopen it to refresh.',
          )} `,
        }),
      );
    } catch (e) {
      const message = errorLabel(e, ar);
      setErrorOccurrence((n) => n + 1);
      setError(message);
      setTransitionFeedback({ id, message, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const input = (
    name: string,
    value: string,
    onChange: (v: string) => void,
    dir?: 'rtl' | 'ltr',
    maxLength = 2000,
  ) => (
    <label className="block text-start">
      <span className="text-sm font-semibold text-ink">{name}</span>
      <input
        required
        maxLength={maxLength}
        dir={dir}
        className={`${textInputClassName(false)} mt-1.5`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );

  return (
    <section
      data-testid={`assessment-admin-${lessonId}`}
      className="mt-4 border-t border-border pt-4"
    >
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          if (open) {
            void closeEditor().then((ok) => {
              if (ok) setOpen(false);
            });
            return;
          }
          setOpen(true);
        }}
      >
        {label('الواجبات والاختبارات', 'Assignments and quizzes')}
      </Button>
      {open ? (
        <div className="mt-4 space-y-4">
          {codingEnabled ? (
            <ModeTabs
              value={mode}
              onChange={(next) => {
                void closeEditor().then((ok) => {
                  if (ok) {
                    setMode(next);
                    setReview(null);
                  }
                });
              }}
              label={label('نوع المحرر', 'IDE type')}
            />
          ) : (
            <Notice kind="info">
              {label(
                'اختبارات البرمجة متوقفة مؤقتًا حاليًا. أسئلة الاختيار من متعدد والواجبات المقالية (كتابة أو صورة الحل) شغّالة، وكل الشغل القديم محفوظ.',
                'Coding assessments are temporarily disabled. Multiple-choice and essay/photo assignments remain available; existing work is preserved.',
              )}
            </Notice>
          )}

          {error && editing === false ? (
            <Notice kind="error" key={errorOccurrence}>
              <p>{error}</p>
              {issues.length ? (
                <ul className="mt-2 space-y-2">
                  {issues.map((issue, index) => (
                    <li key={index}>
                      <button
                        type="button"
                        className="min-h-[44px] text-start underline"
                        onClick={() => focusIssue(issue.control)}
                      >
                        {issue.message}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Notice>
          ) : null}

          {saved ? (
            <Notice kind="success">
              {label('تم حفظ المسودة بنجاح.', 'Draft saved on the server.')}
            </Notice>
          ) : null}

          <PaginatedCollection
            id="assessment-list"
            resetKey={mode}
            disabled={busy}
            className="space-y-3"
          >
            {list
              .filter((a) =>
                codingEnabled
                  ? (a.content.ide ?? 'javascript') === mode
                  : a.content.questions.every((q) => q.type === 'CHOICE' || q.type === 'ESSAY'),
              )
              .map((a) => (
                <AssessmentListRow
                  key={a.id}
                  entry={a}
                  ar={ar}
                  busy={busy}
                  publishedSnapshot={publishedSnapshots[a.id]}
                  transitionFeedback={transitionFeedback}
                  onEdit={edit}
                  onTransition={(id, action) => void transition(id, action)}
                  onReview={(entry) => {
                    void closeEditor().then((ok) => {
                      if (ok) setReview(entry);
                    });
                  }}
                />
              ))}
          </PaginatedCollection>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="admin" size="sm" disabled={busy} onClick={() => void edit()}>
              <IconPlus size={16} />
              <span>{label('إضافة تقييم', 'Add assessment')}</span>
            </Button>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              data-testid={`assessment-json-input-${lessonId}`}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void importJsonFile(file);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              data-testid={`assessment-json-upload-${lessonId}`}
              onClick={() => jsonInputRef.current?.click()}
            >
              <IconUpload size={16} />
              <span>{label('رفع ملف JSON', 'Upload JSON')}</span>
            </Button>
          </div>

          {editing !== false ? (
            <div
              ref={editor}
              data-testid="assessment-editor"
              onInvalid={(event) => event.preventDefault()}
              onInput={(event) => {
                /* Native selects fire input before change: rerendering here restores the old controlled value. */
                if (
                  !(event.target instanceof HTMLSelectElement) &&
                  (event.target as HTMLElement).closest('[data-testid="typed-value"]')
                ) {
                  setRawEdited(true);
                }
              }}
              onChange={() => {
                clearFeedback();
                setSaved(false);
              }}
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
                    onClick={() => setLang(ar ? 'en' : 'ar')}
                    aria-label={ar ? 'Switch to English' : 'التبديل إلى العربية'}
                  >
                    {ar ? 'EN' : 'ع'}
                  </Button>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void closeEditor()}>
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

              <div className="grid gap-3.5 rounded-2xl border border-border bg-surface p-4 md:grid-cols-2">
                {input(
                  'العنوان بالعربية',
                  content.titleAr,
                  (v) => setContent({ ...content, titleAr: v }),
                  'rtl',
                  200,
                )}
                {input(
                  'Title in English',
                  content.titleEn,
                  (v) => setContent({ ...content, titleEn: v }),
                  'ltr',
                  200,
                )}
                <label className="block text-start">
                  <span className="text-sm font-semibold text-ink">
                    {label('التعليمات بالعربية', 'Arabic instructions')}
                  </span>
                  <textarea
                    required
                    maxLength={16000}
                    dir="rtl"
                    className={`${textInputClassName(false)} mt-1.5`}
                    value={content.instructionsAr}
                    onChange={(e) => setContent({ ...content, instructionsAr: e.target.value })}
                  />
                </label>
                <label className="block text-start">
                  <span className="text-sm font-semibold text-ink">English instructions</span>
                  <textarea
                    required
                    maxLength={16000}
                    dir="ltr"
                    className={`${textInputClassName(false)} mt-1.5`}
                    value={content.instructionsEn}
                    onChange={(e) => setContent({ ...content, instructionsEn: e.target.value })}
                  />
                </label>
                <label className="block text-start">
                  <span className="text-sm font-semibold text-ink">
                    {label('نوع التقييم', 'Assessment type')}
                  </span>
                  <FayqSelect
                    className="mt-1.5"
                    value={kind}
                    onChange={(val) => setKind(val)}
                    options={[
                      { value: 'ASSIGNMENT', label: label('واجب', 'Assignment') },
                      { value: 'QUIZ', label: label('اختبار', 'Quiz') },
                    ]}
                  />
                </label>
                <fieldset data-testid="assessment-requirement" className="min-w-0 space-y-2">
                  <legend className="text-sm font-semibold text-ink">
                    {label('هل التقييم ده مطلوب لفتح الدرس اللي بعده؟', 'Required to continue?')}
                  </legend>
                  {[
                    [
                      'true',
                      'مطلوب',
                      'Required',
                      'لازم الطالب ينجح فيه عشان يفتح الدرس اللي بعده.',
                      'Must be passed to unlock the next lesson.',
                    ],
                    [
                      'false',
                      'اختياري',
                      'Optional',
                      'الطالب يقدر يكمّل باقي الدروس من غير ما يجتازه.',
                      'Students can continue without passing it.',
                    ],
                  ].map(([value, titleAr, titleEn, helpAr, helpEn]) => (
                    <label
                      key={value}
                      className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-control border p-3 transition-colors ${
                        required === value
                          ? 'border-admin bg-admin-selected'
                          : 'border-border bg-field/60 hover:border-admin-border'
                      }`}
                    >
                      <input
                        type="radio"
                        required
                        name={`assessment-required-${requirementGroup}`}
                        value={value}
                        checked={required === value}
                        onChange={() => setRequired(value!)}
                        data-testid={`assessment-required-${value}`}
                        data-missing-message={label(
                          'اختار «مطلوب» أو «اختياري» الأول قبل ما تحفظ التقييم.',
                          'Choose Required or Optional before saving the assessment.',
                        )}
                        className="mt-1"
                      />
                      <span>
                        <strong className="text-ink">{label(titleAr!, titleEn!)}</strong>
                        <span className="block text-sm text-muted">
                          {label(helpAr!, helpEn!)}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </div>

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

              {content.questions.map((q, index) => {
                const isOpen = activeQuestion === q.id;
                return (
                  <details
                    key={q.id}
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
                        setActiveQuestion(isOpen ? null : q.id);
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
                            onChange={(val) => changeQuestionType(index, val as Question['type'])}
                            options={[
                              ...(codingEnabled
                                ? [
                                    {
                                      value: 'PROGRAM',
                                      label: label('مسألة مدخلات ومخرجات', 'Input/output problem'),
                                    },
                                  ]
                                : []),
                              ...(codingEnabled && content.ide !== 'python'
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
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            clearFeedback();
                            setSaved(false);
                            setContent((c) => ({
                              ...c,
                              questions: c.questions.filter((old) => old.id !== q.id),
                            }));
                            questionVersions.current.delete(q.id);
                            setActiveQuestion(
                              content.questions.find((old) => old.id !== q.id)?.id ?? null,
                            );
                          }}
                        >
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
                        {input(
                          'السؤال بالعربية',
                          q.titleAr,
                          (v) => updateQuestion(index, { ...q, titleAr: v }),
                          'rtl',
                        )}
                        {input(
                          'Question in English',
                          q.titleEn,
                          (v) => updateQuestion(index, { ...q, titleEn: v }),
                          'ltr',
                        )}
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
                                updateQuestion(index, {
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
                              mode={content.ide ?? 'javascript'}
                              value={q.program!}
                              onChange={(program) => updateQuestion(index, { ...q, program })}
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
                                mode={content.ide ?? 'javascript'}
                                value={q.starter!}
                                onChange={(starter) => updateQuestion(index, { ...q, starter })}
                              />
                            </Suspense>
                          </details>
                          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                            <input
                              type="checkbox"
                              checked={q.shareStarter === true}
                              onChange={(e) =>
                                updateQuestion(index, {
                                  ...q,
                                  shareStarter: e.target.checked,
                                })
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
                              mode={content.ide ?? 'javascript'}
                              checks={q.checks!}
                              onChange={(checks) => updateQuestion(index, { ...q, checks })}
                            />
                          ) : null}
                        </>
                      ) : (
                        <ChoiceOptionsEditor
                          question={q}
                          ar={ar}
                          onChange={(next) => updateQuestion(index, next)}
                        />
                      )}
                    </div>
                  </details>
                );
              })}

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
                  onClick={() => {
                    clearFeedback();
                    setSaved(false);
                    const next = codingEnabled
                      ? newQuestion(
                          content.ide === 'web' ? 'CODING' : 'PROGRAM',
                          content.ide ?? 'javascript',
                        )
                      : {
                          id: crypto.randomUUID(),
                          type: 'CHOICE' as const,
                          titleAr: '',
                          titleEn: '',
                          choices: [
                            { id: 'a', textAr: '', textEn: '' },
                            { id: 'b', textAr: '', textEn: '' },
                          ],
                          correctChoiceId: '',
                        };
                    setContent((c) => ({
                      ...c,
                      questions: [...c.questions, next],
                    }));
                    setActiveQuestion(next.id);
                  }}
                >
                  <IconPlus size={16} />
                  <span>{label('إضافة سؤال', 'Add question')}</span>
                </Button>
                <Button type="button" variant="admin" disabled={busy} onClick={() => void save()}>
                  <IconCheck size={16} />
                  <span>{label('حفظ مسودة', 'Save draft')}</span>
                </Button>
                <Button disabled={busy} variant="secondary" onClick={() => void closeEditor()}>
                  {label('إلغاء', 'Cancel')}
                </Button>
              </FormActions>
            </div>
          ) : null}

          {review ? (
            <AdminSubmissionReview
              key={`${review.id}-${initialSubmissionId ?? ''}`}
              assessmentId={review.id}
              title={ar ? review.content.titleAr : review.content.titleEn}
              initialSubmissionId={
                initialAssessmentId === review.id ? initialSubmissionId : undefined
              }
              onClose={() => setReview(null)}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
