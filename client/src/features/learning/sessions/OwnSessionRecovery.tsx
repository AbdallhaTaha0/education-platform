/**
 * Explicit own-session recovery (playback-recovery improvements).
 *
 * Truthfulness contract, enforced here and covered by browser checks:
 * - Restart is offered ONLY after a CONFIRMED closure, through an explicit
 *   "Start playback again" action that invokes `onRecovered`. CONFIRMED is
 *   the only proof the external stream slot was freed.
 * - QUEUED means the platform accepted the end and will retry it; the slot
 *   is NOT proven free. No restart is offered until a refresh shows the
 *   reference durably closed (termination COMPLETED / TERMINATED).
 * - NOOP means nothing was ended (already closed, foreign, or ineligible):
 *   it is reconciled with a refresh and an honest message, never a Closed
 *   message and never a restart.
 * - The selected reference is validated against the currently loaded list;
 *   stale selections are discarded with an explanation. Stale list responses
 *   never overwrite a newer refresh, and only one end request runs at a time.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../../../i18n';
import { learningApi } from '../api/client';
import type { OwnSession } from '../types/models';
import { Button } from '../../../components/ui/Button';
import { IconClock, IconInfo, IconPlay, IconShield } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';

function formatDateTime(value: string, lang: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Confirmed external closure evidence — the only states that may offer a
 * restart. The platform marks a reference ENDED before the external
 * acknowledgement arrives, so ENDED with any other termination status (null,
 * PENDING, FAILED) is NOT acknowledgement evidence and stays pending or
 * uncertain. Missing references are uncertain, never confirmed.
 */
function isConfirmedClosed(session: OwnSession): boolean {
  return session.status === 'TERMINATED' || session.terminationStatus === 'COMPLETED';
}

type Outcome = 'ended' | 'queued' | 'noop' | null;

export function OwnSessionRecovery({ onRecovered }: { onRecovered: () => void }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [sessions, setSessions] = useState<OwnSession[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [staleNote, setStaleNote] = useState(false);
  // Monotonic list sequence: a slower earlier response must never overwrite
  // a newer refresh.
  const listSeq = useRef(0);
  // The reference whose QUEUED closure is being tracked.
  const trackedRef = useRef<string | null>(null);
  const endingRef = useRef(false);

  const applySessions = useCallback(
    (seq: number, list: OwnSession[]) => {
      if (seq !== listSeq.current) return;
      setSessions(list);
      setLoading(false);
      // Discard a selection that is no longer listed.
      if (selected !== null && !list.some((s) => s.referenceId === selected)) {
        setSelected(null);
        setStaleNote(true);
      }
    },
    [selected],
  );

  const reload = useCallback(() => {
    const seq = listSeq.current + 1;
    listSeq.current = seq;
    setLoading(true);
    setError(false);
    learningApi
      .listOwnSessions()
      .then((body) => {
        if (seq !== listSeq.current) return;
        applySessions(seq, body.sessions);
        // A tracked QUEUED closure promotes to ended ONLY on confirmed
        // external closure evidence (TERMINATED or COMPLETED). ENDED with
        // null/PENDING/FAILED, or a missing reference, stays pending and
        // keeps the restart withheld.
        if (trackedRef.current !== null) {
          const tracked = body.sessions.find((s) => s.referenceId === trackedRef.current);
          if (tracked && isConfirmedClosed(tracked)) {
            trackedRef.current = null;
            setOutcome('ended');
          }
        }
      })
      .catch(() => {
        if (seq !== listSeq.current) return;
        setError(true);
        setLoading(false);
      });
  }, [applySessions]);

  useEffect(() => {
    reload();
  }, [reload]);

  const endSelected = useCallback(async () => {
    if (endingRef.current) return;
    // Validate against the currently loaded list; never end a stale id.
    const current = sessions?.find((s) => s.referenceId === selected) ?? null;
    if (!selected || !current) {
      setStaleNote(true);
      setSelected(null);
      reload();
      return;
    }
    endingRef.current = true;
    setEnding(true);
    setOutcome(null);
    setStaleNote(false);
    try {
      const res = await learningApi.endPlayback(selected);
      if (res.closure === 'CONFIRMED') {
        trackedRef.current = null;
        setOutcome('ended');
      } else if (res.closure === 'QUEUED') {
        trackedRef.current = selected;
        setOutcome('queued');
      } else {
        // NOOP: nothing was ended. Reconcile and explain; never offer restart.
        trackedRef.current = null;
        setOutcome('noop');
        setSelected(null);
      }
      // Reconcile state before any further action.
      reload();
    } catch {
      setError(true);
    } finally {
      endingRef.current = false;
      setEnding(false);
    }
  }, [selected, sessions, reload]);

  const checkStatus = useCallback(() => {
    setChecking(true);
    reload();
    // `reload` is synchronous in dispatching; clear the spinner on next tick
    // once the fresh list has been applied.
    window.setTimeout(() => setChecking(false), 0);
  }, [reload]);

  return (
    <section
      aria-label={ar ? 'إنهاء جلسة سابقة' : 'Recover a previous session'}
      className="mt-4 rounded-card border border-pending-fg/45 bg-surface p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg"
        >
          <IconShield size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-extrabold text-ink">
            {ar ? 'إنهاء جلسة سابقة' : 'Recover a previous session'}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {ar
              ? 'الفيديو مفتوح على جهاز تاني. تقدر تراجع جلساتك السابقة وتقفل الجلسة اللي تختارها بس وبعدين تجرّب تشغّل الفيديو تاني — ووجود حالة ACTIVE لوحده مش معناه إن حد بيتفرج دلوقتي.'
              : 'Stop playback on the other device, then try again. You can review your own previous sessions and end only the session you select. ACTIVE state alone does not prove someone is watching.'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="mt-4">
          <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
        </div>
      ) : null}

      {error ? (
        <div className="mt-4">
          <Notice kind="error">
            {ar ? 'ما قدرناش نحمّل الجلسات دلوقتي. جرّب تاني.' : 'Could not load sessions. Please retry.'}
          </Notice>
          <div className="mt-2">
            <Button variant="secondary" size="sm" onClick={reload}>
              {ar ? 'إعادة المحاولة' : 'Retry'}
            </Button>
          </div>
        </div>
      ) : null}

      {staleNote ? (
        <div className="mt-4" role="status">
          <Notice kind="info">
            {ar
              ? 'الجلسة اللي اخترتها ما بقتش في القائمة. حدّثنا القائمة — اختار جلسة من الموجودين دلوقتي.'
              : 'The selected session is no longer in the list. The list was refreshed — choose again from the current sessions.'}
          </Notice>
        </div>
      ) : null}

      {sessions && sessions.length === 0 ? (
        <p className="mt-4 rounded-control border border-dashed border-border bg-field/40 px-3.5 py-4 text-sm text-muted">
          {ar ? 'مفيش جلسات سابقة متاحة عشان تقفلها.' : 'No previous sessions available for recovery.'}
        </p>
      ) : null}

      {sessions && sessions.length > 0 ? (
        <div className="mt-4">
          <p className="text-sm font-bold text-ink">{ar ? 'جلساتك السابقة' : 'Your previous sessions'}</p>
          <ul
            className="mt-2.5 grid gap-2.5"
            role="radiogroup"
            aria-label={ar ? 'جلساتك السابقة' : 'Your previous sessions'}
          >
            {sessions.map((s) => {
              const isSelected = selected === s.referenceId;
              return (
                <li key={s.referenceId}>
                  <label
                    className={`flex min-h-[56px] cursor-pointer items-start gap-3 rounded-control border p-3.5 transition-[background-color,border-color] duration-150 ${
                      isSelected
                        ? 'border-primary-strong bg-selected'
                        : 'border-border bg-field/60 hover:border-border-strong hover:bg-elevated/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="own-session"
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary-strong)]"
                      checked={isSelected}
                      onChange={() => {
                        setSelected(s.referenceId);
                        setOutcome(null);
                        setStaleNote(false);
                      }}
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <strong className="block break-words font-bold text-ink">
                        {ar ? s.lessonTitleAr || s.lessonTitleEn : s.lessonTitleEn || s.lessonTitleAr}
                      </strong>
                      <span className="mt-0.5 block text-xs font-medium text-muted">
                        {ar ? s.courseTitleAr || s.courseTitleEn : s.courseTitleEn || s.courseTitleAr}
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <IconClock size={12} />
                          <span>{formatDateTime(s.createdAt, lang)}</span>
                        </span>
                        <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-ink">
                          {s.status}
                          {s.terminationStatus ? ` / ${s.terminationStatus}` : ''}
                        </span>
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 flex items-start gap-2 rounded-control border border-border/80 bg-field/50 px-3 py-2.5 text-xs leading-relaxed text-muted sm:text-sm">
            <IconInfo size={16} className="mt-0.5 shrink-0 text-primary-strong" />
            <span>
              {ar
                ? 'قفل الجلسة ممكن يوقّف التشغيل على الجهاز التاني، بس مش هيأثر على تقدّمك أو اختباراتك اللي نجحت فيها.'
                : 'Ending the session may interrupt its playback elsewhere. Your progress and passes are preserved.'}
            </span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <Button
              variant="secondary"
              disabled={!selected || ending}
              disabledReason={
                ending
                  ? undefined
                  : {
                      ar: 'اختار جلسة من القائمة عشان تقفلها.',
                      en: 'Choose a session from the list to end it.',
                    }
              }
              onClick={() => void endSelected()}
            >
              {ending
                ? ar
                  ? 'جاري قفل الجلسة…'
                  : 'Ending…'
                : ar
                  ? 'إنهاء الجلسة المحددة'
                  : 'End selected session'}
            </Button>
            {outcome === 'queued' ? (
              <Button variant="secondary" disabled={checking || loading} onClick={checkStatus}>
                {checking || loading
                  ? ar
                    ? 'جاري الفحص…'
                    : 'Checking…'
                  : ar
                    ? 'تحديث الحالة'
                    : 'Check status'}
              </Button>
            ) : null}
          </div>
          {outcome === 'ended' ? (
            <div className="mt-3 space-y-2.5">
              <Notice kind="success">
                {ar
                  ? 'تم قفل الجلسة وتأكيدها. تقدر تشغّل الفيديو دلوقتي.'
                  : 'Closed and confirmed. You can start playback again.'}
              </Notice>
              <div>
                <Button variant="primary" onClick={onRecovered}>
                  <IconPlay size={16} />
                  <span>{ar ? 'شغّل الفيديو تاني' : 'Start playback again'}</span>
                </Button>
              </div>
            </div>
          ) : null}
          {outcome === 'queued' ? (
            <div className="mt-3">
              <Notice kind="info">
                {ar
                  ? 'بعتنا طلب قفل الجلسة وهنحاول نأكده تلقائيًا. استنّى لحد ما يتأكد الأول قبل ما تشغّل الفيديو تاني.'
                  : 'Closure requested and will be retried automatically. Do not start playback until confirmed.'}
              </Notice>
            </div>
          ) : null}
          {outcome === 'noop' ? (
            <div className="mt-3">
              <Notice kind="info">
                {ar
                  ? 'ما اتقفلش حاجة: الجلسة مقفولة بالفعل أو ما قدرناش نأكدها. حدّثنا القائمة — اختار جلسة لسه بحالة ACTIVE.'
                  : 'Nothing was ended: the session was already closed or could not be confirmed. The list was refreshed — select a session that still shows ACTIVE.'}
              </Notice>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
