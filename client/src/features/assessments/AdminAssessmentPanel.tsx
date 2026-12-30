import { useEffect, useId, useRef, useState } from 'react';
import { useLang } from '../../i18n';
import { useCodingIde } from '../../features';
import { PaginatedCollection } from '../../components/ui/Pagination';
import { Button } from '../../components/ui/Button';
import { IconPlus, IconUpload } from '../../components/ui/Icons';
import { Notice } from '../../components/ui/Notice';
import { assessmentApi, errorLabel } from './api';
import type { IDEMode } from '../ide/types';
import { ModeTabs } from '../ide/ModeTabs';
import { AdminSubmissionReview } from './AdminSubmissionReview';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
import { useFocusedWorkspace } from '../../components/ui/useFocusedWorkspace';
import { useSuccessFeedback } from '../../components/ui/ErrorFeedback';
import { focusIssue, inspectEditor, type EditorIssue } from './EditorFeedback';
import { AssessmentListRow } from './components/AssessmentListRow';
import { AssessmentEditorWorkspace } from './components/AssessmentEditorWorkspace';
import {
  emptyChoiceQuestion,
  importAssessmentJson,
  transitionAssessment,
} from './components/adminAssessmentHelpers';
import {
  newQuestion,
  type Content,
  type Entry,
  type Question,
  type TransitionFeedback,
} from './components/types';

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
      questions: [codingEnabled ? newQuestion(mode === 'web' ? 'CODING' : 'PROGRAM', mode) : emptyChoiceQuestion()],
    };
    const nextKind = entry?.kind ?? 'ASSIGNMENT';
    const nextRequired = entry ? String(entry.draftRequired ?? entry.required) : '';
    setEditing(entry?.id ?? null);
    setContent(nextContent);
    setKind(nextKind);
    setRequired(nextRequired);
    setReview(null);
    setBaseline(JSON.stringify({ content: nextContent, kind: nextKind, required: nextRequired }));
    setRawEdited(false);
    setSaved(false);
    clearFeedback();
    questionVersions.current.clear();
    setActiveQuestion(nextContent.questions[0]?.id ?? null);
  }

  function updateQuestion(index: number, q: Question): void {
    clearFeedback();
    setSaved(false);
    setContent((c) => ({ ...c, questions: c.questions.map((old, i) => (i === index ? q : old)) }));
  }

  function changeQuestionType(index: number, type: Question['type']): void {
    const isIdeType = type === 'CODING' || type === 'PROGRAM';
    if (!codingEnabled && isIdeType) return;
    const current = content.questions[index]!;
    if (current.type === type) return;
    const versions = questionVersions.current.get(current.id) ?? {};
    versions[current.type] = current;
    questionVersions.current.set(current.id, versions);
    let next: Question;
    if (versions[type]) {
      next = versions[type];
    } else if (type === 'CHOICE') {
      next = emptyChoiceQuestion();
    } else if (type === 'TRUE_FALSE') {
      next = { id: current.id, type, titleAr: '', titleEn: '', correctBool: true };
    } else if (type === 'MULTI_SELECT') {
      next = {
        id: current.id,
        type,
        titleAr: '',
        titleEn: '',
        choices: [
          { id: 'a', textAr: '', textEn: '' },
          { id: 'b', textAr: '', textEn: '' },
        ],
        correctChoiceIds: ['a'],
        partialCredit: true,
      };
    } else if (type === 'SHORT_ANSWER') {
      next = {
        id: current.id,
        type,
        titleAr: '',
        titleEn: '',
        acceptedAnswers: [''],
        caseSensitive: false,
        normalizeArabicDigits: true,
      };
    } else if (type === 'ORDERING') {
      next = {
        id: current.id,
        type,
        titleAr: '',
        titleEn: '',
        items: [
          { id: 'i1', textAr: '', textEn: '' },
          { id: 'i2', textAr: '', textEn: '' },
        ],
        correctOrder: ['i1', 'i2'],
        partialCredit: true,
      };
    } else if (type === 'MATCHING') {
      next = {
        id: current.id,
        type,
        titleAr: '',
        titleEn: '',
        pairs: [
          { id: 'p1', leftAr: '', leftEn: '', rightAr: '', rightEn: '' },
          { id: 'p2', leftAr: '', leftEn: '', rightAr: '', rightEn: '' },
        ],
        partialCredit: true,
      };
    } else if (type === 'ESSAY') {
      next = { id: current.id, type, titleAr: '', titleEn: '' };
    } else {
      next = newQuestion(type, content.ide ?? 'javascript');
    }
    updateQuestion(index, {
      ...next,
      id: current.id,
      titleAr: current.titleAr,
      titleEn: current.titleEn,
      ...(current.codeSnippet ? { codeSnippet: current.codeSnippet } : {}),
      ...(current.passageAr ? { passageAr: current.passageAr } : {}),
      ...(current.passageEn ? { passageEn: current.passageEn } : {}),
      ...(current.explanationAr ? { explanationAr: current.explanationAr } : {}),
      ...(current.explanationEn ? { explanationEn: current.explanationEn } : {}),
    });
  }

  async function save(): Promise<void> {
    if (busy || !editor.current) return;
    const invalid = inspectEditor(editor.current, ar);
    setIssues(invalid);
    setErrorOccurrence((n) => n + 1);
    if (invalid.length) {
      setError('');
      const questionIndex = Number(invalid[0]!.control.closest('[data-admin-question]')?.getAttribute('data-admin-question'));
      if (questionIndex) setActiveQuestion(content.questions[questionIndex - 1]!.id);
      requestAnimationFrame(() => focusIssue(invalid[0]!.control));
      return;
    }
    const submitted = snapshot;
    setBusy(true);
    setError('');
    try {
      const result = await assessmentApi<Entry>(
        editing ? `/admin/assessments/${editing}` : `/admin/assessments/lessons/${lessonId}`,
        editing ? 'PUT' : 'POST',
        { kind, required: required === 'true', content },
      );
      setBaseline(submitted);
      setSaved(true);
      setRawEdited(false);
      if (latestSnapshot.current === submitted) setEditing(false);
      else if (!editing) setEditing(result.id);
      await reload().catch(() =>
        setError(label('المسودة اتحفظت، بس ما قدرناش نحدّث القائمة دلوقتي. اعمل تحديث للصفحة.', 'Draft saved, but the list could not refresh. Reopen the page to refresh it.')),
      );
    } catch (e) {
      setError(`${label('حفظ المسودة', 'Save draft')}: ${errorLabel(e, ar)}`);
    } finally {
      setBusy(false);
    }
  }

  async function importJsonFile(file: File): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved(false);
    setTransitionFeedback(null);
    try {
      const outcome = await importAssessmentJson({ lessonId, file, ar, label });
      if ('error' in outcome) {
        setErrorOccurrence((n) => n + 1);
        setError(outcome.error);
        return;
      }
      setList((current) => [...current, outcome.created]);
      setTransitionFeedback({ id: outcome.created.id, message: outcome.message, kind: 'success' });
      success(outcome.message);
      await reload().catch(() => undefined);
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
      const { result, message, snapshot: pubSnap } = await transitionAssessment({ id, action, label });
      setList((current) => current.map((entry) => (entry.id === id ? result : entry)));
      if (pubSnap) setPublishedSnapshots((current) => ({ ...current, [id]: pubSnap }));
      setTransitionFeedback({ id, message, kind: 'success' });
      success(message);
      await reload().catch(() =>
        setTransitionFeedback({
          id,
          kind: 'success',
          message: `${message} ${label('ما قدرناش نحدّث القائمة؛ اقفلها وافتحها تاني.', 'The list could not refresh; reopen it to refresh.')} `,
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

  return (
    <section data-testid={`assessment-admin-${lessonId}`} className="mt-4 border-t border-border pt-4">
      <Button variant="secondary" size="sm" onClick={() => (open ? void closeEditor().then((ok) => { if (ok) setOpen(false); }) : setOpen(true))}>
        {label('الواجبات والاختبارات', 'Assignments and quizzes')}
      </Button>
      {open ? (
        <div className="mt-4 space-y-4">
          {codingEnabled ? (
            <ModeTabs value={mode} onChange={(next) => void closeEditor().then((ok) => { if (ok) { setMode(next); setReview(null); } })} label={label('نوع المحرر', 'IDE type')} />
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
                      <button type="button" className="min-h-[44px] text-start underline" onClick={() => focusIssue(issue.control)}>
                        {issue.message}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Notice>
          ) : null}
          {saved ? <Notice kind="success">{label('تم حفظ المسودة بنجاح.', 'Draft saved on the server.')}</Notice> : null}
          <PaginatedCollection id="assessment-list" resetKey={mode} disabled={busy} className="space-y-3">
            {list
              .filter((a) => (codingEnabled ? (a.content.ide ?? 'javascript') === mode : a.content.questions.every((q) => q.type === 'CHOICE' || q.type === 'ESSAY')))
              .map((a) => (
                <AssessmentListRow key={a.id} entry={a} ar={ar} busy={busy} publishedSnapshot={publishedSnapshots[a.id]} transitionFeedback={transitionFeedback} onEdit={edit} onTransition={(id, action) => void transition(id, action)} onReview={(entry) => void closeEditor().then((ok) => { if (ok) setReview(entry); })} />
              ))}
          </PaginatedCollection>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="admin" size="sm" disabled={busy} onClick={() => void edit()}>
              <IconPlus size={16} /><span>{label('إضافة تقييم', 'Add assessment')}</span>
            </Button>
            <input ref={jsonInputRef} type="file" accept=".json,application/json" className="sr-only" data-testid={`assessment-json-input-${lessonId}`} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importJsonFile(file); }} />
            <Button type="button" variant="secondary" size="sm" disabled={busy} data-testid={`assessment-json-upload-${lessonId}`} onClick={() => jsonInputRef.current?.click()}>
              <IconUpload size={16} /><span>{label('رفع ملف JSON', 'Upload JSON')}</span>
            </Button>
          </div>
          {editing !== false ? (
            <AssessmentEditorWorkspace
              editorRef={editor} ar={ar} codingEnabled={codingEnabled} busy={busy} dirty={dirty} editing={editing} error={error} errorOccurrence={errorOccurrence} issues={issues} content={content} kind={kind} required={required} requirementGroup={requirementGroup} activeQuestion={activeQuestion} label={label}
              onSetLang={setLang} onClose={() => void closeEditor()} onRawEdited={() => setRawEdited(true)} onClearFeedback={() => { clearFeedback(); setSaved(false); }}
              onContentChange={setContent} onKindChange={setKind} onRequiredChange={setRequired} onActiveQuestionChange={setActiveQuestion} onQuestionTypeChange={changeQuestionType} onUpdateQuestion={updateQuestion}
              onRemoveQuestion={(q) => { clearFeedback(); setSaved(false); setContent((c) => ({ ...c, questions: c.questions.filter((old) => old.id !== q.id) })); questionVersions.current.delete(q.id); setActiveQuestion(content.questions.find((old) => old.id !== q.id)?.id ?? null); }}
              onAddQuestion={() => { clearFeedback(); setSaved(false); const next = codingEnabled ? newQuestion(content.ide === 'web' ? 'CODING' : 'PROGRAM', content.ide ?? 'javascript') : emptyChoiceQuestion(); setContent((c) => ({ ...c, questions: [...c.questions, next] })); setActiveQuestion(next.id); }}
              onSave={() => void save()}
            />
          ) : null}
          {review ? (
            <AdminSubmissionReview key={`${review.id}-${initialSubmissionId ?? ''}`} assessmentId={review.id} title={ar ? review.content.titleAr : review.content.titleEn} initialSubmissionId={initialAssessmentId === review.id ? initialSubmissionId : undefined} onClose={() => setReview(null)} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
