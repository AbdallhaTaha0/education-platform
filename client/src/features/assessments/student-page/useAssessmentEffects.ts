import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { ApiError } from '../../../auth';
import type { PageInfo } from '../../../components/ui/Pagination';
import { assessmentApi, errorLabel } from '../api';
import type { Answer, Assessment, HistoryEntry, Result } from './types';

interface UseAssessmentEffectsOptions {
  id: string;
  ar: boolean;
  historyOpen: boolean;
  historyPage: number;
  historySize: number;
  historyRetry: number;
  checking: string | null;
  deadlineAt?: string | null;
  passed?: boolean;
  hasResult: boolean;
  revision: MutableRefObject<number>;
  clearLocalPreviews: () => void;
  clearPendingSnapshot: () => void;
  setAssessment: Dispatch<SetStateAction<Assessment | null>>;
  setAnswers: Dispatch<SetStateAction<Answer[]>>;
  setError: Dispatch<SetStateAction<string>>;
  setLoadAccessCode: Dispatch<SetStateAction<string | null>>;
  setResult: Dispatch<SetStateAction<Result | null>>;
  setChecking: Dispatch<SetStateAction<string | null>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setUnanswered: Dispatch<SetStateAction<string[]>>;
  setActiveQuestionIndex: Dispatch<SetStateAction<number>>;
  setViewAllQuestions: Dispatch<SetStateAction<boolean>>;
  setRemainingSeconds: Dispatch<SetStateAction<number | null>>;
  setHistory: Dispatch<SetStateAction<HistoryEntry[]>>;
  setHistoryPaging: Dispatch<SetStateAction<PageInfo>>;
  setHistoryPage: Dispatch<SetStateAction<number>>;
  setHistoryError: Dispatch<SetStateAction<boolean>>;
  setHistoryLoading: Dispatch<SetStateAction<boolean>>;
  setHistoryRetry: Dispatch<SetStateAction<number>>;
}

export function useAssessmentEffects(opts: UseAssessmentEffectsOptions): void {
  const {
    id,
    ar,
    historyOpen,
    historyPage,
    historySize,
    historyRetry,
    checking,
    deadlineAt,
    passed,
    hasResult,
    revision,
    clearLocalPreviews,
    clearPendingSnapshot,
    setAssessment,
    setAnswers,
    setError,
    setLoadAccessCode,
    setResult,
    setChecking,
    setDirty,
    setUnanswered,
    setActiveQuestionIndex,
    setViewAllQuestions,
    setRemainingSeconds,
    setHistory,
    setHistoryPaging,
    setHistoryPage,
    setHistoryError,
    setHistoryLoading,
    setHistoryRetry,
  } = opts;

  useEffect(() => {
    if (!deadlineAt || passed || hasResult) {
      setRemainingSeconds(null);
      return;
    }
    const deadlineMs = new Date(deadlineAt).getTime();
    if (!Number.isFinite(deadlineMs)) {
      setRemainingSeconds(null);
      return;
    }
    const tick = () => setRemainingSeconds(Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, passed, hasResult]);

  useEffect(() => {
    if (!historyOpen) return;
    let live = true;
    setHistoryLoading(true);
    setHistoryError(false);
    void assessmentApi<{ submissions: HistoryEntry[]; pagination: PageInfo }>(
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
            if (q.type === 'CHOICE') {
              return { questionId: q.id, choiceId: saved?.choiceId ?? fallback?.choiceId ?? '' };
            }
            if (q.type === 'TRUE_FALSE') {
              const val = saved?.boolValue ?? fallback?.boolValue;
              return { questionId: q.id, ...(typeof val === 'boolean' ? { boolValue: val } : {}) };
            }
            if (q.type === 'MULTI_SELECT') {
              return { questionId: q.id, choiceIds: saved?.choiceIds ?? fallback?.choiceIds ?? [] };
            }
            if (q.type === 'SHORT_ANSWER') {
              return { questionId: q.id, text: saved?.text ?? fallback?.text ?? '' };
            }
            if (q.type === 'ORDERING') {
              const ord =
                saved?.orderedIds && saved.orderedIds.length === q.items?.length
                  ? saved.orderedIds
                  : fallback?.orderedIds && fallback.orderedIds.length === q.items?.length
                    ? fallback.orderedIds
                    : (q.items ?? []).map((it) => it.id);
              return { questionId: q.id, orderedIds: ord };
            }
            if (q.type === 'MATCHING') {
              return { questionId: q.id, matches: saved?.matches ?? fallback?.matches ?? {} };
            }
            return { questionId: q.id, source: saved?.source ?? fallback?.source ?? q.starter! };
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
          if (response.state === 'CORRECT') {
            setAssessment((old) => (old ? { ...old, passed: true } : old));
          }
          return;
        }
      } catch (e) {
        if (active) setError(errorLabel(e, ar));
      }
      inFlight = false;
      if (active) {
        timer = setTimeout(
          () => {
            void poll();
          },
          (++attempts < 5 ? 1500 + attempts * 700 : 30000) + Math.random() * 1000,
        );
      }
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
}
