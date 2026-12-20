import { useEffect, useState, useRef, type ReactNode } from 'react';
import { ApiError, useAuth } from '../../auth';
import { useFocusedWorkspace } from '../../components/ui/useFocusedWorkspace';
import { scrollSmoothIfAllowed } from '../../utils/scroll';
import { useRealtimeTick } from '../notifications/context';
import { useLang } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Dialog';
import { textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import {
  IconArrowEnd,
  IconArrowStart,
  IconClose,
  IconReceipt,
} from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { assessmentApi, errorLabel } from './api';

interface ReviewClaim {
  adminId: string;
  adminName: string;
  expiresAt: string;
}
interface ReviewConflictState {
  pendingDecision: 'CORRECT' | 'INCORRECT';
  reviewVersion: number;
  state: string;
  reviewedByName?: string;
  feedback?: string;
}
interface Summary {
  id: string;
  state: string;
  reviewVersion: number;
  reviewClaim: ReviewClaim | null;
  createdAt: string;
  student: { displayName: string; email: string | null };
  version: { version: number };
}
interface Page {
  submissions: Summary[];
  nextCursor: string | null;
}
interface Detail extends Summary {
  answers: unknown;
  result: unknown;
  version: {
    version: number;
    content?: {
      questions?: Array<{
        id: string;
        type?: string;
        titleAr?: string;
        titleEn?: string;
        modelAnswer?: string;
      }>;
    };
  };
}

function SubmissionValue({
  value,
  ar,
  depth = 0,
}: {
  value: unknown;
  ar: boolean;
  depth?: number;
}): ReactNode {
  if (value === null || value === undefined) return <span className="text-muted">—</span>;
  if (depth > 5) {
    return (
      <span className="text-muted">
        {ar ? 'تفاصيل أكتر موجودة في البيانات الخام تحت' : 'More detail in raw data below'}
      </span>
    );
  }
  if (Array.isArray(value)) {
    return value.length ? (
      <ol className="list-decimal space-y-2 ps-5">
        {value.map((entry, index) => (
          <li key={index}>
            <SubmissionValue value={entry} ar={ar} depth={depth + 1} />
          </li>
        ))}
      </ol>
    ) : (
      <span className="text-muted">{ar ? 'مفيش عناصر' : 'No items'}</span>
    );
  }
  if (typeof value === 'object') {
    return (
      <dl className="space-y-2">
        {Object.entries(value).map(([key, entry]) => (
          <div key={key} className="rounded-control border border-border bg-field/40 p-2.5">
            <dt className="text-xs font-bold text-muted">
              {key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')}
            </dt>
            <dd className="mt-1 min-w-0">
              <SubmissionValue value={entry} ar={ar} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  if (typeof value === 'boolean') return <span>{value ? (ar ? 'نعم' : 'Yes') : ar ? 'لا' : 'No'}</span>;
  return (
    <span
      dir={typeof value === 'string' && /[A-Za-z0-9{}();=]/.test(value) ? 'ltr' : undefined}
      className="whitespace-pre-wrap break-words tabular-nums"
    >
      {String(value)}
    </span>
  );
}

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
  const pendingCount =
    page?.submissions.filter((s) => s.state === 'PENDING_REVIEW').length ?? 0;
  const shown = (
    page?.submissions.filter(
      (s) =>
        (!search ||
          `${s.student.displayName} ${s.student.email ?? ''}`
            .toLowerCase()
            .includes(search.toLowerCase())) &&
        (!result || s.state === result),
    ) ?? []
  )
    .slice()
    .sort((a, b) => {
      const aPending = a.state === 'PENDING_REVIEW' ? 0 : 1;
      const bPending = b.state === 'PENDING_REVIEW' ? 0 : 1;
      return aPending - bPending;
    });
  const cursor = cursors[cursors.length - 1];
  const workspace = useRef<HTMLElement>(null);
  const detailPanel = useRef<HTMLDivElement>(null);
  useFocusedWorkspace(true, workspace, onClose);

  const consumedInitialSubmission = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    setPage(null);
    const shouldPreselect =
      cursor === null &&
      Boolean(initialSubmissionId) &&
      consumedInitialSubmission.current !== initialSubmissionId;
    if (shouldPreselect && initialSubmissionId) {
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
          setNewIds((prev) => {
            const next = new Set(prev);
            for (const id of arrived) next.add(id);
            return next;
          });
        }
        setPage(data);
      })
      .catch(() => {
        /* best-effort live sync */
      });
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
          // Auto-claim pending submissions that are unclaimed or already held by this admin.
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
              resolved = {
                ...data,
                reviewVersion: claimRes.reviewVersion,
                reviewClaim: claimRes.reviewClaim,
              };
            } catch (claimErr: unknown) {
              if (
                active &&
                claimErr instanceof ApiError &&
                claimErr.code === 'REVIEW_CLAIMED' &&
                claimErr.details?.reviewClaim
              ) {
                resolved = {
                  ...data,
                  reviewClaim: claimErr.details.reviewClaim as ReviewClaim,
                };
              }
            }
          }
          if (!active) return;
          setDetail(resolved);
          setPage((old) =>
            old
              ? {
                  ...old,
                  submissions: old.submissions.map((s) =>
                    s.id === resolved.id
                      ? { ...s, state: resolved.state, reviewVersion: resolved.reviewVersion, reviewClaim: resolved.reviewClaim }
                      : s,
                  ),
                }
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
        void assessmentApi(`/admin/assessments/${assessmentId}/submissions/${claimedId}/claim`, 'DELETE').catch(
          () => undefined,
        );
      }
    };
  }, [assessmentId, selected, reloadTick, ar, user?.id]);

  // Renew soft claim while this admin holds it so long reviews don't lose their lease.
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
          setDetail((prev) =>
            prev && prev.id === submissionId ? { ...prev, reviewClaim: res.reviewClaim } : prev,
          );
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
      await assessmentApi(
        `/admin/assessments/${assessmentId}/submissions/${detail.id}/claim`,
        'POST',
        { takeover: true },
      );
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
          ? {
              ...old,
              submissions: old.submissions.map((s) =>
                s.id === updated.id
                  ? { ...s, state: updated.state, reviewVersion: updated.reviewVersion, reviewClaim: updated.reviewClaim }
                  : s,
              ),
            }
          : old,
      );
      setReviewDecision(decision);
      setReviewNotice(
        decision === 'CORRECT'
          ? label('تم قبول الحل بنجاح وفتح الدرس التالي للطالب.', 'Submission approved and lesson progression unlocked.')
          : label('تم تسجيل الحل كغير صحيح وإبلاغ الطالب بالملاحظة.', 'Submission marked incorrect with your feedback.'),
      );
      window.requestAnimationFrame(() => {
        scrollSmoothIfAllowed(detailPanel.current, { block: 'start' });
      });
    } catch (e: unknown) {
      if (e instanceof ApiError && e.code === 'REVIEW_CONFLICT' && e.details) {
        const latestResult =
          e.details.result && typeof e.details.result === 'object'
            ? (e.details.result as Record<string, unknown>)
            : null;
        const latestVersion =
          typeof e.details.reviewVersion === 'number' ? e.details.reviewVersion : detail.reviewVersion + 1;
        setConflict({
          pendingDecision: decision,
          reviewVersion: latestVersion,
          state: typeof e.details.state === 'string' ? e.details.state : '',
          reviewedByName:
            latestResult && typeof latestResult.reviewedByName === 'string'
              ? latestResult.reviewedByName
              : undefined,
          feedback:
            latestResult && typeof latestResult.feedback === 'string' ? latestResult.feedback : undefined,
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

  const nextPending =
    page?.submissions.find((s) => s.state === 'PENDING_REVIEW' && s.id !== selected) ?? null;
  const remainingPendingCount =
    page?.submissions.filter((s) => s.state === 'PENDING_REVIEW' && s.id !== selected).length ?? 0;

  function openSubmission(submissionId: string): void {
    setSelected(submissionId);
    setScrollTick((n) => n + 1);
  }

  function backToList(): void {
    setSelected(null);
    window.requestAnimationFrame(() => {
      scrollSmoothIfAllowed(workspace.current, { block: 'start' });
    });
  }

  const stateLabel = (state: string): string =>
    state === 'CORRECT'
      ? label('صحيح', 'Correct')
      : state === 'PENDING_REVIEW'
        ? label('بانتظار المراجعة', 'Pending review')
        : state === 'INCORRECT'
          ? label('غير صحيح', 'Incorrect')
          : state === 'ERROR'
            ? label('فشل التصحيح', 'Checking failed')
            : label('جاري التصحيح', 'Checking');

  const stateTone = (state: string): 'success' | 'pending' | 'error' =>
    state === 'CORRECT' ? 'success' : state === 'INCORRECT' || state === 'ERROR' ? 'error' : 'pending';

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
            <span>
              {label('الحلول المرسلة', 'Submissions')}: {title}
            </span>
          </h3>
          {pendingCount > 0 ? (
            <span
              data-testid="submissions-pending-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-pending-fg/50 bg-pending-bg px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-pending-fg"
            >
              <span className="h-2 w-2 rounded-full bg-pending-fg" aria-hidden="true" />
              <span>
                {label(`بانتظار المراجعة: ${pendingCount}`, `Pending review: ${pendingCount}`)}
              </span>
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
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4">
            <label className="min-w-[200px] flex-1 text-sm font-semibold text-ink">
              {label('ابحث باسم الطالب أو بريده في الصفحة دي', 'Find a student on this page')}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${textInputClassName(false)} mt-1.5`}
              />
            </label>
            <label className="min-w-[180px] text-sm font-semibold text-ink">
              {label('تصفية بالنتيجة', 'Result on this page')}
              <FayqSelect
                value={result}
                onChange={(val) => setResult(val)}
                className="mt-1.5"
                options={[
                  { value: '', label: label('كل النتائج', 'All results') },
                  ...['PENDING_REVIEW', 'CORRECT', 'INCORRECT', 'ERROR'].map((s) => ({
                    value: s,
                    label: stateLabel(s),
                  })),
                ]}
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearch('');
                setResult('');
              }}
            >
              <IconClose size={15} />
              <span>{label('مسح التصفية', 'Clear filters')}</span>
            </Button>
          </div>
          <p className="text-sm text-muted">
            {label(
              'البحث والتصفية بيشتغلوا على الـ ١٠ حلول اللي في الصفحة الحالية بس. استخدم «التالي» عشان تشوف باقي الصفحات.',
              'Search and result filters cover only the ten submissions on this page. Use Next to review other pages.',
            )}
          </p>
          {page.submissions.length && !shown.length ? (
            <p className="text-sm text-muted">
              {label(
                'مفيش حلول مطابقة في الصفحة دي. امسح التصفية أو روح لصفحة تانية.',
                'No matches on this page. Clear filters or try another page.',
              )}
            </p>
          ) : null}
          {!page.submissions.length ? (
            <p className="text-sm text-muted">{label('مفيش حلول اتبعتت لحد دلوقتي.', 'No submissions yet.')}</p>
          ) : (
            <>
              <ul className="space-y-2.5 md:hidden">
                {shown.map((s) => {
                  const isPending = s.state === 'PENDING_REVIEW';
                  const isNew = newIds.has(s.id);
                  return (
                    <li
                      key={s.id}
                      className={`rounded-xl border p-3.5 text-sm ${
                        selected === s.id
                          ? 'border-admin-border bg-admin-selected/60'
                          : isPending
                            ? 'border-pending-fg/45 bg-pending-bg/25'
                            : 'border-border bg-surface'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-ink">{s.student.displayName}</p>
                            {isNew ? (
                              <span className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink">
                                {label('جديد', 'New')}
                              </span>
                            ) : null}
                          </div>
                          <p dir="ltr" className="truncate font-mono text-xs text-muted">
                            {s.student.email}
                          </p>
                        </div>
                        <StatusBadge tone={stateTone(s.state)} text={stateLabel(s.state)} />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                        <span>{new Date(s.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}</span>
                        <Button
                          variant={selected === s.id ? 'admin' : 'secondary'}
                          size="sm"
                          aria-pressed={selected === s.id}
                          onClick={() => openSubmission(s.id)}
                        >
                          {label('عرض الحل', 'View answer')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
              <table className="w-full text-start text-sm">
                <thead className="bg-field text-xs font-bold text-muted">
                  <tr>
                    {[
                      label('الطالب', 'Student'),
                      label('التاريخ', 'Date'),
                      label('النتيجة', 'Result'),
                      label('النسخة', 'Revision'),
                      label('التفاصيل', 'Details'),
                    ].map((h) => (
                      <th key={h} scope="col" className="p-3 text-start">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map((s) => {
                    const isPending = s.state === 'PENDING_REVIEW';
                    const isNew = newIds.has(s.id);
                    return (
                    <tr
                      key={s.id}
                      data-testid="submission-row"
                      data-submission-id={s.id}
                      className={`transition-colors ${
                        selected === s.id
                          ? 'bg-admin-selected/60'
                          : isPending
                            ? 'bg-pending-bg/25 hover:bg-pending-bg/40'
                            : 'hover:bg-field/40'
                      }`}
                    >
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-ink">{s.student.displayName}</p>
                          {isNew ? (
                            <span
                              data-testid={`submission-new-${s.id}`}
                              className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink"
                            >
                              {label('جديد', 'New')}
                            </span>
                          ) : null}
                        </div>
                        <p dir="ltr" className="font-mono text-xs text-muted">
                          {s.student.email}
                        </p>
                      </td>
                      <td className="p-3 tabular-nums text-muted">
                        {new Date(s.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge tone={stateTone(s.state)} text={stateLabel(s.state)} />
                          {s.reviewClaim ? (
                            <span className="inline-flex rounded-full border border-admin-border bg-admin-selected px-2 py-0.5 text-[11px] font-bold text-admin">
                              {s.reviewClaim.adminId === user?.id
                                ? label('قيد مراجعتك', 'Claimed by you')
                                : label(`بواسطة ${s.reviewClaim.adminName}`, `By ${s.reviewClaim.adminName}`)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="p-3 font-bold tabular-nums text-ink">{s.version.version}</td>
                      <td className="p-3">
                        <Button
                          variant={selected === s.id ? 'admin' : 'secondary'}
                          size="sm"
                          aria-pressed={selected === s.id}
                          onClick={() => openSubmission(s.id)}
                        >
                          {label('عرض الحل', 'View answer')}
                        </Button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
          <nav
            aria-label={label('صفحات الحلول', 'Submission pages')}
            className="flex flex-wrap items-center gap-3 tabular-nums"
          >
            <Button
              variant="secondary"
              size="sm"
              disabled={cursors.length === 1}
              disabledReason={{
                ar: 'دي أول صفحة في الحلول.',
                en: 'You are on the first page of submissions.',
              }}
              onClick={() => setCursors((old) => old.slice(0, -1))}
            >
              <IconArrowStart size={15} />
              <span>{label('السابق', 'Previous')}</span>
            </Button>
            <span className="text-sm font-semibold text-muted">
              {label('صفحة', 'Page')} {cursors.length}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!page.nextCursor}
              disabledReason={{
                ar: 'مفيش صفحات تانية من الحلول.',
                en: 'There are no more pages of submissions.',
              }}
              onClick={() => {
                if (page.nextCursor) setCursors((old) => [...old, page.nextCursor]);
              }}
            >
              <span>{label('التالي', 'Next')}</span>
              <IconArrowEnd size={15} />
            </Button>
          </nav>
        </>
      ) : null}

      {selected ? (
        <div
          ref={detailPanel}
          tabIndex={-1}
          data-testid="submission-detail"
          className="scroll-mt-24 rounded-xl border border-admin-border bg-surface p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {!detail && !error ? <Loading text={label('جاري تحميل الحل…', 'Loading answer…')} /> : null}
          {detail ? (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base font-extrabold text-ink">
                    {detail.student.displayName}
                  </strong>
                  <StatusBadge tone={stateTone(detail.state)} text={stateLabel(detail.state)} />
                </div>
                <Button variant="secondary" size="sm" onClick={backToList}>
                  <IconClose size={15} />
                  <span>{label('إغلاق الحل', 'Close answer')}</span>
                </Button>
              </div>
              <div className="space-y-4">
                {detail.reviewClaim && detail.reviewClaim.adminId !== user?.id ? (
                  <div
                    role="alert"
                    data-testid="submission-claimed-banner"
                    className="space-y-2.5 rounded-xl border border-pending-fg/50 bg-pending-bg/70 p-4 text-pending-fg"
                  >
                    <p className="text-sm font-extrabold">
                      {label(
                        `هذا الحل قيد المراجعة حاليًا بواسطة ${detail.reviewClaim.adminName}.`,
                        `This submission is currently being reviewed by ${detail.reviewClaim.adminName}.`,
                      )}
                    </p>
                    <p className="text-xs text-ink">
                      {label(
                        'لتجنب الكتابة فوق تقييم زميلك، أزرار التقييم معطلة حتى تتولى المراجعة صراحةً أو ينتهي زميلك.',
                        'To avoid overwriting their work, grading actions are disabled unless you explicitly take over this review.',
                      )}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={claimBusy}
                      data-testid="submission-takeover-claim"
                      onClick={() => void takeoverClaim()}
                    >
                      {claimBusy
                        ? label('جاري تولي المراجعة…', 'Taking over…')
                        : label('تولي المراجعة بدلًا منه', 'Take over review')}
                    </Button>
                  </div>
                ) : null}
                {conflict ? (
                  <div
                    role="alert"
                    data-testid="submission-review-conflict"
                    className="space-y-3 rounded-xl border border-danger-fg/50 bg-danger-bg/60 p-4 text-danger-fg"
                  >
                    <p className="text-sm font-extrabold">
                      {label(
                        'تعارض في التقييم: قام مسؤول آخر بتقييم هذا الحل أثناء مراجعتك.',
                        'Review conflict: another admin already saved a review while you were working.',
                      )}
                    </p>
                    <p className="text-xs text-ink">
                      {label('الحالة الحالية:', 'Current decision:')}{' '}
                      <strong>{stateLabel(conflict.state)}</strong>
                      {conflict.reviewedByName ? ` — ${conflict.reviewedByName}` : ''}
                      {conflict.feedback ? ` (${conflict.feedback})` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-testid="submission-conflict-reload"
                        onClick={() => {
                          setConflict(null);
                          setReloadTick((n) => n + 1);
                        }}
                      >
                        {label('تحديث وعرض التقييم الحالي', 'Reload latest review')}
                      </Button>
                      <Button
                        type="button"
                        variant="admin"
                        size="sm"
                        disabled={reviewBusy}
                        data-testid="submission-conflict-override"
                        onClick={() => void submitReview(conflict.pendingDecision, conflict.reviewVersion)}
                      >
                        {label('اعتماد تقييمي بدلًا منه', 'Override with my review')}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {reviewNotice ? (
                  <div
                    role="status"
                    data-testid="submission-review-outcome"
                    className={`space-y-3 rounded-xl border p-4 ${
                      reviewDecision === 'CORRECT'
                        ? 'border-success-fg/50 bg-success-bg/70 text-success-fg'
                        : 'border-pending-fg/50 bg-pending-bg/70 text-pending-fg'
                    }`}
                  >
                    <p className="text-sm font-extrabold">{reviewNotice}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {nextPending ? (
                        <Button
                          type="button"
                          variant="admin"
                          size="sm"
                          data-testid="submission-next-pending"
                          onClick={() => openSubmission(nextPending.id)}
                        >
                          <span>
                            {label(
                              `الحل التالي بانتظار المراجعة (${remainingPendingCount})`,
                              `Next pending submission (${remainingPendingCount})`,
                            )}
                          </span>
                          <IconArrowEnd size={15} />
                        </Button>
                      ) : (
                        <span className="text-xs font-bold text-ink">
                          {label(
                            '✓ مفيش حلول تانية بانتظار المراجعة في الصفحة دي.',
                            '✓ No more pending submissions on this page.',
                          )}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-testid="submission-back-to-list"
                        onClick={backToList}
                      >
                        <IconArrowStart size={15} />
                        <span>{label('رجوع لقائمة الحلول', 'Back to submissions list')}</span>
                      </Button>
                    </div>
                  </div>
                ) : null}
                {Array.isArray(detail.answers) &&
                detail.answers.some(
                  (entry) =>
                    entry &&
                    typeof entry === 'object' &&
                    ('text' in entry || 'image' in entry),
                ) ? (
                  <section
                    aria-label={label('إجابات الأسئلة المقالية', 'Essay answers')}
                    className="space-y-3 rounded-xl border border-admin-border/70 bg-admin-surface/40 p-3.5"
                  >
                    <h4 className="font-bold text-ink">
                      {label('إجابات الطالب المقالية وصور الحل', 'Essay answers & solution photos')}
                    </h4>
                    {(
                      detail.answers as Array<{
                        questionId: string;
                        text?: string;
                        image?: { storageKey: string; filename: string; mime: string; size: number };
                      }>
                    )
                      .filter((entry) => entry && (entry.text || entry.image))
                      .map((entry, idx) => {
                        const questionMeta = detail.version?.content?.questions?.find(
                          (q) => q.id === entry.questionId,
                        );
                        const questionTitle = questionMeta
                          ? ar
                            ? questionMeta.titleAr || questionMeta.titleEn
                            : questionMeta.titleEn || questionMeta.titleAr
                          : null;
                        const imgUrl = entry.image
                          ? `/api/admin/assessments/${encodeURIComponent(assessmentId)}/submissions/${encodeURIComponent(detail.id)}/images/${encodeURIComponent(entry.questionId)}`
                          : null;
                        return (
                          <div
                            key={`${entry.questionId}-${idx}`}
                            className="space-y-2.5 rounded-control border border-border bg-surface p-3"
                          >
                            <p className="text-xs font-bold text-muted tabular-nums">
                              {label('السؤال', 'Question')} #{idx + 1} ({entry.questionId})
                            </p>
                            {questionTitle ? (
                              <p className="text-sm font-semibold text-ink">{questionTitle}</p>
                            ) : null}
                            {questionMeta?.modelAnswer ? (
                              <div className="rounded-control border border-admin-border/60 bg-admin-surface/60 p-2.5 text-xs">
                                <p className="font-bold text-admin-fg">
                                  {label(
                                    'الإجابة النموذجية (مرجع للإدارة):',
                                    'Model answer (admin reference):',
                                  )}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink">
                                  {questionMeta.modelAnswer}
                                </p>
                              </div>
                            ) : null}
                            {entry.text ? (
                              <p className="whitespace-pre-wrap rounded-control border border-border/70 bg-field/50 p-3 text-sm leading-relaxed text-ink">
                                {entry.text}
                              </p>
                            ) : null}
                            {entry.image && imgUrl ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                                  <span dir="ltr" className="min-w-0 break-all font-mono font-semibold text-ink">
                                    {entry.image.filename} ({Math.max(1, Math.round(entry.image.size / 1024))} KB)
                                  </span>
                                  <a
                                    href={imgUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline"
                                  >
                                    {label('فتح الصورة بالحجم الكامل', 'Open full image')}
                                  </a>
                                </div>
                                <img
                                  src={imgUrl}
                                  alt={label('صورة حل الطالب', 'Student solution photo')}
                                  className="max-h-80 w-auto rounded-control border border-border object-contain"
                                />
                              </div>
                            ) : null}
                          </div>
                        );
                      })}

                    <div className="space-y-3 border-t border-border/70 pt-3">
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={label('ردود سريعة للمدرّس', 'Quick teacher feedback templates')}
                      >
                        {[
                          label('ممتاز، الحل كامل وواضح', 'Excellent, complete and clear solution'),
                          label(
                            'الحل صحيح — راجع الخطوة الأخيرة بس',
                            'Correct — just double-check the final step',
                          ),
                          label(
                            'الصورة مش واضحة، ارفع صورة أوضح وجرّب تاني',
                            'Photo is unclear — please upload a clearer photo and retry',
                          ),
                          label(
                            'محاولة كويسة بس راجع الشرح وجرّب تاني',
                            'Good effort — review the lesson and try again',
                          ),
                        ].map((preset, idx) => (
                          <button
                            key={idx}
                            type="button"
                            data-testid={`essay-feedback-chip-${idx}`}
                            onClick={() =>
                              setFeedback((prev) => (prev.trim() ? `${prev.trim()} — ${preset}` : preset))
                            }
                            className="min-h-[40px] cursor-pointer rounded-full border border-border bg-field px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <label className="block text-start">
                        <span className="text-sm font-semibold text-ink">
                          {label('ملاحظة للطالب (اختياري)', 'Feedback for student (optional)')}
                        </span>
                        <textarea
                          rows={2}
                          maxLength={2000}
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          placeholder={label(
                            'اكتب تعليق أو سبب التقييم للطالب…',
                            'Write a short note or feedback for the student…',
                          )}
                          className={`${textInputClassName(false)} mt-1.5 min-h-[72px] resize-y py-2`}
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="admin"
                          size="sm"
                          disabled={reviewBusy || Boolean(detail.reviewClaim && detail.reviewClaim.adminId !== user?.id)}
                          onClick={() => void submitReview('CORRECT')}
                        >
                          {reviewBusy
                            ? label('جاري الحفظ…', 'Saving…')
                            : label('قبول الحل (صحيح)', 'Approve (Pass)')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={reviewBusy || Boolean(detail.reviewClaim && detail.reviewClaim.adminId !== user?.id)}
                          onClick={() => void submitReview('INCORRECT')}
                        >
                          {reviewBusy
                            ? label('جاري الحفظ…', 'Saving…')
                            : label('غير صحيح (إعادة محاولة)', 'Incorrect (Request retry)')}
                        </Button>
                      </div>
                    </div>
                  </section>
                ) : null}
                {!(
                  Array.isArray(detail.answers) &&
                  detail.answers.some(
                    (entry) =>
                      entry &&
                      typeof entry === 'object' &&
                      ('text' in entry || 'image' in entry),
                  )
                ) ? (
                  <section aria-label={label('إجابات الطالب', 'Student answers')}>
                    <h4 className="mb-2 font-bold text-ink">
                      {label('كود الطالب وإجاباته', 'Student code and answers')}
                    </h4>
                    <SubmissionValue value={detail.answers} ar={ar} />
                  </section>
                ) : null}
                <section aria-label={label('نتيجة التقييم', 'Grading result')}>
                  <h4 className="mb-2 font-bold text-ink">
                    {label('نتيجة التقييم', 'Grading result')}
                  </h4>
                  <SubmissionValue value={detail.result} ar={ar} />
                </section>
                <details className="rounded-control border border-border bg-field/50 p-3">
                  <summary className="cursor-pointer font-semibold text-ink">
                    {label('عرض البيانات الخام', 'View raw data')}
                  </summary>
                  <pre dir="ltr" className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-muted">
                    {JSON.stringify({ answers: detail.answers, result: detail.result }, null, 2)}
                  </pre>
                </details>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
