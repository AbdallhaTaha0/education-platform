import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
import { textInputClassName } from '../../../components/ui/Field';
import { IconArrowEnd, IconArrowStart, IconCheck } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import {
  fetchExamAttempt,
  saveExamAttemptDraft,
  startExam,
  submitExamAttempt,
  uploadExamEssayPhoto,
} from '../api';
import { CodeBlockView } from '../components/CodeBlockView';
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconChevronDown,
  IconChevronUp,
  IconClock,
  IconFlag,
  IconFlagFilled,
  IconGripVertical,
  IconTrash,
  IconUpload,
  IconXCircle,
} from '../components/ExamIcons';
import {
  formatDurationSeconds,
  isExamAnswerProvided,
  type ExamAnswer,
  type ExamAttemptPayload,
  type PublicExamQuestion,
} from '../types';

const AR_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
const EN_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function questionTypeLabel(type: PublicExamQuestion['type'], ar: boolean): string {
  switch (type) {
    case 'SINGLE_CHOICE':
      return ar ? 'اختيار من متعدد' : 'Single choice';
    case 'MULTI_SELECT':
      return ar ? 'اختيار متعدد' : 'Multi-select';
    case 'TRUE_FALSE':
      return ar ? 'صح أم خطأ' : 'True / False';
    case 'SHORT_ANSWER':
      return ar ? 'إجابة قصيرة' : 'Short answer';
    case 'ORDERING':
      return ar ? 'ترتيب الخطوات' : 'Ordering';
    case 'MATCHING':
      return ar ? 'توصيل' : 'Matching';
    case 'ESSAY':
      return ar ? 'سؤال مقالي' : 'Essay';
  }
}

function readAttemptIdFromHash(): string {
  if (typeof window === 'undefined') return '';
  const qIdx = window.location.hash.indexOf('?');
  if (qIdx < 0) return '';
  return new URLSearchParams(window.location.hash.slice(qIdx)).get('attempt') ?? '';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = typeof reader.result === 'string' ? reader.result : '';
      resolve(s.includes(',') ? (s.split(',')[1] ?? '') : s);
    };
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

export function ExamTakePage({ examId }: { examId: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string) => (ar ? a : e);

  const [attempt, setAttempt] = useState<ExamAttemptPayload | null>(null);
  const [answers, setAnswers] = useState<ExamAnswer[]>([]);
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(() => new Set());
  const [activeIdx, setActiveIdx] = useState(0);
  const [viewAll, setViewAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingQ, setUploadingQ] = useState<string | null>(null);

  const tabSwitchRef = useRef(0);
  const dirtyRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const submittingRef = useRef(false);
  const autoRetryCountRef = useRef(0);
  const nextAutoRetryAtRef = useRef(0);
  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const clockOffsetRef = useRef(0);
  const answersRef = useRef<ExamAnswer[]>([]);
  answersRef.current = answers;

  useEffect(() => {
    let live = true;
    const init = async () => {
      setLoading(true);
      setError('');
      try {
        const existingId = readAttemptIdFromHash();
        const data = existingId
          ? await fetchExamAttempt(examId, existingId)
          : await startExam(examId);
        if (!live) return;
        if (data.state !== 'IN_PROGRESS') {
          window.location.hash = `#/exam/${encodeURIComponent(data.examSlug)}`;
          return;
        }
        clockOffsetRef.current = Date.parse(data.serverNow) - Date.now();
        tabSwitchRef.current = data.tabSwitchCount ?? 0;
        setAttempt(data);
        const initialized = data.content.questions.map((q) => {
          const saved = data.answers.find((a) => a.questionId === q.id);
          if (saved) return saved;
          if (q.type === 'ORDERING' && q.items) {
            return { questionId: q.id, orderedIds: q.items.map((it) => it.id) };
          }
          return { questionId: q.id };
        });
        setAnswers(initialized);
      } catch (e) {
        if (live) {
          setError(
            e instanceof ApiError
              ? e.message
              : label('تعذّر تحميل الامتحان. يرجى المحاولة مرة أخرى.', 'Could not load exam.'),
          );
        }
      } finally {
        if (live) setLoading(false);
      }
    };
    void init();
    return () => {
      live = false;
    };
  }, [examId]);

  // Focus trap, Escape handling, and focus restoration for submit confirmation dialog.
  useModalKeyboard(
    confirmOpen,
    () => {
      if (!submittingRef.current) setConfirmOpen(false);
    },
    confirmDialogRef,
  );

  // Keyboard shortcuts when not typing in a field (RTL-aware arrows, F to flag, 1-8 for single choice).
  useEffect(() => {
    if (!attempt || attempt.state !== 'IN_PROGRESS' || confirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const qList = attempt.content.questions;
      const q = qList[activeIdx];
      if (!q) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const goNext = ar ? e.key === 'ArrowLeft' : e.key === 'ArrowRight';
        setViewAll(false);
        setActiveIdx((prev) =>
          goNext ? Math.min(qList.length - 1, prev + 1) : Math.max(0, prev - 1),
        );
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFlag(q.id);
      } else if (q.type === 'SINGLE_CHOICE' && /^[1-8]$/.test(e.key)) {
        const ch = q.choices?.[Number(e.key) - 1];
        if (ch) {
          e.preventDefault();
          updateAnswer(q.id, { choiceId: ch.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attempt, activeIdx, ar, confirmOpen]);

  // Gentle tab-switch tracking (never kicks student out).
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && attempt?.state === 'IN_PROGRESS') {
        tabSwitchRef.current += 1;
        dirtyRef.current = true;
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [attempt?.state]);

  // Debounced draft autosave
  useEffect(() => {
    if (!attempt || attempt.state !== 'IN_PROGRESS') return;
    if (!dirtyRef.current) return;
    const timer = setTimeout(() => {
      setSaveState('saving');
      void saveExamAttemptDraft(examId, attempt.id, answersRef.current, tabSwitchRef.current)
        .then(() => {
          dirtyRef.current = false;
          setSaveState('saved');
        })
        .catch(() => {
          setSaveState('error');
        });
    }, 1800);
    return () => clearTimeout(timer);
  }, [answers, attempt, examId]);

  // Server-synced countdown & auto-submit at 00:00
  useEffect(() => {
    if (!attempt || attempt.state !== 'IN_PROGRESS') return;
    autoSubmittedRef.current = false;
    autoRetryCountRef.current = 0;
    nextAutoRetryAtRef.current = 0;
    const deadlineMs = Date.parse(attempt.effectiveDeadlineAt);
    const tick = () => {
      const rem = Math.max(0, Math.floor((deadlineMs - (Date.now() + clockOffsetRef.current)) / 1000));
      setRemainingSeconds(rem);
      if (rem === 0 && !autoSubmittedRef.current && Date.now() >= nextAutoRetryAtRef.current) {
        autoSubmittedRef.current = true;
        void doSubmit(true);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [attempt?.id, attempt?.state, attempt?.effectiveDeadlineAt]);

  function updateAnswer(questionId: string, patch: Partial<ExamAnswer>): void {
    dirtyRef.current = true;
    setSaveState('idle');
    setAnswers((prev) =>
      prev.some((a) => a.questionId === questionId)
        ? prev.map((a) => (a.questionId === questionId ? { ...a, ...patch } : a))
        : [...prev, { questionId, ...patch }],
    );
  }

  function toggleFlag(questionId: string): void {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  async function doSubmit(autoSubmit: boolean): Promise<void> {
    if (!attempt || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    setError('');
    try {
      await submitExamAttempt(examId, attempt.id, {
        answers: answersRef.current,
        tabSwitchCount: tabSwitchRef.current,
        autoSubmit,
        idempotencyKey: `submit-${attempt.id}`,
      });
      window.location.hash = `#/exam/${encodeURIComponent(attempt.examSlug)}`;
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : label('تعذّر تسليم الامتحان. يرجى إعادة المحاولة فورًا.', 'Submission failed. Please retry.'),
      );
      if (autoSubmit) {
        const isClientError = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429;
        const backoffsMs = [3000, 8000, 15000];
        if (!isClientError && autoRetryCountRef.current < backoffsMs.length) {
          const delayMs = backoffsMs[autoRetryCountRef.current] ?? 15000;
          autoRetryCountRef.current += 1;
          nextAutoRetryAtRef.current = Date.now() + delayMs;
          autoSubmittedRef.current = false;
        }
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleEssayPhoto(questionId: string, rawFile: File): Promise<void> {
    setUploadingQ(questionId);
    setError('');
    try {
      const file = await compressPhotoIfNeeded(rawFile, {
        format: 'webp',
        maxDimension: 1600,
        maxBytes: 400_000,
        quality: 0.82,
      });
      const base64 = await fileToBase64(file);
      const ref = await uploadExamEssayPhoto(examId, {
        filename: file.name,
        mime: file.type,
        base64,
      });
      updateAnswer(questionId, { image: ref });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('فشل رفع الصورة.', 'Image upload failed.'));
    } finally {
      setUploadingQ(null);
    }
  }

  const unansweredCount = useMemo(() => {
    if (!attempt) return 0;
    return attempt.content.questions.filter(
      (q) => !isExamAnswerProvided(q, answers.find((a) => a.questionId === q.id)),
    ).length;
  }, [attempt, answers]);

  if (loading) {
    return (
      <main id="main">
        <Container>
          <div className="py-12">
            <Loading text={label('جاري تجهيز قاعة الامتحان…', 'Preparing exam room…')} />
          </div>
        </Container>
      </main>
    );
  }

  if (error && !attempt) {
    return (
      <main id="main">
        <Container>
          <div className="mx-auto max-w-2xl space-y-4 py-12">
            <Notice kind="error">{error}</Notice>
            <a href="#/courses" className="inline-flex min-h-[44px] items-center font-bold text-primary-strong hover:underline">
              {label('العودة للكورسات', 'Back to courses')}
            </a>
          </div>
        </Container>
      </main>
    );
  }

  if (!attempt) return <></>;

  const questions = attempt.content.questions;
  const answeredCount = questions.length - unansweredCount;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const currentQ = questions[activeIdx] ?? questions[0]!;
  const visibleQuestions = viewAll
    ? questions.map((q, i) => ({ q, i }))
    : [{ q: currentQ, i: activeIdx }];

  const timerTone =
    remainingSeconds !== null && remainingSeconds < 60
      ? 'border-error-fg bg-error-bg text-error-fg motion-safe:animate-pulse'
      : remainingSeconds !== null && remainingSeconds < 300
        ? 'border-pending-fg bg-pending-bg text-pending-fg'
        : 'border-border-strong bg-elevated text-ink';

  const requestSubmit = () => {
    if (unansweredCount > 0 || flaggedIds.size > 0) {
      setConfirmOpen(true);
    } else {
      void doSubmit(false);
    }
  };

  return (
    <main id="main" className="min-h-screen bg-canvas pb-20">
      {/* Sticky Exam Focus Header */}
      <div className="sticky top-[var(--site-header-height)] z-30 border-b border-border bg-surface/95 backdrop-blur-md">
        <Container>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-extrabold text-ink sm:text-base">
                {ar ? attempt.examTitleAr : attempt.examTitleEn}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-semibold text-muted tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <span dir="ltr" className="inline-block">{answeredCount} / {questions.length}</span>
                  <span>{label('تمت إجابته', 'answered')}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-1 ${
                    saveState === 'error'
                      ? 'text-error-fg'
                      : saveState === 'saved'
                        ? 'text-success-fg'
                        : 'text-muted'
                  }`}
                >
                  {saveState === 'saving' ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-primary-strong motion-safe:animate-pulse" aria-hidden="true" />
                      <span>{label('جاري الحفظ…', 'Saving…')}</span>
                    </>
                  ) : saveState === 'saved' ? (
                    <>
                      <IconCheckCircle size={13} />
                      <span>{label('تم الحفظ تلقائيًا', 'Saved')}</span>
                    </>
                  ) : saveState === 'error' ? (
                    <>
                      <IconAlertTriangle size={13} />
                      <span>{label('تعذّر الحفظ', 'Save error')}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!attempt) return;
                          setSaveState('saving');
                          void saveExamAttemptDraft(examId, attempt.id, answersRef.current, tabSwitchRef.current)
                            .then(() => {
                              dirtyRef.current = false;
                              setSaveState('saved');
                            })
                            .catch(() => setSaveState('error'));
                        }}
                        className="cursor-pointer underline decoration-error-fg/70 underline-offset-2 hover:text-ink"
                      >
                        {label('إعادة الحفظ', 'Retry')}
                      </button>
                    </>
                  ) : (
                    <span>{label('الحفظ التلقائي مفعّل', 'Autosave on')}</span>
                  )}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {remainingSeconds !== null ? (
                <div
                  dir="ltr"
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 font-mono text-sm font-black tabular-nums sm:text-base ${timerTone}`}
                  aria-label={label('الوقت المتبقي', 'Time remaining')}
                >
                  <IconClock size={16} />
                  <span>{formatDurationSeconds(remainingSeconds)}</span>
                </div>
              ) : null}
              <Button size="sm" disabled={submitting} onClick={requestSubmit}>
                {submitting ? label('جاري التسليم…', 'Submitting…') : label('تسليم الامتحان', 'Submit')}
              </Button>
            </div>
          </div>
        </Container>
        {/* Pinned Progress Bar */}
        <div
          className="h-1 w-full bg-elevated"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={label('نسبة التقدم في الامتحان', 'Exam completion progress')}
        >
          <div
            className="h-full bg-primary transition-[width] duration-300 ease-[var(--ease-out)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <Container>
        <div className="pt-5 text-start sm:pt-7">
          {error ? (
            <div className="mb-5">
              <Notice kind="error">{error}</Notice>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
            {/* Main Question Canvas */}
            <div className="min-w-0 space-y-5">
              {visibleQuestions.map(({ q, i }) => {
                const ans = answers.find((a) => a.questionId === q.id);
                const isFlagged = flaggedIds.has(q.id);
                return (
                  <section
                    key={q.id}
                    aria-label={label(`سؤال ${i + 1}`, `Question ${i + 1}`)}
                    className="space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-rest sm:p-7"
                  >
                    {/* Question Meta Bar + Flag Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/80 pb-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex min-h-[28px] items-center rounded-lg bg-selected px-2.5 text-xs font-extrabold tabular-nums text-primary-strong">
                          {label(`سؤال ${i + 1} من ${questions.length}`, `Question ${i + 1} / ${questions.length}`)}
                        </span>
                        <span className="inline-flex min-h-[28px] items-center rounded-lg border border-border bg-elevated px-2.5 text-xs font-bold text-muted">
                          {questionTypeLabel(q.type, ar)}
                        </span>
                        <span className="inline-flex min-h-[28px] items-center rounded-lg border border-border bg-elevated px-2.5 text-xs font-bold tabular-nums text-ink">
                          {q.points} {label('درجة', 'pts')}
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-pressed={isFlagged}
                        onClick={() => toggleFlag(q.id)}
                        className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-[background-color,border-color,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                          isFlagged
                            ? 'border-pending-fg/50 bg-pending-bg text-pending-fg'
                            : 'border-border bg-elevated text-muted hover:border-border-strong hover:text-ink'
                        }`}
                      >
                        {isFlagged ? <IconFlagFilled size={14} /> : <IconFlag size={14} />}
                        <span>
                          {isFlagged
                            ? label('مؤجّل للمراجعة', 'Flagged')
                            : label('تأجيل للمراجعة', 'Flag for review')}
                        </span>
                      </button>
                    </div>

                    {/* Question Prompt */}
                    <h2 className="max-w-prose whitespace-pre-wrap text-lg font-extrabold leading-relaxed text-ink sm:text-xl">
                      {ar ? q.titleAr : q.titleEn}
                    </h2>

                    {/* Reading Passage */}
                    {(ar ? q.passageAr : q.passageEn) ? (
                      <div className="max-w-prose whitespace-pre-wrap rounded-xl border border-border border-s-4 border-s-primary-strong bg-elevated/70 p-4 text-sm leading-relaxed text-ink">
                        {ar ? q.passageAr : q.passageEn}
                      </div>
                    ) : null}

                    {/* Code Snippet */}
                    {q.codeSnippet ? <CodeBlockView snippet={q.codeSnippet} /> : null}

                    {/* Attached Question Image */}
                    {q.image ? (
                      <div className="overflow-hidden rounded-xl border border-border bg-elevated/50 p-2">
                        <img
                          src={`/api/exams/${encodeURIComponent(examId)}/question-image?key=${encodeURIComponent(q.image.storageKey)}`}
                          alt={q.image.filename}
                          className="mx-auto max-h-80 w-auto rounded-lg object-contain"
                        />
                      </div>
                    ) : null}

                    {/* Interactive Answer Input */}
                    <QuestionAnswerInput
                      question={q}
                      answer={ans}
                      ar={ar}
                      label={label}
                      uploading={uploadingQ === q.id}
                      onChange={(patch) => updateAnswer(q.id, patch)}
                      onUploadPhoto={(file) => void handleEssayPhoto(q.id, file)}
                    />

                    {/* Previous / Next Navigation */}
                    {!viewAll ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={i === 0}
                          onClick={() => setActiveIdx(Math.max(0, i - 1))}
                        >
                          <IconArrowStart size={15} />
                          <span>{label('السابق', 'Previous')}</span>
                        </Button>
                        {i < questions.length - 1 ? (
                          <Button size="sm" onClick={() => setActiveIdx(Math.min(questions.length - 1, i + 1))}>
                            <span>{label('السؤال التالي', 'Next question')}</span>
                            <IconArrowEnd size={15} />
                          </Button>
                        ) : (
                          <Button size="sm" disabled={submitting} onClick={requestSubmit}>
                            <span>{label('إنهاء وتسليم الامتحان', 'Finish & submit')}</span>
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>

            {/* Sticky Desktop Question Map Sidebar */}
            <aside className="order-first space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-rest lg:order-none lg:sticky lg:top-[calc(var(--site-header-height)+5.5rem)]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-ink">
                  {label('خريطة الأسئلة', 'Question map')}
                </h2>
                <button
                  type="button"
                  onClick={() => setViewAll((v) => !v)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-border bg-elevated px-3 py-1 text-xs font-bold text-primary-strong transition-colors hover:border-primary-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {viewAll ? label('سؤال بسؤال', 'Single') : label('الكل', 'All')}
                </button>
              </div>

              <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-5">
                {questions.map((q, idx) => {
                  const answered = isExamAnswerProvided(q, answers.find((a) => a.questionId === q.id));
                  const flagged = flaggedIds.has(q.id);
                  const active = !viewAll && idx === activeIdx;
                  const stateCls = active
                    ? 'border-primary-strong bg-selected text-primary-strong ring-2 ring-primary-strong/40 font-black'
                    : flagged
                      ? 'border-pending-fg/60 bg-pending-bg text-pending-fg font-extrabold'
                      : answered
                        ? 'border-success-fg/45 bg-success-bg text-success-fg font-extrabold'
                        : 'border-border bg-elevated text-muted hover:border-border-strong hover:text-ink font-bold';
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setViewAll(false);
                        setActiveIdx(idx);
                      }}
                      aria-label={label(
                        `سؤال ${idx + 1}${answered ? ' - تمت إجابته' : ''}${flagged ? ' - مؤجّل للمراجعة' : ''}`,
                        `Question ${idx + 1}${answered ? ' - answered' : ''}${flagged ? ' - flagged' : ''}`,
                      )}
                      className={`relative flex min-h-[44px] min-w-[44px] w-full cursor-pointer items-center justify-center rounded-xl border text-xs tabular-nums transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.95] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${stateCls}`}
                    >
                      {idx + 1}
                      {flagged ? (
                        <span
                          className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-pending-fg"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="space-y-1.5 border-t border-border pt-3 text-[11px] font-semibold text-muted">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm border border-success-fg/50 bg-success-bg" aria-hidden="true" />
                    {label('تمت الإجابة', 'Answered')}
                  </span>
                  <span className="tabular-nums text-ink">{answeredCount}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm border border-pending-fg/60 bg-pending-bg" aria-hidden="true" />
                    {label('مؤجّل للمراجعة', 'Flagged')}
                  </span>
                  <span className="tabular-nums text-ink">{flaggedIds.size}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm border border-border bg-elevated" aria-hidden="true" />
                    {label('بدون إجابة', 'Unanswered')}
                  </span>
                  <span className="tabular-nums text-ink">{unansweredCount}</span>
                </div>
              </div>

              <Button className="w-full" size="sm" disabled={submitting} onClick={requestSubmit}>
                {submitting ? label('جاري التسليم…', 'Submitting…') : label('تسليم الامتحان الآن', 'Submit exam now')}
              </Button>
              <p className="hidden text-center text-[11px] font-medium text-muted lg:block">
                {label('الأسهم للتنقل · F للتأجيل · 1-8 للاختيار', 'Arrows to move · F to flag · 1-8 to pick')}
              </p>
            </aside>
          </div>
        </div>
      </Container>

      {/* Accessible Confirmation Modal */}
      {confirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-submit-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setConfirmOpen(false);
          }}
        >
          <div
            ref={confirmDialogRef}
            tabIndex={-1}
            className="w-full max-w-md space-y-5 rounded-2xl border border-border-strong bg-surface p-6 text-start shadow-lift focus-visible:outline-none"
          >
            <h3 id="exam-submit-modal-title" className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <IconAlertTriangle size={20} className="text-pending-fg" />
              <span>{label('تأكيد تسليم الامتحان', 'Confirm submission')}</span>
            </h3>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl border border-success-fg/35 bg-success-bg p-3">
                <p className="text-xl font-black tabular-nums text-success-fg">{answeredCount}</p>
                <p className="text-[11px] font-bold text-success-fg">{label('تمت إجابته', 'Answered')}</p>
              </div>
              <div className="rounded-xl border border-error-fg/35 bg-error-bg p-3">
                <p className="text-xl font-black tabular-nums text-error-fg">{unansweredCount}</p>
                <p className="text-[11px] font-bold text-error-fg">{label('بدون إجابة', 'Blank')}</p>
              </div>
              <div className="rounded-xl border border-pending-fg/35 bg-pending-bg p-3">
                <p className="text-xl font-black tabular-nums text-pending-fg">{flaggedIds.size}</p>
                <p className="text-[11px] font-bold text-pending-fg">{label('مؤجّل', 'Flagged')}</p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-muted">
              {unansweredCount > 0
                ? label(
                    `لا يزال لديك ${unansweredCount} سؤال بدون إجابة. هل تريد التسليم الآن أم العودة لمراجعتها؟`,
                    `You still have ${unansweredCount} unanswered question(s). Submit now or keep answering?`,
                  )
                : label(
                    `لديك ${flaggedIds.size} سؤال مؤجّل للمراجعة. هل أنت مستعد لتسليم الامتحان؟`,
                    `You have ${flaggedIds.size} flagged question(s). Ready to submit your exam?`,
                  )}
            </p>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                data-dialog-initial
                onClick={() => setConfirmOpen(false)}
              >
                {label('رجوع للمراجعة', 'Keep reviewing')}
              </Button>
              <Button size="sm" disabled={submitting} onClick={() => void doSubmit(false)}>
                {label('تأكيد التسليم النهائي', 'Submit anyway')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function QuestionAnswerInput({
  question: q,
  answer,
  ar,
  label,
  uploading,
  onChange,
  onUploadPhoto,
}: {
  question: PublicExamQuestion;
  answer: ExamAnswer | undefined;
  ar: boolean;
  label: (a: string, e: string) => string;
  uploading: boolean;
  onChange: (patch: Partial<ExamAnswer>) => void;
  onUploadPhoto: (file: File) => void;
}): JSX.Element {
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  switch (q.type) {
    case 'SINGLE_CHOICE': {
      const letters = ar ? AR_LETTERS : EN_LETTERS;
      return (
        <div className="space-y-2.5" role="radiogroup">
          {(q.choices ?? []).map((ch, idx) => {
            const selected = answer?.choiceId === ch.id;
            return (
              <label
                key={ch.id}
                className={`flex min-h-[54px] cursor-pointer items-center gap-3.5 rounded-xl border p-3.5 transition-[background-color,border-color,transform,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.99] focus-within:ring-2 focus-within:ring-focus/50 ${
                  selected
                    ? 'border-primary-strong bg-selected shadow-rest'
                    : 'border-border bg-elevated/50 hover:border-primary-strong/50 hover:bg-elevated'
                }`}
              >
                <input
                  type="radio"
                  name={`q-${q.id}`}
                  checked={selected}
                  onChange={() => onChange({ choiceId: ch.id })}
                  className="sr-only"
                />
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold ${
                    selected
                      ? 'border-primary-strong bg-primary text-primary-ink'
                      : 'border-border-strong bg-surface text-muted'
                  }`}
                  aria-hidden="true"
                >
                  {letters[idx] ?? idx + 1}
                </span>
                <span className="flex-1 text-sm font-semibold leading-relaxed text-ink sm:text-base">
                  {ar ? ch.textAr : ch.textEn}
                </span>
                {selected ? <IconCheckCircle size={18} className="text-primary-strong" /> : null}
              </label>
            );
          })}
        </div>
      );
    }

    case 'TRUE_FALSE':
      return (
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
                className={`flex min-h-[60px] cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-5 py-3.5 text-base font-extrabold transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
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
      );

    case 'MULTI_SELECT': {
      const selectedSet = new Set(answer?.choiceIds ?? []);
      return (
        <div className="space-y-2.5">
          <p className="text-xs font-bold text-primary-strong">
            {label('يمكنك اختيار أكثر من إجابة صحيحة', 'Select all that apply')}
          </p>
          {(q.choices ?? []).map((ch) => {
            const checked = selectedSet.has(ch.id);
            return (
              <label
                key={ch.id}
                className={`flex min-h-[54px] cursor-pointer items-center gap-3.5 rounded-xl border p-3.5 transition-[background-color,border-color,transform,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.99] focus-within:ring-2 focus-within:ring-focus/50 ${
                  checked
                    ? 'border-primary-strong bg-selected shadow-rest'
                    : 'border-border bg-elevated/50 hover:border-primary-strong/50 hover:bg-elevated'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    const next = new Set(selectedSet);
                    if (checked) next.delete(ch.id);
                    else next.add(ch.id);
                    onChange({ choiceIds: [...next] });
                  }}
                  className="sr-only"
                />
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    checked
                      ? 'border-primary-strong bg-primary text-primary-ink'
                      : 'border-border-strong bg-surface text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  <IconCheck size={14} />
                </span>
                <span className="flex-1 text-sm font-semibold leading-relaxed text-ink sm:text-base">
                  {ar ? ch.textAr : ch.textEn}
                </span>
              </label>
            );
          })}
        </div>
      );
    }

    case 'SHORT_ANSWER':
      return (
        <label className="block space-y-2">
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
            className={`${textInputClassName(false)} min-h-[50px] text-base font-semibold ${q.codeSnippet ? 'font-mono' : ''}`}
          />
          <p className="text-xs text-muted">
            {label(
              'ملاحظة: يقبل النظام الأرقام العربية (٠-٩) أو الإنجليزية (0-9).',
              'Note: Both Arabic-Indic (٠-٩) and Western (0-9) digits are accepted.',
            )}
          </p>
        </label>
      );

    case 'ORDERING': {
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
              'Reorder items into the correct sequence by dragging or using the arrow buttons',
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
                className={`flex items-center gap-2.5 rounded-xl border p-3 transition-[background-color,border-color,opacity] ${
                  dragIdx === idx
                    ? 'border-primary-strong bg-selected opacity-70'
                    : 'border-border bg-elevated/60 hover:border-border-strong'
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
                    className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink transition-colors hover:border-primary-strong hover:text-primary-strong disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <IconChevronUp size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedIds.length - 1}
                    onClick={() => move(idx, 1)}
                    aria-label={label('تحريك لأسفل', 'Move down')}
                    className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink transition-colors hover:border-primary-strong hover:text-primary-strong disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <IconChevronDown size={18} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    case 'MATCHING': {
      const leftItems = q.leftItems ?? [];
      const rightItems = q.rightItems ?? [];
      const matches = answer?.matches ?? {};
      return (
        <div className="space-y-3">
          <p className="text-xs font-bold text-primary-strong">
            {label('وصّل كل عنصر بما يناسبه من القائمة المقابلة', 'Match each item with the correct option')}
          </p>
          {leftItems.map((left, idx) => {
            const matched = Boolean(matches[left.id]);
            return (
              <div
                key={left.id}
                className={`grid items-center gap-3 rounded-xl border p-3.5 transition-colors sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${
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
                  onChange={(e) =>
                    onChange({ matches: { ...matches, [left.id]: e.target.value } })
                  }
                  className={`${textInputClassName(false)} min-h-[44px]`}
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
    }

    case 'ESSAY': {
      const charCount = (answer?.text ?? '').length;
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <textarea
              rows={6}
              maxLength={16000}
              value={answer?.text ?? ''}
              onChange={(e) => onChange({ text: e.target.value })}
              placeholder={label('اكتب إجابتك أو خطوات الحل بالتفصيل هنا…', 'Write your solution steps in detail here…')}
              className={`${textInputClassName(false)} min-h-[160px] resize-y py-3 text-base leading-relaxed`}
            />
            <p className="text-end text-xs font-semibold tabular-nums text-muted">
              {charCount.toLocaleString()} / 16,000
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border-strong bg-elevated/50 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-ink">
                {answer?.image
                  ? label('تم إرفاق صورة للحل', 'Solution photo attached')
                  : label('أرفق صورة واضحة للحل (اختياري)', 'Attach a photo of your solution (optional)')}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted">
                {answer?.image ? answer.image.filename : label('JPG أو PNG أو WebP', 'JPG, PNG, or WebP')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {answer?.image ? (
                <button
                  type="button"
                  onClick={() => onChange({ image: undefined })}
                  aria-label={label('إزالة الصورة', 'Remove photo')}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-xl border border-error-fg/40 bg-error-bg px-3 text-xs font-bold text-error-fg transition-colors hover:brightness-95"
                >
                  <IconTrash size={14} />
                  <span>{label('حذف', 'Remove')}</span>
                </button>
              ) : null}
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-primary-strong/50 bg-surface px-4 py-1.5 text-xs font-bold text-primary-strong transition-colors hover:bg-selected">
                <IconUpload size={14} />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onUploadPhoto(file);
                  }}
                />
                <span>{uploading ? label('جاري الرفع…', 'Uploading…') : label('رفع صورة الحل', 'Upload photo')}</span>
              </label>
            </div>
          </div>
        </div>
      );
    }
  }
}
