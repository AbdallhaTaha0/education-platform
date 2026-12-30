import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../auth';
import { useLang } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { Container } from '../../components/ui/Card';
import { IconArrowEnd, IconArrowStart, IconClock } from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import type { PageInfo } from '../../components/ui/Pagination';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
import { compressPhotoIfNeeded } from '../../utils/compressImage';
import { scrollSmoothIfAllowed } from '../../utils/scroll';
import { assessmentApi, errorLabel } from './api';
import { unansweredObjective, unansweredEssays } from './choiceValidation';
import { useDraftSave } from './useDraftSave';
import { AssessmentHeader } from './student-page/AssessmentHeader';
import { AssessmentResultPanel } from './student-page/AssessmentResultPanel';
import { LatestFeedbackBanner } from './student-page/LatestFeedbackBanner';
import { QuestionCard } from './student-page/QuestionCard';
import { QuestionNavigatorBar } from './student-page/QuestionNavigatorBar';
import { SubmissionHistory } from './student-page/SubmissionHistory';
import { useAssessmentEffects } from './student-page/useAssessmentEffects';
import {
  fileToBase64,
  isQuestionAnswered,
  type Answer,
  type Assessment,
  type EssayImageRef,
  type HistoryEntry,
  type PendingSnapshot,
  type Result,
} from './student-page/types';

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
  const [dirty, setDirty] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [draftRetryToken, setDraftRetryToken] = useState(0);
  const [checking, setChecking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingQuestions, setUploadingQuestions] = useState<Set<string>>(() => new Set());
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});
  const [pendingSnapshot, setPendingSnapshot] = useState<PendingSnapshot | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(10);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [historyPaging, setHistoryPaging] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [historyError, setHistoryError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const questionRefs = useRef(new Map<string, HTMLElement>());
  const revision = useRef(0);
  const submittingRef = useRef(false);
  const submitKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const mountedRef = useRef(true);
  const localPreviewsRef = useRef<Record<string, string>>({});
  const pendingPreviewsRef = useRef<Record<string, string>>({});
  const resultRef = useRef<HTMLDivElement>(null);

  const anyUploading = uploadingQuestions.size > 0;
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

  useUnsavedChanges(
    dirty || anyUploading,
    label(
      anyUploading ? 'جاري رفع صورة الحل الآن. هل تريد المغادرة قبل اكتمال الرفع؟' : 'لديك تغييرات لم تُحفظ بعد. هل تريد المغادرة قبل حفظ المسودة؟',
      anyUploading ? 'A solution photo is still uploading. Leave before the upload finishes?' : 'You have unsaved changes. Leave before your draft finishes saving?',
    ),
  );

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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of Object.values(localPreviewsRef.current)) URL.revokeObjectURL(url);
      for (const url of Object.values(pendingPreviewsRef.current)) URL.revokeObjectURL(url);
      localPreviewsRef.current = {};
      pendingPreviewsRef.current = {};
    };
  }, []);

  useAssessmentEffects({
    id, ar, historyOpen, historyPage, historySize, historyRetry, checking,
    deadlineAt: assessment?.deadlineAt, passed: assessment?.passed, hasResult: Boolean(result),
    revision, clearLocalPreviews, clearPendingSnapshot,
    setAssessment, setAnswers, setError, setLoadAccessCode, setResult, setChecking, setDirty,
    setUnanswered, setActiveQuestionIndex, setViewAllQuestions, setRemainingSeconds,
    setHistory, setHistoryPaging, setHistoryPage, setHistoryError, setHistoryLoading, setHistoryRetry,
  });

  const persistedPass = assessment?.passed === true && !result && !checking;
  useEffect(() => {
    if ((!persistedPass && !result) || !assessment) return;
    resultRef.current?.focus({ preventScroll: true });
    scrollSmoothIfAllowed(resultRef.current, { block: 'center' });
  }, [persistedPass, result?.id, result?.state, assessment?.courseId, assessment?.lessonId, lang]);

  function change(questionId: string, patch: Partial<Answer>): void {
    setAnswers((old) => old.map((a) => (a.questionId === questionId ? { ...a, ...patch } : a)));
    if (
      patch.choiceId ||
      patch.text?.trim() ||
      patch.image ||
      typeof patch.boolValue === 'boolean' ||
      patch.choiceIds?.length ||
      patch.orderedIds?.length ||
      (patch.matches && Object.values(patch.matches).some(Boolean))
    ) {
      setUnanswered((old) => old.filter((item) => item !== questionId));
    }
    setDirty(true);
  }

  async function uploadPhoto(questionId: string, rawFile: File): Promise<void> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(rawFile.type)) {
      setUploadErrors((prev) => ({ ...prev, [questionId]: label('الصيغة غير مدعومة. ارفع صورة JPG أو PNG أو WebP فقط.', 'Unsupported format. Please upload a JPG, PNG, or WebP image.') }));
      return;
    }
    setUploadingQuestions((prev) => new Set(prev).add(questionId));
    setUploadErrors((prev) => { const next = { ...prev }; delete next[questionId]; return next; });
    try {
      const file = await compressPhotoIfNeeded(rawFile, { format: 'webp', maxDimension: 1600, maxBytes: 400_000, quality: 0.82 });
      if (file.size > 5 * 1024 * 1024) {
        setUploadErrors((prev) => ({ ...prev, [questionId]: label('حجم الصورة أكبر من 5 ميجا. يرجى اختيار صورة أصغر والمحاولة مرة أخرى.', 'Image exceeds 5 MiB. Choose a smaller photo and retry.') }));
        return;
      }
      let uploaded: EssayImageRef;
      try {
        const intent = await assessmentApi<{ storageKey: string; uploadUrl: string; contentType: string }>(
          `/assessments/${id}/essay-image/intent`,
          'POST',
          { questionId, filename: file.name, mime: file.type, byteSize: file.size },
        );
        const putRes = await fetch(intent.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': intent.contentType, 'If-None-Match': '*' },
          body: file,
        });
        if (!putRes.ok) throw new Error('DIRECT_UPLOAD_FAILED');
        uploaded = await assessmentApi<EssayImageRef>(
          `/assessments/${id}/essay-image/finalize`,
          'POST',
          { storageKey: intent.storageKey, filename: file.name, mime: file.type },
        );
      } catch (directErr) {
        if (directErr instanceof ApiError && directErr.code === 'STORAGE_UNCONFIGURED') {
          const base64 = await fileToBase64(file);
          uploaded = await assessmentApi<EssayImageRef>(`/assessments/${id}/essay-image`, 'POST', { questionId, filename: file.name, mime: file.type, base64 });
        } else {
          throw directErr;
        }
      }
      if (!mountedRef.current) return;
      const previewUrl = URL.createObjectURL(file);
      if (localPreviewsRef.current[questionId]) URL.revokeObjectURL(localPreviewsRef.current[questionId]);
      localPreviewsRef.current = { ...localPreviewsRef.current, [questionId]: previewUrl };
      setLocalPreviews(localPreviewsRef.current);
      change(questionId, { image: uploaded });
    } catch (e) {
      if (mountedRef.current) setUploadErrors((prev) => ({ ...prev, [questionId]: errorLabel(e, ar) }));
    } finally {
      if (mountedRef.current) setUploadingQuestions((prev) => { const next = new Set(prev); next.delete(questionId); return next; });
    }
  }

  async function submit(): Promise<void> {
    if (!assessment || submittingRef.current || busy || anyUploading || checking || result?.state === 'CORRECT') return;
    const missing = [...unansweredObjective(assessment.content.questions, answers), ...unansweredEssays(assessment.content.questions, answers)];
    setUnanswered(missing);
    if (missing.length) {
      const index = assessment.content.questions.findIndex((question) => question.id === missing[0]);
      const isEssay = assessment.content.questions[index]?.type === 'ESSAY';
      setError(isEssay ? label(`اكتب إجابة أو ارفع صورة الحل للسؤال ${index + 1} قبل الإرسال.`, `Write an answer or upload a photo for question ${index + 1} before submitting.`) : label(`اختر إجابة للسؤال ${index + 1} قبل إرسال الحل.`, `Choose an answer for question ${index + 1} before submitting.`));
      if (index >= 0) setActiveQuestionIndex(index);
      requestAnimationFrame(() => { const first = questionRefs.current.get(missing[0]); first?.focus({ preventScroll: true }); scrollSmoothIfAllowed(first, { block: 'center' }); });
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const submittedAnswers = answers;
      const signature = JSON.stringify({ v: assessment.version, a: submittedAnswers });
      if (!submitKeyRef.current || submitKeyRef.current.signature !== signature) submitKeyRef.current = { signature, key: crypto.randomUUID() };
      const response = await assessmentApi<{ id: string; state?: string; result?: Result['result'] }>(`/assessments/${id}/submit`, 'POST', { version: assessment.version, answers: submittedAnswers, idempotencyKey: submitKeyRef.current.key });
      submitKeyRef.current = null;
      if (!mountedRef.current) return;
      if (response.state === 'PENDING_REVIEW') {
        setChecking(null);
        for (const url of Object.values(pendingPreviewsRef.current)) URL.revokeObjectURL(url);
        const transferredPreviews = { ...localPreviewsRef.current };
        pendingPreviewsRef.current = transferredPreviews;
        localPreviewsRef.current = {};
        setLocalPreviews({});
        setPendingSnapshot({ submissionId: response.id, answers: submittedAnswers, previews: transferredPreviews });
        setDirty(false);
        setAnswers((old) => old.map((a) => { const q = assessment.content.questions.find((item) => item.id === a.questionId); if (q?.type !== 'ESSAY') return a; const { image: _committedImage, ...rest } = a; return { ...rest, text: a.text ?? '' }; }));
        const submissionResult: NonNullable<Result['result']> = response.result ?? { pendingReview: true };
        setResult({ id: response.id, state: 'PENDING_REVIEW', result: submissionResult });
        setAssessment((old) => (old ? { ...old, latestSubmission: { id: response.id, state: 'PENDING_REVIEW', result: submissionResult, answers: submittedAnswers, createdAt: new Date().toISOString() } } : old));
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

  const totalQ = assessment?.content.questions.length ?? 0;
  const clampedIndex = Math.min(activeQuestionIndex, Math.max(0, totalQ - 1));
  const currentQ = assessment?.content.questions[clampedIndex];
  const visibleQuestions = assessment ? (viewAllQuestions || totalQ <= 1 ? assessment.content.questions.map((q, questionIndex) => ({ q, questionIndex })) : [{ q: assessment.content.questions[clampedIndex], questionIndex: clampedIndex }]) : [];
  const totalAnswered = assessment ? assessment.content.questions.filter((q) => isQuestionAnswered(q, answers.find((item) => item.questionId === q.id))).length : 0;
  const currentAnswered = currentQ ? isQuestionAnswered(currentQ, answers.find((item) => item.questionId === currentQ.id)) : false;
  const noAnswersYet = totalAnswered === 0;
  const showEssayHint = assessment ? (viewAllQuestions && assessment.content.questions.some((q) => q.type === 'ESSAY')) || (!viewAllQuestions && currentQ?.type === 'ESSAY') : false;
  const showCodingHint = assessment ? (viewAllQuestions && assessment.content.questions.some((q) => q.type === 'CODING' || q.type === 'PROGRAM')) || (!viewAllQuestions && (currentQ?.type === 'CODING' || currentQ?.type === 'PROGRAM')) : false;

  return (
    <Container id="main">
      <main className="py-6 md:py-8">
        {error ? <Notice kind="error">{error}</Notice> : null}
        {!assessment && (loadAccessCode === 'SUBSCRIPTION_EXPIRED' || loadAccessCode === 'SUBSCRIPTION_REQUIRED') ? (
          <a href="#/dashboard" className="mb-4 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover">
            <span>{label('افتح دوراتي لتجديد الاشتراك', 'Open My learning to renew access')}</span><IconArrowEnd size={16} />
          </a>
        ) : null}
        {!assessment ? (!error ? <Loading text={label('جاري التحميل…', 'Loading…')} /> : null) : (
          <>
            <AssessmentHeader assessment={assessment} remainingSeconds={remainingSeconds} ar={ar} label={label} />
            {!result ? <LatestFeedbackBanner assessment={assessment} ar={ar} label={label} /> : null}
            {!assessment.passed && assessment.latestSubmission?.state !== 'CORRECT' ? (
              <div role="status" className="mb-4 flex items-start gap-2.5 rounded-card border border-info-fg/45 bg-info-bg/85 px-4 py-3 text-sm font-medium leading-relaxed text-ink">
                <span className="min-w-0 flex-1">
                  {showEssayHint ? label('في الأسئلة المقالية يمكنك كتابة إجابتك بلوحة المفاتيح أو تصوير حلك وإرفاقه كصورة (JPG / PNG / WebP)، وسيراجع المدرس الإجابة ويمنحك النتيجة.', 'For essay questions, you can type your answer or upload a photo of your handwritten solution (JPG / PNG / WebP). Your teacher will review and grade it.') : showCodingHint ? label('زر «تشغيل» للتجربة فقط ولا يُحتسب في الدرجة، أما «إرسال الحل» فهو التسليم الرسمي. يمكنك إعادة المحاولة، واجتياز الاختبار المطلوب يفتح الدروس التالية.', 'Run is for experimenting and awards no grade. Submit is the official check. You can retry; passing a required assessment unlocks later lessons.') : label('اختر إجابة لكل سؤال ثم أرسل الحل. يمكنك إعادة المحاولة، واجتياز الاختبار المطلوب يفتح الدروس التالية.', 'Select an answer for each question, then submit. You can retry; passing a required quiz unlocks later lessons.')}
                </span>
              </div>
            ) : null}
            <QuestionNavigatorBar assessment={assessment} answers={answers} activeQuestionIndex={activeQuestionIndex} viewAllQuestions={viewAllQuestions} unanswered={unanswered} saveStatus={saveStatus} ar={ar} label={label} onSelectQuestion={(idx, qId) => { setActiveQuestionIndex(idx); if (viewAllQuestions) scrollSmoothIfAllowed(questionRefs.current.get(qId), { block: 'center' }); }} onToggleViewAll={() => setViewAllQuestions((prev) => !prev)} onRetrySave={() => { setDirty(true); setDraftRetryToken((n) => n + 1); }} />
            {visibleQuestions.map(({ q, questionIndex }) => (
              <QuestionCard key={q.id} assessmentId={id} ide={assessment.content.ide ?? 'javascript'} question={q} questionIndex={questionIndex} totalQuestions={totalQ} answer={answers.find((a) => a.questionId === q.id)} isUnanswered={unanswered.includes(q.id)} isUploading={uploadingQuestions.has(q.id)} uploadError={uploadErrors[q.id]} localPreviewUrl={localPreviews[q.id]} ar={ar} label={label} onRef={(el) => { if (el) questionRefs.current.set(q.id, el); else questionRefs.current.delete(q.id); }} onChange={(patch) => change(q.id, patch)} onUploadPhoto={(file) => void uploadPhoto(q.id, file)} onRemovePhoto={() => { if (localPreviewsRef.current[q.id]) URL.revokeObjectURL(localPreviewsRef.current[q.id]); const next = { ...localPreviewsRef.current }; delete next[q.id]; localPreviewsRef.current = next; setLocalPreviews(next); change(q.id, { image: undefined }); }} />
            ))}
            {!viewAllQuestions && totalQ > 1 ? (
              <div data-testid="assessment-stepper" className="mb-4 flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center justify-between gap-2 sm:contents">
                  <Button type="button" variant="secondary" disabled={clampedIndex === 0} className="disabled:opacity-50" onClick={() => setActiveQuestionIndex((i) => Math.max(0, i - 1))}><IconArrowStart size={16} /><span>{label('السؤال السابق', 'Previous')}</span></Button>
                  <span className="hidden text-xs font-extrabold tabular-nums text-ink/80 sm:inline sm:text-sm">{label(`السؤال ${clampedIndex + 1} من ${totalQ}`, `Question ${clampedIndex + 1} of ${totalQ}`)}</span>
                  {clampedIndex < totalQ - 1 ? <Button type="button" variant={!assessment.passed && currentAnswered ? 'primary' : 'secondary'} onClick={() => setActiveQuestionIndex((i) => Math.min(totalQ - 1, i + 1))}><span>{label('السؤال التالي', 'Next')}</span><IconArrowEnd size={16} /></Button> : <span className="text-xs font-bold text-primary-strong">{label('آخر سؤال', 'Last question')}</span>}
                </div>
                <span className="text-center text-xs font-extrabold tabular-nums text-ink/80 sm:hidden">{label(`السؤال ${clampedIndex + 1} من ${totalQ}`, `Question ${clampedIndex + 1} of ${totalQ}`)}</span>
              </div>
            ) : null}
            <div className="space-y-2 rounded-card border border-border bg-surface px-4 py-3">
              {noAnswersYet ? <p className="text-xs font-semibold text-ink/80 sm:text-sm">{label('أجب عن سؤال واحد على الأقل لتفعيل زر إرسال الحل.', 'Answer at least one question to enable submission.')}</p> : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {saveStatus ? <p className="inline-flex items-center gap-2 text-sm font-medium text-muted" aria-live="polite"><IconClock size={15} className="shrink-0 text-primary-strong" /><span>{saveStatus}</span></p> : <span />}
                <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                  <Button data-testid="assessment-submit" variant={assessment.passed ? 'secondary' : 'primary'} className="w-full whitespace-nowrap disabled:!border-primary/45 disabled:!bg-primary/20 disabled:!text-ink/80 sm:w-auto" disabled={busy || anyUploading || !!checking || result?.state === 'CORRECT' || noAnswersYet || remainingSeconds === 0} disabledReason={busy || anyUploading ? undefined : remainingSeconds === 0 ? label('انتهى الوقت المحدد للاختبار.', 'Time limit expired for this assessment.') : noAnswersYet ? label('أجب عن سؤال واحد على الأقل أولًا.', 'Answer at least one question first.') : result?.state === 'CORRECT' ? label('تم اجتياز الاختبار بنجاح.', 'Passed successfully.') : { ar: 'جارٍ تصحيح إجابتك حاليًا. انتظر النتيجة قبل إرسال محاولة جديدة.', en: 'Your current submission is being graded. Wait for its result before submitting again.' }} onClick={() => void submit()}>
                    {anyUploading ? label('جاري رفع الصورة…', 'Uploading photo…') : checking ? label('جاري التصحيح…', 'Checking…') : assessment.passed ? label('إرسال محاولة جديدة', 'Submit new attempt') : label('إرسال الحل', 'Submit answer')}
                  </Button>
                  <Button variant="secondary" data-testid="assessment-return-course" className="w-full whitespace-nowrap sm:w-auto" onClick={() => { window.location.hash = `#/learn/${encodeURIComponent(assessment.courseId)}?lesson=${encodeURIComponent(assessment.lessonId)}`; }}><IconArrowStart size={16} /><span>{label('العودة إلى الدورة', 'Return to course')}</span></Button>
                </div>
              </div>
            </div>
            {result || (persistedPass && !(assessment.latestSubmission?.state === 'CORRECT' && assessment.latestSubmission?.result?.feedback)) ? (
              <AssessmentResultPanel resultRef={resultRef} assessment={assessment} answers={answers} result={result} persistedPass={persistedPass} pendingSnapshot={pendingSnapshot} ar={ar} label={label} />
            ) : null}
            <SubmissionHistory history={history} historyPaging={historyPaging} historyError={historyError} historyLoading={historyLoading} ar={ar} label={label} onToggle={setHistoryOpen} onRetry={() => setHistoryRetry((v) => v + 1)} onPage={setHistoryPage} onSize={(size) => { setHistorySize(size); setHistoryPage(1); }} />
          </>
        )}
      </main>
    </Container>
  );
}
