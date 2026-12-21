import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLang } from '../../i18n';
import { Pagination, type PageInfo } from '../../components/ui/Pagination';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { FormActions } from '../../components/ui/FormActions';
import { Notice, Loading } from '../../components/ui/Notice';
import { AnimatedCheck } from '../../components/ui/ErrorFeedback';
import { scrollSmoothIfAllowed } from '../../utils/scroll';
import {
  IconAlert,
  IconArrowEnd,
  IconArrowStart,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconLock,
} from '../../components/ui/Icons';
import { assessmentApi, errorLabel } from './api';
import { modeName, type IDEMode, type SourceFiles } from '../ide/types';
import { useDraftSave } from './useDraftSave';
import { unansweredChoices, unansweredEssays } from './choiceValidation';
import { ApiError } from '../../auth';
import { textInputClassName } from '../../components/ui/Field';
import { compressPhotoIfNeeded } from '../../utils/compressImage';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
const WebIDE = lazy(() => import('../ide/WebIDE').then((m) => ({ default: m.WebIDE })));
interface EssayImageRef {
  storageKey: string;
  filename: string;
  mime: string;
  size: number;
}
interface Question {
  id: string;
  type: 'CODING' | 'CHOICE' | 'PROGRAM' | 'ESSAY';
  program?: {
    inputAr: string;
    inputEn: string;
    outputAr: string;
    outputEn: string;
    comparison: string;
    samples: Array<{ input: string; output: string }>;
  };
  titleAr: string;
  titleEn: string;
  starter?: SourceFiles;
  choices?: Array<{ id: string; textAr: string; textEn: string }>;
}
interface Answer {
  questionId: string;
  source?: SourceFiles;
  choiceId?: string;
  text?: string;
  image?: EssayImageRef;
}
interface Assessment {
  id: string;
  version: number;
  lessonId: string;
  courseId: string;
  required: boolean;
  passed: boolean;
  startedAt?: string | null;
  deadlineAt?: string | null;
  content: {
    ide?: IDEMode;
    titleAr: string;
    titleEn: string;
    instructionsAr: string;
    instructionsEn: string;
    timeLimitMinutes?: number;
    shuffleQuestions?: boolean;
    showExplanations?: boolean;
    questions: Question[];
  };
  draft: { revision: number; content: Answer[] } | null;
  latestSubmission?: (Result & { createdAt: string; answers?: Answer[] }) | null;
}
interface Result {
  id: string;
  state: string;
  result: {
    error?: string;
    feedback?: string;
    pendingReview?: boolean;
    scorePercent?: number;
    timedOut?: boolean;
    questions?: Array<{
      questionId: string;
      correct: boolean;
      checksPassed: number;
      checksTotal: number;
      explanationAr?: string;
      explanationEn?: string;
    }>;
  } | null;
}
function isQuestionAnswered(q: Question, a: Answer | undefined): boolean {
  if (q.type === 'ESSAY') return Boolean(a?.text?.trim() || a?.image);
  if (q.type === 'CODING' || q.type === 'PROGRAM') {
    return Boolean(
      a?.source &&
        (a.source.html?.trim() ||
          a.source.css?.trim() ||
          a.source.javascript?.trim() ||
          a.source.python?.trim()),
    );
  }
  return Boolean(a?.choiceId);
}
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      const idx = value.indexOf(',');
      resolve(idx >= 0 ? value.slice(idx + 1) : value);
    };
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}
function renderInlineCode(text: string, blockSnippets: boolean): JSX.Element {
  const rawParts = text.split(/(`[^`]+`)/g);
  const parts: Array<{ kind: 'text' | 'inline' | 'block'; value: string }> = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const code = part.slice(1, -1);
      const isSnippet = blockSnippets && code.length > 14 && code.includes(' ');
      if (isSnippet) {
        const next = rawParts[i + 1];
        if (next && /^[؟?.!]+$/.test(next.trim()) && parts.length > 0 && parts[parts.length - 1].kind === 'text') {
          parts[parts.length - 1].value = `${parts[parts.length - 1].value.trimEnd()}${next.trim()}`;
          i++;
        }
        parts.push({ kind: 'block', value: code });
      } else {
        parts.push({ kind: 'inline', value: code });
      }
    } else {
      parts.push({ kind: 'text', value: part });
    }
  }
  return (
    <>
      {parts.map((part, i) =>
        part.kind === 'block' ? (
          <code
            key={i}
            dir="ltr"
            className="my-1.5 block w-fit max-w-full overflow-x-auto rounded-control border border-border/70 bg-field px-2.5 py-1 font-mono text-[0.88em] text-primary-strong"
          >
            {part.value}
          </code>
        ) : part.kind === 'inline' ? (
          <bdi
            key={i}
            dir="ltr"
            className="mx-1 inline-block rounded bg-field px-1.5 py-0.5 font-mono text-[0.9em] text-primary-strong"
          >
            <code>{part.value}</code>
          </bdi>
        ) : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </>
  );
}
export function AssessmentPage({ id }: { id: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});
  const [loadAccessCode, setLoadAccessCode] = useState<string | null>(null);
  const [unanswered, setUnanswered] = useState<string[]>([]);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [viewAllQuestions, setViewAllQuestions] = useState(false);
  const questionRefs = useRef(new Map<string, HTMLElement>());
  const [dirty, setDirty] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const revision = useRef(0);
  const [draftRetryToken, setDraftRetryToken] = useState(0);
  const saveStatus = useDraftSave({
    value: answers,
    dirty,
    enabled: !!assessment,
    endpoint: `/assessments/${id}/draft`,
    revision,
    extra: { version: assessment?.version },
    ar,
    clearDirty: () => setDirty(false),
    retryToken: draftRetryToken,
  });
  const [checking, setChecking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const submitKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const [uploadingQuestions, setUploadingQuestions] = useState<Set<string>>(() => new Set());
  const anyUploading = uploadingQuestions.size > 0;
  useUnsavedChanges(
    dirty || anyUploading,
    label(
      anyUploading
        ? 'جاري رفع صورة الحل الآن. هل تريد المغادرة قبل اكتمال الرفع؟'
        : 'لديك تغييرات لم تُحفظ بعد. هل تريد المغادرة قبل حفظ المسودة؟',
      anyUploading
        ? 'A solution photo is still uploading. Leave before the upload finishes?'
        : 'You have unsaved changes. Leave before your draft finishes saving?',
    ),
  );
  const mountedRef = useRef(true);
  useEffect(() => {
    const deadlineIso = assessment?.deadlineAt;
    if (!deadlineIso || assessment?.passed || result) {
      setRemainingSeconds(null);
      return;
    }
    const deadlineMs = new Date(deadlineIso).getTime();
    if (!Number.isFinite(deadlineMs)) {
      setRemainingSeconds(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(left);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [assessment?.deadlineAt, assessment?.passed, result]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const localPreviewsRef = useRef<Record<string, string>>({});
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});
  const pendingPreviewsRef = useRef<Record<string, string>>({});
  const [pendingSnapshot, setPendingSnapshot] = useState<{
    submissionId: string;
    answers: Answer[];
    previews: Record<string, string>;
  } | null>(null);
  const clearLocalPreviews = (): void => {
    for (const url of Object.values(localPreviewsRef.current)) URL.revokeObjectURL(url);
    localPreviewsRef.current = {};
    setLocalPreviews({});
  };
  const clearPendingSnapshot = (): void => {
    for (const url of Object.values(pendingPreviewsRef.current)) URL.revokeObjectURL(url);
    pendingPreviewsRef.current = {};
    setPendingSnapshot(null);
  };
  useEffect(() => () => {
    for (const url of Object.values(localPreviewsRef.current)) URL.revokeObjectURL(url);
    localPreviewsRef.current = {};
    for (const url of Object.values(pendingPreviewsRef.current)) URL.revokeObjectURL(url);
    pendingPreviewsRef.current = {};
  }, []);
  const resultRef = useRef<HTMLDivElement>(null);
  const [history, setHistory] = useState<Array<{ id: string; state: string; createdAt: string }>>(
    [],
  );
  const [historyPage, setHistoryPage] = useState(1),
    [historySize, setHistorySize] = useState(10),
    [historyRetry, setHistoryRetry] = useState(0);
  const [historyPaging, setHistoryPaging] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [historyError, setHistoryError] = useState(false),
    [historyLoading, setHistoryLoading] = useState(false);
  // A saved pass is progression evidence, not a reconstructed grading result.
  const persistedPass = assessment?.passed === true && !result && !checking;
  useEffect(() => {
    if ((!persistedPass && !result) || !assessment) return;
    resultRef.current?.focus({ preventScroll: true });
    scrollSmoothIfAllowed(resultRef.current, { block: 'center' });
  }, [persistedPass, result?.id, result?.state, assessment?.courseId, assessment?.lessonId, lang]);
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (!historyOpen) return;
    let live = true;
    setHistoryLoading(true);
    setHistoryError(false);
    void assessmentApi<{ submissions: typeof history; pagination: PageInfo }>(
      `/assessments/${id}/history?page=${historyPage}&pageSize=${historySize}`,
    )
      .then((data) => {
        if (!live) return;
        setHistory(data.submissions);
        setHistoryPaging(data.pagination);
        setHistoryPage(data.pagination.page);
        const pending =
          historyPage === 1
            ? data.submissions.find((s) => s.state === 'PENDING' || s.state === 'RUNNING')
            : undefined;
        if (pending) setChecking((current) => current ?? pending.id);
      })
      .catch(() => {
        if (live) setHistoryError(true);
      })
      .finally(() => {
        if (live) setHistoryLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id, historyOpen, historyPage, historySize, historyRetry]);
  useEffect(() => {
    let active = true;
    setAssessment(null);
    setAnswers([]);
    clearLocalPreviews();
    clearPendingSnapshot();
    setHistoryPage(1);
    setDirty(false);
    setResult(null);
    setChecking(null);
    setError('');
    setUnanswered([]);
    setActiveQuestionIndex(0);
    setViewAllQuestions(false);
    setLoadAccessCode(null);
    void assessmentApi<Assessment>(`/assessments/${id}`)
      .then((data) => {
        if (!active) return;
        setAssessment(data);
        revision.current = data.draft?.revision ?? 0;
        setAnswers(
          data.content.questions.map((q) => {
            const saved = data.draft?.content.find((a) => a.questionId === q.id);
            const fallback = data.latestSubmission?.answers?.find((a) => a.questionId === q.id);
            if (q.type === 'ESSAY') {
              return {
                questionId: q.id,
                text: saved?.text ?? fallback?.text ?? '',
                ...(saved?.image ? { image: saved.image } : {}),
              };
            }
            return q.type !== 'CHOICE'
              ? { questionId: q.id, source: saved?.source ?? fallback?.source ?? q.starter! }
              : { questionId: q.id, choiceId: saved?.choiceId ?? fallback?.choiceId ?? '' };
          }),
        );
      })
      .catch((e) => {
        if (active) {
          setError(errorLabel(e, ar));
          setLoadAccessCode(e instanceof ApiError ? e.code : null);
        }
      });
    return () => {
      active = false;
    };
  }, [id]);
  useEffect(() => {
    if (!checking) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let inFlight = false;
    const poll = async (): Promise<void> => {
      if (inFlight || !active) return;
      inFlight = true;
      clearTimeout(timer);
      try {
        const response = await assessmentApi<Result>(`/assessments/submissions/${checking}`);
        if (!active) return;
        if (!['PENDING', 'RUNNING'].includes(response.state)) {
          setResult(response);
          setChecking(null);
          setHistoryPage(1);
          setHistoryRetry((v) => v + 1);
          if (response.state === 'CORRECT')
            setAssessment((old) => (old ? { ...old, passed: true } : old));
          return;
        }
      } catch (e) {
        if (active) setError(errorLabel(e, ar));
      }
      inFlight = false;
      if (active)
        timer = setTimeout(
          () => {
            void poll();
          },
          (++attempts < 5 ? 1500 + attempts * 700 : 30000) + Math.random() * 1000,
        );
    };
    const hint = (event: Event): void => {
      if ((event as CustomEvent<unknown>).detail === checking) void poll();
    };
    window.addEventListener('fayq-assessment-completed', hint);
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('fayq-assessment-completed', hint);
    };
  }, [checking, ar]);
  function change(questionId: string, patch: Partial<Answer>): void {
    setAnswers((old) => old.map((a) => (a.questionId === questionId ? { ...a, ...patch } : a)));
    if (patch.choiceId || patch.text?.trim() || patch.image) {
      setUnanswered((old) => old.filter((idItem) => idItem !== questionId));
    }
    setDirty(true);
  }
  async function uploadPhoto(questionId: string, rawFile: File): Promise<void> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(rawFile.type)) {
      setUploadErrors((prev) => ({
        ...prev,
        [questionId]: label(
          'الصيغة غير مدعومة. ارفع صورة JPG أو PNG أو WebP فقط.',
          'Unsupported format. Please upload a JPG, PNG, or WebP image.',
        ),
      }));
      return;
    }
    setUploadingQuestions((prev) => {
      const next = new Set(prev);
      next.add(questionId);
      return next;
    });
    setUploadErrors((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    try {
      const file = await compressPhotoIfNeeded(rawFile, {
        format: 'webp',
        maxDimension: 1600,
        maxBytes: 400_000,
        quality: 0.82,
      });
      if (file.size > 5 * 1024 * 1024) {
        setUploadErrors((prev) => ({
          ...prev,
          [questionId]: label(
            'حجم الصورة أكبر من 5 ميجا. يرجى اختيار صورة أصغر والمحاولة مرة أخرى.',
            'Image exceeds 5 MiB. Choose a smaller photo and retry.',
          ),
        }));
        return;
      }
      const base64 = await fileToBase64(file);
      const uploaded = await assessmentApi<EssayImageRef>(
        `/assessments/${id}/essay-image`,
        'POST',
        { questionId, filename: file.name, mime: file.type, base64 },
      );
      if (!mountedRef.current) return;
      const previewUrl = URL.createObjectURL(file);
      if (localPreviewsRef.current[questionId]) URL.revokeObjectURL(localPreviewsRef.current[questionId]);
      localPreviewsRef.current = { ...localPreviewsRef.current, [questionId]: previewUrl };
      setLocalPreviews(localPreviewsRef.current);
      change(questionId, { image: uploaded });
    } catch (e) {
      if (mountedRef.current) {
        setUploadErrors((prev) => ({ ...prev, [questionId]: errorLabel(e, ar) }));
      }
    } finally {
      if (mountedRef.current) {
        setUploadingQuestions((prev) => {
          if (!prev.has(questionId)) return prev;
          const next = new Set(prev);
          next.delete(questionId);
          return next;
        });
      }
    }
  }
  async function submit(): Promise<void> {
    if (!assessment || submittingRef.current || busy || anyUploading || checking || result?.state === 'CORRECT') return;
    const missingChoices = unansweredChoices(assessment.content.questions, answers);
    const missingEssays = unansweredEssays(assessment.content.questions, answers);
    const missing = [...missingChoices, ...missingEssays];
    setUnanswered(missing);
    if (missing.length) {
      const index = assessment.content.questions.findIndex((question) => question.id === missing[0]);
      const isEssay = assessment.content.questions[index]?.type === 'ESSAY';
      setError(
        isEssay
          ? label(
              `اكتب إجابة أو ارفع صورة الحل للسؤال ${index + 1} قبل الإرسال.`,
              `Write an answer or upload a photo for question ${index + 1} before submitting.`,
            )
          : label(
              `اختر إجابة للسؤال ${index + 1} قبل إرسال الحل.`,
              `Choose an answer for question ${index + 1} before submitting.`,
            ),
      );
      if (index >= 0) setActiveQuestionIndex(index);
      requestAnimationFrame(() => {
        const first = questionRefs.current.get(missing[0]);
        first?.focus({ preventScroll: true });
        scrollSmoothIfAllowed(first, { block: 'center' });
      });
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const submittedAnswers = answers;
      const signature = JSON.stringify({ v: assessment.version, a: submittedAnswers });
      if (!submitKeyRef.current || submitKeyRef.current.signature !== signature) {
        submitKeyRef.current = { signature, key: crypto.randomUUID() };
      }
      const response = await assessmentApi<{ id: string; state?: string; result?: Result['result'] }>(
        `/assessments/${id}/submit`,
        'POST',
        {
          version: assessment.version,
          answers: submittedAnswers,
          idempotencyKey: submitKeyRef.current.key,
        },
      );
      submitKeyRef.current = null;
      if (!mountedRef.current) return;
      if (response.state === 'PENDING_REVIEW') {
        setChecking(null);
        for (const url of Object.values(pendingPreviewsRef.current)) URL.revokeObjectURL(url);
        const transferredPreviews = { ...localPreviewsRef.current };
        pendingPreviewsRef.current = transferredPreviews;
        localPreviewsRef.current = {};
        setLocalPreviews({});
        setPendingSnapshot({
          submissionId: response.id,
          answers: submittedAnswers,
          previews: transferredPreviews,
        });
        setDirty(false);
        setAnswers((old) =>
          old.map((a) => {
            const q = assessment.content.questions.find((item) => item.id === a.questionId);
            if (q?.type !== 'ESSAY') return a;
            const { image: _committedImage, ...rest } = a;
            return { ...rest, text: a.text ?? '' };
          }),
        );
        const submissionResult: NonNullable<Result['result']> = response.result ?? { pendingReview: true };
        setResult({ id: response.id, state: 'PENDING_REVIEW', result: submissionResult });
        setAssessment((old) =>
          old
            ? {
                ...old,
                latestSubmission: {
                  id: response.id,
                  state: 'PENDING_REVIEW',
                  result: submissionResult,
                  answers: submittedAnswers,
                  createdAt: new Date().toISOString(),
                },
              }
            : old,
        );
        setHistoryPage(1);
        setHistoryRetry((v) => v + 1);
      } else {
        clearPendingSnapshot();
        setResult(null);
        setChecking(response.id);
      }
    } catch (e) {
      if (mountedRef.current) setError(errorLabel(e, ar));
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }
  function renderChoiceBreakdown(
    questionResults: NonNullable<Result['result']>['questions'],
    submittedAnswers: Answer[] | undefined,
  ) {
    if (!assessment || !questionResults?.length) return null;
    const choiceRows = questionResults.filter((qr) => {
      const q = assessment.content.questions.find((x) => x.id === qr.questionId);
      return q?.type === 'CHOICE';
    });
    if (!choiceRows.length) return null;
    const correctChoices = choiceRows.filter((qr) => qr.correct).length;
    return (
      <div className="rounded-control border border-current/25 bg-surface/90 p-3 text-ink">
        <p className="font-extrabold">
          {label(
            `نتيجة الأسئلة الموضوعية (اختر / صح وخطأ): ${correctChoices} من ${choiceRows.length} إجابة صحيحة`,
            `Objective questions (MCQ / True-False): ${correctChoices} of ${choiceRows.length} correct`,
          )}
        </p>
        <ul className="mt-2 space-y-1.5">
          {choiceRows.map((qr) => {
            const qIdx = assessment.content.questions.findIndex((x) => x.id === qr.questionId);
            const q = qIdx >= 0 ? assessment.content.questions[qIdx] : undefined;
            const chosenId = submittedAnswers?.find((a) => a.questionId === qr.questionId)?.choiceId;
            const chosenChoice = q?.choices?.find((c) => c.id === chosenId);
            return (
              <li
                key={qr.questionId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-field/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">
                    {qIdx >= 0 ? `${qIdx + 1}. ` : ''}
                    {q ? renderInlineCode(ar ? q.titleAr : q.titleEn, ar) : qr.questionId}
                  </p>
                  {chosenChoice ? (
                    <p className="mt-0.5 text-xs text-muted">
                      {label('إجابتك:', 'Your answer:')} {ar ? chosenChoice.textAr : chosenChoice.textEn}
                    </p>
                  ) : null}
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    qr.correct
                      ? 'border-success-fg/45 bg-success-bg text-success-fg'
                      : 'border-error-fg/45 bg-error-bg text-error-fg'
                  }`}
                >
                  {qr.correct ? <IconCheck size={12} /> : <IconAlert size={12} />}
                  <span>{qr.correct ? label('صحيح', 'Correct') : label('غير صحيح', 'Incorrect')}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  return (
    <Container id="main">
      <main className="py-6 md:py-8">
        {error ? <Notice kind="error">{error}</Notice> : null}
        {!assessment && (loadAccessCode === 'SUBSCRIPTION_EXPIRED' || loadAccessCode === 'SUBSCRIPTION_REQUIRED') ? (
          <a
            href="#/dashboard"
            className="mb-4 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
          >
            <span>{label('افتح دوراتي لتجديد الاشتراك', 'Open My learning to renew access')}</span>
            <IconArrowEnd size={16} />
          </a>
        ) : null}
        {!assessment ? (
          !error ? (
            <Loading text={label('جاري التحميل…', 'Loading…')} />
          ) : null
        ) : (
          <>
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

            {!result &&
            assessment.latestSubmission &&
            (assessment.latestSubmission.result?.feedback ||
              assessment.latestSubmission.state === 'PENDING_REVIEW' ||
              assessment.latestSubmission.state === 'INCORRECT') ? (
              <div
                data-testid="latest-teacher-feedback"
                className={`mb-5 rounded-2xl border p-4 sm:p-5 ${
                  assessment.latestSubmission.state === 'CORRECT'
                    ? 'border-success-fg/60 bg-success-bg text-success-fg'
                    : assessment.latestSubmission.state === 'INCORRECT'
                      ? 'border-error-fg/60 bg-error-bg text-error-fg'
                      : 'border-pending-fg/60 bg-pending-bg text-pending-fg'
                }`}
                role="status"
              >
                <p className="text-sm font-extrabold sm:text-base">
                  {assessment.latestSubmission.state === 'CORRECT'
                    ? label('آخر مراجعة للمدرس: تم قبول إجابتك بنجاح.', 'Latest teacher review: Your submission was approved.')
                    : assessment.latestSubmission.state === 'PENDING_REVIEW'
                      ? label('محاولتك الأخيرة قيد مراجعة المدرس حاليًا.', 'Your latest submission is still pending teacher review.')
                      : label('آخر مراجعة للمدرس: يرجى تعديل إجابتك وإعادة إرسالها.', 'Latest teacher review: Please revise your answer and resubmit.')}
                </p>
                {assessment.latestSubmission.state === 'CORRECT' ? (
                  <div className="mt-3">
                    <a
                      href={`#/learn/${encodeURIComponent(assessment.courseId)}?lesson=${encodeURIComponent(assessment.lessonId)}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                    >
                      <span>{label('متابعة الدرس', 'Continue to lesson')}</span>
                      <IconArrowEnd size={16} />
                    </a>
                  </div>
                ) : null}
                {assessment.latestSubmission.result?.feedback ? (
                  <p className="mt-2 whitespace-pre-wrap rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-medium">
                    <strong>{label('ملاحظة المدرس:', 'Teacher feedback:')}</strong>{' '}
                    {assessment.latestSubmission.result.feedback}
                  </p>
                ) : null}
                {(() => {
                  const subQuestions = assessment.latestSubmission?.result?.questions;
                  const choiceBlock = renderChoiceBreakdown(subQuestions, assessment.latestSubmission?.answers);
                  const essayCount = assessment.content.questions.filter((q) => q.type === 'ESSAY').length;
                  const showEssayPending = essayCount > 0 && assessment.latestSubmission?.state === 'PENDING_REVIEW';
                  if (!choiceBlock && !showEssayPending) return null;
                  if (assessment.latestSubmission?.state === 'CORRECT' && choiceBlock && !showEssayPending) {
                    const correctCount = (subQuestions ?? []).filter((qr) => qr.correct).length;
                    const totalChoice = (subQuestions ?? []).length;
                    return (
                      <details className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-sm text-ink">
                        <summary className="cursor-pointer font-extrabold text-ink">
                          {label(
                            `عرض تفاصيل النتيجة (${correctCount} من ${totalChoice} إجابة صحيحة)`,
                            `View result breakdown (${correctCount} of ${totalChoice} correct)`,
                          )}
                        </summary>
                        <div className="mt-2.5">{choiceBlock}</div>
                      </details>
                    );
                  }
                  return (
                    <div className="mt-3 space-y-2 text-sm">
                      {choiceBlock}
                      {showEssayPending ? (
                        <p className="rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-xs font-bold sm:text-sm">
                          {label(
                            `الأسئلة المقالية (${essayCount}): في انتظار تصحيح المدرس.`,
                            `Essay questions (${essayCount}): pending teacher review.`,
                          )}
                        </p>
                      ) : null}
                    </div>
                  );
                })()}
                {(() => {
                  const prevEssays = (assessment.latestSubmission.answers ?? []).filter(
                    (a) => Boolean(a.text?.trim() || a.image),
                  );
                  if (!prevEssays.length) return null;
                  return (
                    <details
                      className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-ink"
                      open={assessment.latestSubmission.state === 'INCORRECT'}
                    >
                      <summary className="cursor-pointer text-xs font-extrabold text-ink">
                        {label('إجابتك السابقة المُرسَلة', 'Your previous submitted answer')}
                      </summary>
                      <div className="mt-2.5 space-y-3">
                        {prevEssays.map((prev) => {
                          const qIdx = assessment.content.questions.findIndex(
                            (item) => item.id === prev.questionId,
                          );
                          return (
                            <div key={prev.questionId} className="space-y-2 text-sm">
                              {prevEssays.length > 1 && qIdx >= 0 ? (
                                <p className="text-xs font-bold text-muted">
                                  {label(`السؤال ${qIdx + 1}`, `Question ${qIdx + 1}`)}
                                </p>
                              ) : null}
                              {prev.text?.trim() ? (
                                <p className="whitespace-pre-wrap rounded-control border border-border bg-field px-3 py-2 text-sm text-ink">
                                  {prev.text}
                                </p>
                              ) : null}
                              {prev.image ? (
                                <div className="space-y-1">
                                  <p dir="ltr" className="font-mono text-xs text-muted">
                                    {prev.image.filename}
                                  </p>
                                  <img
                                    src={`/api/assessments/submissions/${encodeURIComponent(assessment.latestSubmission!.id)}/images/${encodeURIComponent(prev.questionId)}`}
                                    alt={label('صورة إجابتك السابقة', 'Your previously submitted photo')}
                                    className="max-h-64 w-auto rounded-control border border-border object-contain"
                                  />
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  );
                })()}
              </div>
            ) : null}

            {!assessment.passed && assessment.latestSubmission?.state !== 'CORRECT' ? (() => {
              const totalQ = assessment.content.questions.length;
              const clampedIdx = Math.min(activeQuestionIndex, Math.max(0, totalQ - 1));
              const currentQ = assessment.content.questions[clampedIdx];
              const showEssayHint =
                (viewAllQuestions && assessment.content.questions.some((q) => q.type === 'ESSAY')) ||
                (!viewAllQuestions && currentQ?.type === 'ESSAY');
              const showCodingHint =
                (viewAllQuestions && assessment.content.questions.some((q) => q.type === 'CODING' || q.type === 'PROGRAM')) ||
                (!viewAllQuestions && (currentQ?.type === 'CODING' || currentQ?.type === 'PROGRAM'));
              return (
                <div
                  role="status"
                  className="mb-4 flex items-start gap-2.5 rounded-card border border-info-fg/45 bg-info-bg/85 px-4 py-3 text-sm font-medium leading-relaxed text-ink"
                >
                  <span className="min-w-0 flex-1">
                    {showEssayHint
                      ? label(
                          'في الأسئلة المقالية يمكنك كتابة إجابتك بلوحة المفاتيح أو تصوير حلك وإرفاقه كصورة (JPG / PNG / WebP)، وسيراجع المدرس الإجابة ويمنحك النتيجة.',
                          'For essay questions, you can type your answer or upload a photo of your handwritten solution (JPG / PNG / WebP). Your teacher will review and grade it.',
                        )
                      : showCodingHint
                        ? label(
                            'زر «تشغيل» للتجربة فقط ولا يُحتسب في الدرجة، أما «إرسال الحل» فهو التسليم الرسمي. يمكنك إعادة المحاولة، واجتياز الاختبار المطلوب يفتح الدروس التالية.',
                            'Run is for experimenting and awards no grade. Submit is the official check. You can retry; passing a required assessment unlocks later lessons.',
                          )
                        : label(
                            'اختر إجابة لكل سؤال ثم أرسل الحل. يمكنك إعادة المحاولة، واجتياز الاختبار المطلوب يفتح الدروس التالية.',
                            'Select an answer for each question, then submit. You can retry; passing a required quiz unlocks later lessons.',
                          )}
                  </span>
                </div>
              );
            })() : null}

            {(() => {
              const totalQ = assessment.content.questions.length;
              const clampedIndex = Math.min(activeQuestionIndex, Math.max(0, totalQ - 1));
              const answeredCount = assessment.content.questions.filter((q) =>
                isQuestionAnswered(q, answers.find((item) => item.questionId === q.id)),
              ).length;
              const saveFailed = saveStatus.includes('فشل') || saveStatus.toLowerCase().includes('fail') || saveStatus.toLowerCase().includes('error');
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
                      <div className="flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 md:w-auto md:flex-wrap md:overflow-visible md:pb-0" role="navigation" aria-label={label('التنقل بين الأسئلة', 'Question navigator')}>
                        {assessment.content.questions.map((q, idx) => {
                          const a = answers.find((item) => item.questionId === q.id);
                          const done = isQuestionAnswered(q, a);
                          const isCurrent = !viewAllQuestions && idx === clampedIndex;
                          const isMissing = unanswered.includes(q.id);
                          return (
                            <button
                              key={q.id}
                              type="button"
                              aria-current={isCurrent ? 'step' : undefined}
                              aria-label={label(`الانتقال للسؤال ${idx + 1}`, `Jump to question ${idx + 1}`)}
                              onClick={() => {
                                setActiveQuestionIndex(idx);
                                if (viewAllQuestions) {
                                  scrollSmoothIfAllowed(questionRefs.current.get(q.id), { block: 'center' });
                                }
                              }}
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
                          onClick={() => setViewAllQuestions((prev) => !prev)}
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
                          onClick={() => {
                            setDirty(true);
                            setDraftRetryToken((n) => n + 1);
                          }}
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
            })()}

            {(() => {
              const totalQ = assessment.content.questions.length;
              const clampedIndex = Math.min(activeQuestionIndex, Math.max(0, totalQ - 1));
              const visibleQuestions =
                viewAllQuestions || totalQ <= 1
                  ? assessment.content.questions.map((q, questionIndex) => ({ q, questionIndex }))
                  : [{ q: assessment.content.questions[clampedIndex], questionIndex: clampedIndex }];
              return visibleQuestions;
            })().map(({ q, questionIndex }) => {
              const answer = answers.find((a) => a.questionId === q.id);
              const isUnanswered = unanswered.includes(q.id);
              return (
                <section
                  key={q.id}
                  className="mb-6 rounded-2xl border border-border bg-surface p-5 focus:outline-none sm:p-6"
                  tabIndex={-1}
                  ref={(element) => {
                    if (element) questionRefs.current.set(q.id, element);
                    else questionRefs.current.delete(q.id);
                  }}
                >
                  <div className="mb-3.5 flex flex-wrap items-start justify-between gap-3">
                    <h2 className="text-lg font-extrabold leading-snug text-ink sm:text-xl">
                      {renderInlineCode(ar ? q.titleAr : q.titleEn, ar)}
                    </h2>
                    <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-extrabold tabular-nums text-primary-strong">
                      {label(
                        `السؤال ${questionIndex + 1} من ${assessment.content.questions.length}`,
                        `Question ${questionIndex + 1} of ${assessment.content.questions.length}`,
                      )}
                    </span>
                  </div>

                  {q.type === 'PROGRAM' && q.program ? (
                    <div className="mb-4 space-y-3" data-testid="program-instructions">
                      {assessment.content.ide === 'python' ? (
                        <p className="text-sm text-muted">
                          {label(
                            'اقرا المدخلات بـ input() واطبع الناتج بـ print(). ما تطبعش أي كلام أو رسائل زيادة.',
                            'Read with input() and print with print(). Do not print extra prompts.',
                          )}
                        </p>
                      ) : (
                        <p className="text-sm text-muted">
                          {label(
                            'اقرا سطور المدخلات بـ readline() واطبع الإجابة بس بـ console.log(). التشغيل بيجرّب على المدخل اللي قصادك، والإرسال بيتراجع باختبارات خاصة.',
                            'Read input lines with readline() and print only the answer using console.log(). Run uses local input; Submit checks private tests.',
                          )}
                        </p>
                      )}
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
                      {q.program.comparison === 'json' && assessment.content.ide !== 'python' ? (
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
                          onChange={(e) => change(q.id, { text: e.target.value })}
                          placeholder={label(
                            'اكتب خطوات الحل أو الإجابة هنا…',
                            'Write your steps or answer here…',
                          )}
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
                              {label(
                                'صيغ مدعومة: JPG، PNG، WebP — بحد أقصى 5 ميجا.',
                                'Supported: JPG, PNG, WebP — up to 5 MiB.',
                              )}
                            </p>
                          </div>
                          <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-control border border-primary-strong/50 bg-surface px-4 py-2 text-sm font-bold text-primary-strong transition-colors hover:bg-interactive">
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="sr-only"
                              disabled={uploadingQuestions.has(q.id)}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) void uploadPhoto(q.id, file);
                              }}
                            />
                            <span>
                              {uploadingQuestions.has(q.id)
                                ? label('جاري رفع الصورة…', 'Uploading photo…')
                                : answer?.image
                                  ? label('تغيير الصورة', 'Replace photo')
                                  : label('اختار أو صوّر صورة الحل', 'Choose or capture photo')}
                            </span>
                          </label>
                        </div>

                        {uploadErrors[q.id] ? (
                          <p
                            role="alert"
                            className="mt-3 flex items-center gap-2 rounded-control border border-error-fg/50 bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg sm:text-sm"
                          >
                            <IconAlert size={15} className="shrink-0" />
                            <span>{uploadErrors[q.id]}</span>
                          </p>
                        ) : null}

                        {answer?.image ? (
                          <div className="mt-4 space-y-2 rounded-control border border-border bg-surface p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                              <span dir="ltr" className="min-w-0 break-all font-mono font-semibold text-ink">
                                {answer.image.filename} ({Math.max(1, Math.round(answer.image.size / 1024))} KB)
                              </span>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  if (localPreviewsRef.current[q.id]) URL.revokeObjectURL(localPreviewsRef.current[q.id]);
                                  const next = { ...localPreviewsRef.current };
                                  delete next[q.id];
                                  localPreviewsRef.current = next;
                                  setLocalPreviews(next);
                                  change(q.id, { image: undefined });
                                }}
                              >
                                {label('حذف الصورة', 'Remove photo')}
                              </Button>
                            </div>
                            <img
                              src={
                                localPreviews[q.id] ??
                                `/api/assessments/${encodeURIComponent(id)}/essay-image?key=${encodeURIComponent(answer.image.storageKey)}`
                              }
                              alt={label('صورة حل الطالب', 'Student solution photo')}
                              className="max-h-72 w-auto rounded-control border border-border object-contain"
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : q.type !== 'CHOICE' ? (
                    <Suspense
                      fallback={<Loading text={label('جاري تحميل المحرر…', 'Loading editor…')} />}
                    >
                      <WebIDE
                        mode={assessment.content.ide ?? 'javascript'}
                        assessmentId={id}
                        defaultInput={q.program?.samples[0]?.input ?? ''}
                        starter={q.starter!}
                        value={answer?.source ?? q.starter!}
                        onChange={(source) => change(q.id, { source })}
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
                              onChange={() => change(q.id, { choiceId: c.id })}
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
            })}

            {!viewAllQuestions && assessment.content.questions.length > 1 ? (() => {
              const totalQ = assessment.content.questions.length;
              const clampedIndex = Math.min(activeQuestionIndex, totalQ - 1);
              const currentQuestion = assessment.content.questions[clampedIndex];
              const currentAnswer = currentQuestion ? answers.find((item) => item.questionId === currentQuestion.id) : undefined;
              const currentAnswered = currentQuestion
                ? isQuestionAnswered(currentQuestion, currentAnswer)
                : false;
              return (
                <div
                  data-testid="assessment-stepper"
                  className="mb-4 flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center justify-between gap-2 sm:contents">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={clampedIndex === 0}
                      className="disabled:opacity-50"
                      onClick={() => setActiveQuestionIndex((i) => Math.max(0, i - 1))}
                    >
                      <IconArrowStart size={16} />
                      <span>{label('السؤال السابق', 'Previous')}</span>
                    </Button>
                    <span className="hidden text-xs font-extrabold tabular-nums text-ink/80 sm:inline sm:text-sm">
                      {label(`السؤال ${clampedIndex + 1} من ${totalQ}`, `Question ${clampedIndex + 1} of ${totalQ}`)}
                    </span>
                    {clampedIndex < totalQ - 1 ? (
                      <Button
                        type="button"
                        variant={!assessment.passed && currentAnswered ? 'primary' : 'secondary'}
                        onClick={() => setActiveQuestionIndex((i) => Math.min(totalQ - 1, i + 1))}
                      >
                        <span>{label('السؤال التالي', 'Next')}</span>
                        <IconArrowEnd size={16} />
                      </Button>
                    ) : (
                      <span className="text-xs font-bold text-primary-strong">
                        {label('آخر سؤال', 'Last question')}
                      </span>
                    )}
                  </div>
                  <span className="text-center text-xs font-extrabold tabular-nums text-ink/80 sm:hidden">
                    {label(`السؤال ${clampedIndex + 1} من ${totalQ}`, `Question ${clampedIndex + 1} of ${totalQ}`)}
                  </span>
                </div>
              );
            })() : null}

            {(() => {
              const totalAnswered = assessment.content.questions.filter((q) =>
                isQuestionAnswered(q, answers.find((item) => item.questionId === q.id)),
              ).length;
              const noAnswersYet = totalAnswered === 0;
              return (
                <div className="space-y-2 rounded-card border border-border bg-surface px-4 py-3">
                  {noAnswersYet ? (
                    <p className="text-xs font-semibold text-ink/80 sm:text-sm">
                      {label(
                        'أجب عن سؤال واحد على الأقل لتفعيل زر إرسال الحل.',
                        'Answer at least one question to enable submission.',
                      )}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {saveStatus ? (
                      <p className="inline-flex items-center gap-2 text-sm font-medium text-muted" aria-live="polite">
                        <IconClock size={15} className="shrink-0 text-primary-strong" />
                        <span>{saveStatus}</span>
                      </p>
                    ) : (
                      <span />
                    )}
                    <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                      <Button
                        data-testid="assessment-submit"
                        variant={assessment.passed ? 'secondary' : 'primary'}
                        className="w-full whitespace-nowrap disabled:!border-primary/45 disabled:!bg-primary/20 disabled:!text-ink/80 sm:w-auto"
                        disabled={busy || anyUploading || !!checking || result?.state === 'CORRECT' || noAnswersYet || remainingSeconds === 0}
                        disabledReason={
                          busy || anyUploading
                            ? undefined
                            : remainingSeconds === 0
                              ? label('انتهى الوقت المحدد للاختبار.', 'Time limit expired for this assessment.')
                              : noAnswersYet
                              ? label('أجب عن سؤال واحد على الأقل أولًا.', 'Answer at least one question first.')
                              : result?.state === 'CORRECT'
                                ? label('تم اجتياز الاختبار بنجاح.', 'Passed successfully.')
                                : {
                                    ar: 'جارٍ تصحيح إجابتك حاليًا. انتظر النتيجة قبل إرسال محاولة جديدة.',
                                    en: 'Your current submission is being graded. Wait for its result before submitting again.',
                                  }
                        }
                        onClick={() => void submit()}
                      >
                        {anyUploading
                          ? label('جاري رفع الصورة…', 'Uploading photo…')
                          : checking
                            ? label('جاري التصحيح…', 'Checking…')
                            : assessment.passed
                              ? label('إرسال محاولة جديدة', 'Submit new attempt')
                              : label('إرسال الحل', 'Submit answer')}
                      </Button>
                      <Button
                        variant="secondary"
                        data-testid="assessment-return-course"
                        className="w-full whitespace-nowrap sm:w-auto"
                        onClick={() => {
                          window.location.hash = `#/learn/${encodeURIComponent(assessment.courseId)}?lesson=${encodeURIComponent(assessment.lessonId)}`;
                        }}
                      >
                        <IconArrowStart size={16} />
                        <span>{label('العودة إلى الدورة', 'Return to course')}</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {result || (persistedPass && !(assessment.latestSubmission?.state === 'CORRECT' && assessment.latestSubmission?.result?.feedback)) ? (
              <div
                ref={resultRef}
                tabIndex={-1}
                data-testid="assessment-result"
                className={`mt-5 rounded-2xl border p-5 focus:outline-none ${
                  persistedPass || result?.state === 'CORRECT'
                    ? 'border-success-fg/70 bg-success-bg text-success-fg'
                    : result?.state === 'ERROR'
                      ? 'border-error-fg/70 bg-error-bg text-error-fg'
                      : 'border-pending-fg/70 bg-pending-bg text-pending-fg'
                }`}
                role="status"
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-current/35 bg-canvas/25"
                  >
                    {persistedPass || result?.state === 'CORRECT' ? (
                      <AnimatedCheck size={18} />
                    ) : (
                      <IconAlert size={18} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-extrabold leading-relaxed">
                      {persistedPass
                        ? label(
                            'لقد اجتزت هذا الاختبار مسبقًا. يمكنك متابعة الدرس أو إرسال محاولة جديدة للتدريب.',
                            'You previously passed this assessment. You can continue to the lesson, or submit another attempt for practice.',
                          )
                        : result?.state === 'CORRECT'
                          ? label('أحسنت! إجابتك صحيحة واجتزت الاختبار بنجاح.', 'Well done! You passed.')
                          : result?.state === 'PENDING_REVIEW'
                            ? label(
                                'تم إرسال إجابتك بنجاح — في انتظار مراجعة المدرس.',
                                'Your solution has been submitted — pending teacher review.',
                              )
                            : result?.state === 'ERROR'
                              ? label(
                                  'تعذّر تصحيح الإجابة حاليًا. يرجى المحاولة مرة أخرى.',
                                  'Checking failed. You can retry.',
                                )
                              : label(
                                  'الإجابة غير صحيحة بعد. راجع حلك وعدّله ثم حاول مرة أخرى.',
                                  'Not correct yet. Edit your answer and retry.',
                                )}
                    </p>
                    {result?.result?.feedback || (persistedPass && assessment.latestSubmission?.result?.feedback) ? (
                      <p className="mt-2 whitespace-pre-wrap rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-medium">
                        <strong>{label('ملاحظة المدرس:', 'Teacher feedback:')}</strong>{' '}
                        {result?.result?.feedback ?? assessment.latestSubmission?.result?.feedback}
                      </p>
                    ) : null}
                    {typeof result?.result?.scorePercent === 'number' ? (
                      <p className="mt-1.5 text-sm font-extrabold tabular-nums">
                        {label(
                          `النتيجة: ${result.result.scorePercent}%`,
                          `Score: ${result.result.scorePercent}%`,
                        )}
                      </p>
                    ) : null}
                    {(() => {
                      const qResults = result?.result?.questions ?? [];
                      const explanations = qResults.filter((qr) => (ar ? qr.explanationAr : qr.explanationEn));
                      const choiceBlock = renderChoiceBreakdown(qResults, assessment.latestSubmission?.answers ?? answers);
                      const otherRows = qResults.filter((qr) => {
                        const q = assessment.content.questions.find((x) => x.id === qr.questionId);
                        return q?.type !== 'CHOICE';
                      });
                      const essayCount = assessment.content.questions.filter((q) => q.type === 'ESSAY').length;
                      return (
                        <>
                          {choiceBlock ? <div className="mt-3 text-sm">{choiceBlock}</div> : null}
                          {explanations.length > 0 ? (
                            <div className="mt-3 space-y-2 text-sm">
                              <p className="text-xs font-extrabold">{label('شرح الإجابات:', 'Explanations:')}</p>
                              {explanations.map((qr) => {
                                const qMeta = assessment.content.questions.find((x) => x.id === qr.questionId);
                                const expText = ar ? qr.explanationAr : qr.explanationEn;
                                return (
                                  <div
                                    key={qr.questionId}
                                    className="rounded-control border border-current/25 bg-canvas/20 px-3 py-2"
                                  >
                                    <p className="text-xs font-bold">
                                      {ar ? qMeta?.titleAr : qMeta?.titleEn}
                                    </p>
                                    <p className="mt-1 text-xs leading-relaxed opacity-90">{expText}</p>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                          {essayCount > 0 && result?.state === 'PENDING_REVIEW' ? (
                            <p className="mt-2.5 rounded-control border border-current/25 bg-canvas/20 px-3 py-2 text-sm font-bold">
                              {label(
                                `الأسئلة المقالية (${essayCount}): في انتظار تصحيح المدرس.`,
                                `Essay questions (${essayCount}): pending teacher review.`,
                              )}
                            </p>
                          ) : null}
                          {result?.state === 'PENDING_REVIEW' &&
                          pendingSnapshot &&
                          pendingSnapshot.submissionId === result.id
                            ? (() => {
                                const submittedEssays = pendingSnapshot.answers.filter((a) => {
                                  const q = assessment.content.questions.find((item) => item.id === a.questionId);
                                  return q?.type === 'ESSAY' && Boolean(a.text?.trim() || a.image);
                                });
                                if (!submittedEssays.length) return null;
                                return (
                                  <details
                                    className="mt-3 rounded-control border border-current/25 bg-surface/90 p-3 text-ink"
                                    open
                                  >
                                    <summary className="cursor-pointer text-xs font-extrabold text-ink">
                                      {label('إجابتك المُرسَلة', 'Your submitted answer')}
                                    </summary>
                                    <div className="mt-2.5 space-y-3">
                                      {submittedEssays.map((prev) => {
                                        const qIdx = assessment.content.questions.findIndex(
                                          (item) => item.id === prev.questionId,
                                        );
                                        return (
                                          <div key={prev.questionId} className="space-y-2 text-sm">
                                            {submittedEssays.length > 1 && qIdx >= 0 ? (
                                              <p className="text-xs font-bold text-muted">
                                                {label(`السؤال ${qIdx + 1}`, `Question ${qIdx + 1}`)}
                                              </p>
                                            ) : null}
                                            {prev.text?.trim() ? (
                                              <p className="whitespace-pre-wrap rounded-control border border-border bg-field px-3 py-2 text-sm text-ink">
                                                {prev.text}
                                              </p>
                                            ) : null}
                                            {prev.image ? (
                                              <div className="space-y-1">
                                                <p dir="ltr" className="font-mono text-xs text-muted">
                                                  {prev.image.filename}
                                                </p>
                                                <img
                                                  src={
                                                    pendingSnapshot.previews[prev.questionId] ??
                                                    `/api/assessments/submissions/${encodeURIComponent(pendingSnapshot.submissionId)}/images/${encodeURIComponent(prev.questionId)}`
                                                  }
                                                  alt={label('صورة إجابتك المُرسَلة', 'Your submitted solution photo')}
                                                  className="max-h-64 w-auto rounded-control border border-border object-contain"
                                                />
                                              </div>
                                            ) : null}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </details>
                                );
                              })()
                            : null}
                          {otherRows.length > 0 ? (
                            <ul className="mt-3 space-y-1.5 text-sm">
                              {otherRows.map((q) => (
                                <li
                                  key={q.questionId}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-current/25 bg-canvas/20 px-3 py-2"
                                >
                                  <span className="inline-flex items-center gap-2 font-semibold">
                                    {q.correct ? <IconCheck size={15} /> : <IconAlert size={15} />}
                                    <span>
                                      {ar
                                        ? assessment.content.questions.find((x) => x.id === q.questionId)?.titleAr
                                        : assessment.content.questions.find((x) => x.id === q.questionId)?.titleEn}
                                    </span>
                                  </span>
                                  <span className="font-bold tabular-nums">
                                    {q.checksPassed}/{q.checksTotal} {label('اختبارات ناجحة', 'checks passed')}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                </div>
                {persistedPass || result?.state === 'CORRECT' || result?.state === 'PENDING_REVIEW' ? (
                  <FormActions>
                    <Button
                      data-testid="assessment-continue"
                      onClick={() => {
                        window.location.hash = `#/learn/${encodeURIComponent(assessment.courseId)}`;
                      }}
                    >
                      <span>
                        {result?.state === 'PENDING_REVIEW'
                          ? label('العودة للكورس', 'Return to course')
                          : label('كمّل الدرس', 'Continue to lesson')}
                      </span>
                      <IconArrowEnd size={16} />
                    </Button>
                  </FormActions>
                ) : null}
              </div>
            ) : null}

            <details
              className="group mt-6 rounded-card border border-border bg-surface p-4 sm:p-5"
              onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
            >
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-bold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
                <span>{label('سجل المحاولات', 'Submission history')}</span>
                <IconChevronDown
                  size={18}
                  className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
                />
              </summary>
              {history.length > 0 ? (() => {
                const passedCount = history.filter((h) => h.state === 'CORRECT').length;
                const ordered = history.slice().reverse();
                return (
                  <div
                    data-testid="assessment-progress-trend"
                    className="mt-3 rounded-control border border-border bg-field/50 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
                      <span className="text-ink">
                        {label(
                          `تطوّر المحاولات (${history.length} محاولة · ${passedCount} ناجحة)`,
                          `Attempt progression (${history.length} attempts · ${passedCount} passed)`,
                        )}
                      </span>
                      <span className="text-primary-strong">
                        {Math.round((passedCount / history.length) * 100)}%
                      </span>
                    </div>
                    <div className="flex items-end gap-1.5" aria-hidden="true">
                      {ordered.map((h, idx) => (
                        <div
                          key={h.id}
                          title={`#${idx + 1}: ${h.state}`}
                          className={`h-5 flex-1 rounded-sm transition-all ${
                            h.state === 'CORRECT'
                              ? 'bg-success-fg'
                              : h.state === 'PENDING_REVIEW'
                                ? 'bg-pending-fg'
                                : 'bg-error-fg/65'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })() : null}
              <ul className="mt-3 space-y-2 border-t border-border/70 pt-3">
                {history.map((h) => (
                  <li
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-field/60 px-3.5 py-2.5 text-sm"
                  >
                    <time dateTime={h.createdAt} className="font-medium text-muted tabular-nums">
                      {new Date(h.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}
                    </time>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                        h.state === 'CORRECT'
                          ? 'border-success-fg/45 bg-success-bg text-success-fg'
                          : h.state === 'PENDING_REVIEW' || ['PENDING', 'RUNNING'].includes(h.state)
                            ? 'border-pending-fg/45 bg-pending-bg text-pending-fg'
                            : 'border-error-fg/45 bg-error-bg text-error-fg'
                      }`}
                    >
                      {h.state === 'CORRECT' ? (
                        <IconCheck size={12} />
                      ) : h.state === 'PENDING_REVIEW' || ['PENDING', 'RUNNING'].includes(h.state) ? (
                        <IconClock size={12} />
                      ) : (
                        <IconAlert size={12} />
                      )}
                      <span>
                        {h.state === 'CORRECT'
                          ? label('حل صحيح', 'Correct')
                          : h.state === 'PENDING_REVIEW'
                            ? label('في انتظار مراجعة المدرس', 'Pending teacher review')
                            : h.state === 'INCORRECT'
                              ? label('حل غير صحيح', 'Incorrect')
                              : ['PENDING', 'RUNNING'].includes(h.state)
                                ? label('جاري التصحيح', 'Checking')
                                : label('فشل التصحيح', 'Checking failed')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {historyError ? (
                <div className="mt-3">
                  <Notice kind="error">
                    <p>{label('ما قدرناش نحمّل سجل المحاولات دلوقتي.', 'Could not load submission history.')}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-2"
                      onClick={() => setHistoryRetry((v) => v + 1)}
                    >
                      {label('إعادة المحاولة', 'Retry')}
                    </Button>
                  </Notice>
                </div>
              ) : null}
              <Pagination
                {...historyPaging}
                id="submission-history"
                disabled={historyLoading}
                onPage={setHistoryPage}
                onSize={(size) => {
                  setHistorySize(size);
                  setHistoryPage(1);
                }}
              />
            </details>
          </>
        )}
      </main>
    </Container>
  );
}
