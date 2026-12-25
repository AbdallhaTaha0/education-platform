import { useEffect, useState, useRef } from 'react';
import { ApiError, useAuth } from '../../auth';
import { useFocusedWorkspace } from '../../components/ui/useFocusedWorkspace';
import { scrollSmoothIfAllowed } from '../../utils/scroll';
import { useRealtimeTick } from '../notifications/context';
import { useLang } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { IconClose, IconReceipt } from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { assessmentApi, errorLabel } from './api';
import { SubmissionListPanel } from './submission-review/SubmissionListPanel';
import { SubmissionDetailPanel } from './submission-review/SubmissionDetailPanel';
import { filterAndSortSubmissions, type Detail, type Page, type ReviewClaim, type ReviewConflictState } from './submission-review/types';

/** Only bounded summaries are loaded for browsing. Source/result are fetched
 * for one explicitly selected submission and rendered as escaped text. */
export function AdminSubmissionReview({
  assessmentId,
  title,
  initialSubmissionId,
  onClose,
}: {
  assessmentId: string;
  title: string;
  initialSubmissionId?: string;
  onClose: () => void;
}): JSX.Element {
  const { user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');
  const [reviewDecision, setReviewDecision] = useState<'CORRECT' | 'INCORRECT' | null>(null);
  const [feedback, setFeedback] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [conflict, setConflict] = useState<ReviewConflictState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [search, setSearch] = useState('');
  const [result, setResult] = useState('');
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);
  const cursor = cursors[cursors.length - 1];
  const workspace = useRef<HTMLElement>(null);
  const detailPanel = useRef<HTMLDivElement>(null);
  const consumedInitialSubmission = useRef<string | null>(null);
  useFocusedWorkspace(true, workspace, onClose);

  const pendingCount = page?.submissions.filter((s) => s.state === 'PENDING_REVIEW').length ?? 0;
  const shown = filterAndSortSubmissions(page?.submissions, search, result);

  useEffect(() => {
    let active = true;
    setPage(null);
    if (cursor === null && initialSubmissionId && consumedInitialSubmission.current !== initialSubmissionId) {
      consumedInitialSubmission.current = initialSubmissionId;
      setSelected(initialSubmissionId);
      setScrollTick((n) => n + 1);
    } else {
      setSelected(null);
    }
    setDetail(null);
    setError('');
    setNewIds(new Set());
    seenIdsRef.current = new Set();
    void assessmentApi<Page>(
      `/admin/assessments/${assessmentId}/submissions?limit=10${cursor ? `&cursor=${cursor}` : ''}`,
    )
      .then((data) => {
        if (!active) return;
        seenIdsRef.current = new Set(data.submissions.map((s) => s.id));
        setPage(data);
      })
      .catch((e: unknown) => {
        if (active) setError(errorLabel(e, ar));
      });
    return () => {
      active = false;
    };
  }, [assessmentId, cursor]);

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (cursor !== null) return;
    let active = true;
    void assessmentApi<Page>(`/admin/assessments/${assessmentId}/submissions?limit=10`)
      .then((data) => {
        if (!active) return;
        const arrived: string[] = [];
        for (const s of data.submissions) {
          if (!seenIdsRef.current.has(s.id)) {
            arrived.push(s.id);
            seenIdsRef.current.add(s.id);
          }
        }
        if (arrived.length > 0) {
          setNewIds((prev) => new Set([...prev, ...arrived]));
        }
        setPage(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [realtimeTick, assessmentId, cursor]);

  useEffect(() => {
    if (!selected) return;
    const raf = window.requestAnimationFrame(() => {
      scrollSmoothIfAllowed(detailPanel.current, { block: 'start' });
      detailPanel.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selected, scrollTick]);

  useEffect(() => {
    let active = true;
    let claimedId: string | null = null;
    setDetail(null);
    setReviewNotice('');
    setReviewDecision(null);
    setConflict(null);
    setFeedback('');
    if (selected) {
      setError('');
      void assessmentApi<Detail>(`/admin/assessments/${assessmentId}/submissions/${selected}`)
        .then(async (data) => {
          if (!active) return;
          let resolved = data;
          const canAutoClaim =
            data.state === 'PENDING_REVIEW' &&
            (!data.reviewClaim || data.reviewClaim.adminId === user?.id);
          if (canAutoClaim) {
            try {
              const claimRes = await assessmentApi<{
                submissionId: string;
                reviewVersion: number;
                reviewClaim: ReviewClaim | null;
              }>(`/admin/assessments/${assessmentId}/submissions/${selected}/claim`, 'POST', {});
              if (!active) return;
              claimedId = selected;
              resolved = { ...data, reviewVersion: claimRes.reviewVersion, reviewClaim: claimRes.reviewClaim };
            } catch (claimErr: unknown) {
              if (active && claimErr instanceof ApiError && claimErr.code === 'REVIEW_CLAIMED' && claimErr.details?.reviewClaim) {
                resolved = { ...data, reviewClaim: claimErr.details.reviewClaim as ReviewClaim };
              }
            }
          }
          if (!active) return;
          setDetail(resolved);
          setPage((old) =>
            old
              ? { ...old, submissions: old.submissions.map((s) => (s.id === resolved.id ? { ...s, state: resolved.state, reviewVersion: resolved.reviewVersion, reviewClaim: resolved.reviewClaim } : s)) }
              : old,
          );
          const existingFeedback =
            resolved.result && typeof resolved.result === 'object' && 'feedback' in resolved.result
              ? String((resolved.result as { feedback?: unknown }).feedback ?? '')
              : '';
          setFeedback(existingFeedback);
        })
        .catch((e: unknown) => {
          if (active) setError(errorLabel(e, ar));
        });
    }
    return () => {
      active = false;
      if (claimedId) {
        void assessmentApi(`/admin/assessments/${assessmentId}/submissions/${claimedId}/claim`, 'DELETE').catch(() => undefined);
      }
    };
  }, [assessmentId, selected, reloadTick, ar, user?.id]);

  useEffect(() => {
    if (!detail || detail.reviewClaim?.adminId !== user?.id) return;
    const submissionId = detail.id;
    const timer = window.setInterval(() => {
      void assessmentApi<{ reviewVersion: number; reviewClaim: ReviewClaim | null }>(
        `/admin/assessments/${assessmentId}/submissions/${submissionId}/claim`,
        'POST',
        {},
      )
        .then((res) => {
          setDetail((prev) => (prev && prev.id === submissionId ? { ...prev, reviewClaim: res.reviewClaim } : prev));
        })
        .catch(() => undefined);
    }, 4 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [assessmentId, detail?.id, detail?.reviewClaim?.adminId, user?.id]);

  async function takeoverClaim(): Promise<void> {
    if (!detail || claimBusy) return;
    setClaimBusy(true);
    setError('');
    setConflict(null);
    try {
      await assessmentApi(`/admin/assessments/${assessmentId}/submissions/${detail.id}/claim`, 'POST', { takeover: true });
      setReloadTick((n) => n + 1);
    } catch (e: unknown) {
      setError(errorLabel(e, ar));
    } finally {
      setClaimBusy(false);
    }
  }

  async function submitReview(decision: 'CORRECT' | 'INCORRECT', overrideVersion?: number): Promise<void> {
    if (!detail || reviewBusy) return;
    setReviewBusy(true);
    setError('');
    setReviewNotice('');
    setConflict(null);
    const expectedVersion = overrideVersion ?? detail.reviewVersion;
    try {
      const updated = await assessmentApi<Detail>(
        `/admin/assessments/${assessmentId}/submissions/${detail.id}/review`,
        'POST',
        { decision, feedback, expectedVersion },
      );
      setDetail(updated);
      setPage((old) =>
        old
          ? { ...old, submissions: old.submissions.map((s) => (s.id === updated.id ? { ...s, state: updated.state, reviewVersion: updated.reviewVersion, reviewClaim: updated.reviewClaim } : s)) }
          : old,
      );
      setReviewDecision(decision);
      setReviewNotice(
        decision === 'CORRECT'
          ? label('تم قبول الحل بنجاح وفتح الدرس التالي للطالب.', 'Submission approved and lesson progression unlocked.')
          : label('تم تسجيل الحل كغير صحيح وإبلاغ الطالب بالملاحظة.', 'Submission marked incorrect with your feedback.'),
      );
      window.requestAnimationFrame(() => scrollSmoothIfAllowed(detailPanel.current, { block: 'start' }));
    } catch (e: unknown) {
      if (e instanceof ApiError && e.code === 'REVIEW_CONFLICT' && e.details) {
        const latestResult = e.details.result && typeof e.details.result === 'object' ? (e.details.result as Record<string, unknown>) : null;
        const latestVersion = typeof e.details.reviewVersion === 'number' ? e.details.reviewVersion : detail.reviewVersion + 1;
        setConflict({
          pendingDecision: decision,
          reviewVersion: latestVersion,
          state: typeof e.details.state === 'string' ? e.details.state : '',
          reviewedByName: latestResult && typeof latestResult.reviewedByName === 'string' ? latestResult.reviewedByName : undefined,
          feedback: latestResult && typeof latestResult.feedback === 'string' ? latestResult.feedback : undefined,
        });
      } else if (e instanceof ApiError && e.code === 'REVIEW_CLAIMED' && e.details?.reviewClaim) {
        const claim = e.details.reviewClaim as ReviewClaim;
        setDetail((prev) => (prev ? { ...prev, reviewClaim: claim } : prev));
        setError(errorLabel(e, ar));
      } else {
        setError(errorLabel(e, ar));
      }
    } finally {
      setReviewBusy(false);
    }
  }

  const nextPending = page?.submissions.find((s) => s.state === 'PENDING_REVIEW' && s.id !== selected) ?? null;
  const remainingPendingCount = page?.submissions.filter((s) => s.state === 'PENDING_REVIEW' && s.id !== selected).length ?? 0;

  return (
    <section
      ref={workspace}
      data-testid="submission-review"
      className="admin-focused-workspace space-y-4 text-start"
      aria-label={label('مراجعة الحلول', 'Review submissions')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-admin-border bg-admin-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <IconReceipt size={18} className="text-admin" />
            <span>{label('الحلول المرسلة', 'Submissions')}: {title}</span>
          </h3>
          {pendingCount > 0 ? (
            <span
              data-testid="submissions-pending-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-pending-fg/50 bg-pending-bg px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-pending-fg"
            >
              <span className="h-2 w-2 rounded-full bg-pending-fg" aria-hidden="true" />
              <span>{label(`بانتظار المراجعة: ${pendingCount}`, `Pending review: ${pendingCount}`)}</span>
            </span>
          ) : null}
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          <IconClose size={15} />
          <span>{label('إغلاق', 'Close')}</span>
        </Button>
      </div>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!page && !error ? <Loading text={label('جاري التحميل…', 'Loading…')} /> : null}
      {page ? (
        <SubmissionListPanel
          page={page}
          shown={shown}
          selected={selected}
          search={search}
          result={result}
          cursors={cursors}
          newIds={newIds}
          currentUserId={user?.id}
          ar={ar}
          label={label}
          onSearchChange={setSearch}
          onResultChange={setResult}
          onClearFilters={() => { setSearch(''); setResult(''); }}
          onOpenSubmission={(id) => { setSelected(id); setScrollTick((n) => n + 1); }}
          onPrevPage={() => setCursors((old) => old.slice(0, -1))}
          onNextPage={(next) => setCursors((old) => [...old, next])}
        />
      ) : null}
      {selected ? (
        <SubmissionDetailPanel
          detailPanelRef={detailPanel}
          assessmentId={assessmentId}
          detail={detail}
          error={error}
          currentUserId={user?.id}
          ar={ar}
          label={label}
          claimBusy={claimBusy}
          reviewBusy={reviewBusy}
          conflict={conflict}
          reviewNotice={reviewNotice}
          reviewDecision={reviewDecision}
          feedback={feedback}
          nextPending={nextPending}
          remainingPendingCount={remainingPendingCount}
          onFeedbackChange={setFeedback}
          onBackToList={() => { setSelected(null); window.requestAnimationFrame(() => scrollSmoothIfAllowed(workspace.current, { block: 'start' })); }}
          onTakeoverClaim={() => void takeoverClaim()}
          onReloadLatest={() => { setConflict(null); setReloadTick((n) => n + 1); }}
          onSubmitReview={(decision, overrideVersion) => void submitReview(decision, overrideVersion)}
          onOpenSubmission={(id) => { setSelected(id); setScrollTick((n) => n + 1); }}
        />
      ) : null}
    </section>
  );
}
