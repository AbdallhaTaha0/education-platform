/**
 * Explicit own-session recovery.
 *
 * Truthfulness contract preserved:
 * - Playback restarts ONLY after a CONFIRMED closure (`CONFIRMED` response or
 *   refreshed `TERMINATED` / `COMPLETED` state).
 * - QUEUED stays pending until confirmed on refresh.
 * - NOOP reconciles with a refresh and never fakes closure.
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
  return date.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function isConfirmedClosed(session: OwnSession): boolean {
  return session.status === 'TERMINATED' || session.terminationStatus === 'COMPLETED';
}

function statusLabel(session: OwnSession, ar: boolean): string {
  if (isConfirmedClosed(session)) return ar ? 'منتهية' : 'Ended';
  if (session.terminationStatus === 'PENDING' || session.status === 'ENDED') {
    return ar ? 'جاري الإغلاق' : 'Closing';
  }
  return ar ? 'نشطة' : 'Active';
}

type Outcome = 'ended' | 'queued' | 'noop' | null;

export function OwnSessionRecovery({ onRecovered }: { onRecovered: () => void }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [sessions, setSessions] = useState<OwnSession[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [endingId, setEndingId] = useState<string | null>(null);
  const [endingAll, setEndingAll] = useState(false);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const listSeq = useRef(0);
  const trackedRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  const reload = useCallback(() => {
    const seq = listSeq.current + 1;
    listSeq.current = seq;
    setLoading(true);
    setError(false);
    learningApi
      .listOwnSessions()
      .then((body) => {
        if (seq !== listSeq.current) return;
        setSessions(body.sessions);
        setLoading(false);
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
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const activeSessions = (sessions ?? []).filter((s) => !isConfirmedClosed(s));
  const pastSessions = (sessions ?? []).filter((s) => isConfirmedClosed(s));

  const endOne = useCallback(
    async (referenceId: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setEndingId(referenceId);
      setOutcome(null);
      setError(false);
      try {
        const res = await learningApi.endPlayback(referenceId);
        if (res.closure === 'CONFIRMED') {
          trackedRef.current = null;
          setOutcome('ended');
          const remaining = activeSessions.filter((s) => s.referenceId !== referenceId);
          if (remaining.length === 0) {
            onRecovered();
            return;
          }
        } else if (res.closure === 'QUEUED') {
          trackedRef.current = referenceId;
          setOutcome('queued');
        } else {
          trackedRef.current = null;
          setOutcome('noop');
        }
        reload();
      } catch {
        setError(true);
      } finally {
        busyRef.current = false;
        setEndingId(null);
      }
    },
    [activeSessions, onRecovered, reload],
  );

  const endAllAndPlay = useCallback(async () => {
    if (busyRef.current || activeSessions.length === 0) return;
    busyRef.current = true;
    setEndingAll(true);
    setOutcome(null);
    setError(false);
    try {
      let anyQueued = false;
      let anyConfirmed = false;
      for (const session of activeSessions) {
        const res = await learningApi.endPlayback(session.referenceId);
        if (res.closure === 'CONFIRMED') {
          anyConfirmed = true;
        } else if (res.closure === 'QUEUED') {
          anyQueued = true;
          trackedRef.current = session.referenceId;
        }
      }
      if (anyConfirmed && !anyQueued) {
        trackedRef.current = null;
        setOutcome('ended');
        onRecovered();
        return;
      }
      setOutcome(anyQueued ? 'queued' : 'noop');
      reload();
    } catch {
      setError(true);
    } finally {
      busyRef.current = false;
      setEndingAll(false);
    }
  }, [activeSessions, onRecovered, reload]);

  const checkStatus = useCallback(() => {
    setChecking(true);
    reload();
    window.setTimeout(() => setChecking(false), 0);
  }, [reload]);

  const busy = endingAll || endingId !== null;

  return (
    <section
      aria-label={ar ? 'الجلسات النشطة' : 'Active playback sessions'}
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
            {ar ? 'الفيديو مفتوح في جلسة تانية' : 'Playback is open in another session'}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {ar
              ? 'اقفل الجلسة النشطة عشان تشغّل الفيديو هنا فورًا. تقدّمك واختباراتك محفوظين بالكامل.'
              : 'Close the active session below to resume playback here immediately. Your progress and passes are preserved.'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="mt-4">
          <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
        </div>
      ) : null}

      {error ? (
        <div className="mt-4 space-y-2">
          <Notice kind="error">
            {ar ? 'ما قدرناش نحمّل الجلسات دلوقتي. جرّب تاني.' : 'Could not load sessions. Please retry.'}
          </Notice>
          <Button variant="secondary" size="sm" onClick={reload}>
            {ar ? 'إعادة المحاولة' : 'Retry'}
          </Button>
        </div>
      ) : null}

      {!loading && sessions !== null ? (
        <div className="mt-4 space-y-4">
          {activeSessions.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-success-fg/35 bg-success-bg/50 px-4 py-3">
              <p className="text-sm font-semibold text-success-fg">
                {ar
                  ? 'مفيش جلسات نشطة دلوقتي — تقدر تشغّل الفيديو فورًا.'
                  : 'No active sessions remain — you can start playback now.'}
              </p>
              <Button onClick={onRecovered}>
                <IconPlay size={16} />
                <span>{ar ? 'تشغيل الفيديو' : 'Start playback'}</span>
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">
                  {ar
                    ? `الجلسات النشطة (${activeSessions.length})`
                    : `Active sessions (${activeSessions.length})`}
                </p>
                <Button disabled={busy} onClick={() => void endAllAndPlay()}>
                  <IconPlay size={16} />
                  <span>
                    {endingAll
                      ? ar
                        ? 'جاري إغلاق الجلسات…'
                        : 'Closing sessions…'
                      : activeSessions.length > 1
                        ? ar
                          ? 'إغلاق كل الجلسات النشطة وتشغيل الفيديو'
                          : 'Close all active sessions & play'
                        : ar
                          ? 'إغلاق الجلسة وتشغيل الفيديو'
                          : 'Close session & play'}
                  </span>
                </Button>
              </div>

              <ul className="grid gap-2.5" aria-label={ar ? 'الجلسات النشطة' : 'Active sessions'}>
                {activeSessions.map((s) => {
                  const isEndingThis = endingId === s.referenceId;
                  return (
                    <li
                      key={s.referenceId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border bg-field/60 p-3.5"
                    >
                      <div className="min-w-0 flex-1 text-sm">
                        <strong className="block break-words font-bold text-ink">
                          {ar ? s.lessonTitleAr || s.lessonTitleEn : s.lessonTitleEn || s.lessonTitleAr}
                        </strong>
                        <span className="mt-0.5 block text-xs font-medium text-muted">
                          {ar ? s.courseTitleAr || s.courseTitleEn : s.courseTitleEn || s.courseTitleAr}
                        </span>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <IconClock size={12} />
                            <span>{formatDateTime(s.createdAt, lang)}</span>
                          </span>
                          <span className="rounded-full border border-pending-fg/40 bg-pending-bg px-2 py-0.5 text-[11px] font-bold text-pending-fg">
                            {statusLabel(s, ar)}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => void endOne(s.referenceId)}
                      >
                        {isEndingThis
                          ? ar
                            ? 'جاري الإغلاق…'
                            : 'Closing…'
                          : ar
                            ? 'إنهاء'
                            : 'End'}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {outcome === 'queued' ? (
            <div className="space-y-2.5">
              <Notice kind="info">
                {ar
                  ? 'طلب قفل الجلسة اتسجّل وجاري تأكيده. اضغط تحديث الحالة بعد لحظة.'
                  : 'Session closure is queued and awaiting confirmation. Check status in a moment.'}
              </Notice>
              <Button variant="secondary" size="sm" disabled={checking || loading} onClick={checkStatus}>
                {checking || loading
                  ? ar
                    ? 'جاري الفحص…'
                    : 'Checking…'
                  : ar
                    ? 'تحديث الحالة'
                    : 'Check status'}
              </Button>
            </div>
          ) : null}

          {outcome === 'ended' ? (
            <div className="space-y-2.5">
              <Notice kind="success">
                {ar
                  ? 'تم قفل الجلسة وتأكيدها. تقدر تشغّل الفيديو دلوقتي.'
                  : 'Closed and confirmed. You can start playback again.'}
              </Notice>
              <Button onClick={onRecovered}>
                <IconPlay size={16} />
                <span>{ar ? 'تشغيل الفيديو تاني' : 'Start playback again'}</span>
              </Button>
            </div>
          ) : null}

          {outcome === 'noop' ? (
            <Notice kind="info">
              {ar
                ? 'الجلسة دي مقفولة بالفعل. حدّثنا القائمة.'
                : 'That session was already closed. The list has been refreshed.'}
            </Notice>
          ) : null}

          {pastSessions.length > 0 ? (
            <details className="rounded-control border border-border/70 bg-field/40 px-3.5 py-1">
              <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-bold text-muted">
                {ar
                  ? `عرض الجلسات المنتهية السابقة (${pastSessions.length})`
                  : `Show previous ended sessions (${pastSessions.length})`}
              </summary>
              <ul className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2.5 text-xs text-muted">
                {pastSessions.map((s) => (
                  <li key={s.referenceId} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {ar ? s.lessonTitleAr || s.lessonTitleEn : s.lessonTitleEn || s.lessonTitleAr}
                    </span>
                    <span className="tabular-nums">{formatDateTime(s.createdAt, lang)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <IconInfo size={14} className="mt-0.5 shrink-0 text-primary-strong" />
            <span>
              {ar
                ? 'قفل الجلسة ممكن يوقّف التشغيل على الجهاز التاني، بس مش هيأثر على تقدّمك أو اختباراتك.'
                : 'Ending a session may stop playback on another device without affecting your progress.'}
            </span>
          </p>
        </div>
      ) : null}
    </section>
  );
}
