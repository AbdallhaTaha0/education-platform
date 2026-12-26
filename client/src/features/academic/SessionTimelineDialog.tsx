import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../auth';
import { Button } from '../../components/ui/Button';
import { Loading, Notice } from '../../components/ui/Notice';
import { useModalKeyboard } from '../../components/ui/useModalKeyboard';
import { useLang } from '../../i18n';

export type AnomalyReasonCode =
  | 'HIGH_KICK_VELOCITY'
  | 'MULTI_DEVICE'
  | 'MULTI_ISP_CHURN'
  | 'PLAYBACK_PING_PONG'
  | 'MULTI_COUNTRY';

export interface TimelineEntry {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  kickedByNewLogin: boolean;
  deviceClass: string | null;
  deviceSignature: string | null;
  cfAsn: number | null;
  cfCountry: string | null;
  cfCity: string | null;
  hadPlayback: boolean;
}

export interface TimelinePayload {
  student: {
    id: string;
    displayName: string;
    email: string;
    phone: string;
    schoolYear: string | null;
    disabledAt: string | null;
  };
  windowDays: number;
  score: number;
  band: 'HIGH' | 'MEDIUM' | 'LOW';
  reasons: AnomalyReasonCode[];
  metrics: {
    forcedKicks24h: number;
    forcedKicksWindow: number;
    distinctDevices: number;
    distinctAsns: number;
    distinctCountries: number;
    playbackPingPongs: number;
    totalSessions: number;
  };
  review: {
    dismissedUntil: string | null;
    lastWarnedAt: string | null;
    lastAlertedAt: string | null;
    note: string | null;
  } | null;
  timeline: TimelineEntry[];
}

export function anomalyReasonLabel(reason: AnomalyReasonCode, ar: boolean): string {
  switch (reason) {
    case 'HIGH_KICK_VELOCITY':
      return ar ? 'تكرار إخراج الجلسات' : 'High session kicks';
    case 'MULTI_DEVICE':
      return ar ? 'تعدد الأجهزة' : 'Multiple devices';
    case 'MULTI_ISP_CHURN':
      return ar ? 'تعدد شبكات الإنترنت' : 'Multiple ISPs';
    case 'PLAYBACK_PING_PONG':
      return ar ? 'تبادل مشاهدة سريع' : 'Playback ping-pong';
    case 'MULTI_COUNTRY':
      return ar ? 'دول متعددة خلال ساعات' : 'Multiple countries';
  }
}

export function SessionTimelineDialog({
  studentId,
  windowDays,
  onClose,
}: {
  studentId: string | null;
  windowDays: number;
  onClose: () => void;
}): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const dialogRef = useRef<HTMLDivElement>(null);
  const open = studentId !== null;
  useModalKeyboard(open, onClose, dialogRef);

  const [data, setData] = useState<TimelinePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!studentId) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setHasError(false);
    apiFetch<{ data: TimelinePayload }>(
      `/admin/ops/session-anomalies/${encodeURIComponent(studentId)}/timeline?windowDays=${windowDays}`,
      { retryOnAuth: true },
    )
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch(() => {
        if (active) setHasError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, windowDays]);

  if (!studentId) return null;

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleString(ar ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
      role="dialog"
      aria-modal="true"
      aria-label={ar ? 'سجل جلسات الدخول' : 'Session login timeline'}
      data-testid="session-timeline-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-surface p-5 text-start shadow-lift focus:outline-none"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h3 className="text-lg font-extrabold text-ink">
              {data ? data.student.displayName : ar ? 'سجل جلسات الطالب' : 'Student session timeline'}
            </h3>
            {data ? (
              <p className="mt-0.5 text-xs text-muted">
                <bdi dir="ltr">{data.student.email}</bdi> · <bdi dir="ltr">{data.student.phone}</bdi>
              </p>
            ) : null}
          </div>
          <Button size="sm" variant="secondary" data-dialog-initial onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </Button>
        </div>

        <div className="mt-4 space-y-4">
          {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}
          {hasError ? (
            <Notice kind="error">
              {ar ? 'تعذّر تحميل سجل الجلسات.' : 'Could not load session timeline.'}
            </Notice>
          ) : null}

          {data ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-extrabold tabular-nums ${
                    data.band === 'HIGH'
                      ? 'bg-error-bg text-error-fg'
                      : data.band === 'MEDIUM'
                        ? 'bg-pending-bg text-pending-fg'
                        : 'bg-success-bg text-success-fg'
                  }`}
                >
                  {ar ? `درجة الخطورة: ${data.score}/100` : `Risk Score: ${data.score}/100`}
                </span>
                {data.reasons.map((r) => (
                  <span
                    key={r}
                    className="rounded-full border border-border bg-elevated px-2.5 py-1 text-[11px] font-bold text-ink"
                  >
                    {anomalyReasonLabel(r, ar)}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-xl border border-border bg-elevated p-2.5">
                  <p className="text-muted">{ar ? 'إخراج خلال 24س' : 'Kicks (24h)'}</p>
                  <p className="mt-0.5 text-base font-extrabold text-ink tabular-nums">
                    {data.metrics.forcedKicks24h}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-elevated p-2.5">
                  <p className="text-muted">{ar ? 'أجهزة مختلفة' : 'Devices'}</p>
                  <p className="mt-0.5 text-base font-extrabold text-ink tabular-nums">
                    {data.metrics.distinctDevices}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-elevated p-2.5">
                  <p className="text-muted">{ar ? 'شبكات (ASN)' : 'ISPs (ASN)'}</p>
                  <p className="mt-0.5 text-base font-extrabold text-ink tabular-nums">
                    {data.metrics.distinctAsns}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-elevated p-2.5">
                  <p className="text-muted">{ar ? 'تبادل مشاهدة' : 'Ping-pongs'}</p>
                  <p className="mt-0.5 text-base font-extrabold text-ink tabular-nums">
                    {data.metrics.playbackPingPongs}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {data.timeline.length === 0 ? (
                  <p className="text-sm text-muted">
                    {ar ? 'لا توجد جلسات مسجلة خلال هذه الفترة.' : 'No sessions recorded in this window.'}
                  </p>
                ) : (
                  data.timeline.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <p className="font-bold text-ink">
                          <bdi dir="ltr">{s.deviceSignature ?? (ar ? 'جهاز غير محدد' : 'unknown device')}</bdi>
                        </p>
                        <p className="text-muted">
                          {formatTime(s.createdAt)}
                          {s.cfCity || s.cfCountry || s.cfAsn ? (
                            <>
                              {' · '}
                              <bdi dir="ltr">
                                {[s.cfCity, s.cfCountry, s.cfAsn ? `AS${s.cfAsn}` : null]
                                  .filter(Boolean)
                                  .join(', ')}
                              </bdi>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {s.hadPlayback ? (
                          <span className="rounded-full bg-info-bg px-2 py-0.5 text-[11px] font-bold text-info-fg">
                            {ar ? 'مشاهدة فيديو' : 'Playback'}
                          </span>
                        ) : null}
                        {s.kickedByNewLogin ? (
                          <span className="rounded-full bg-error-bg px-2 py-0.5 text-[11px] font-bold text-error-fg">
                            {ar ? 'أُخرج بدخول جديد' : 'Kicked by new login'}
                          </span>
                        ) : s.revokedAt ? (
                          <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] font-semibold text-muted">
                            {s.revokeReason ?? (ar ? 'منتهية' : 'Ended')}
                          </span>
                        ) : (
                          <span className="rounded-full bg-success-bg px-2 py-0.5 text-[11px] font-bold text-success-fg">
                            {ar ? 'نشطة' : 'Active'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
