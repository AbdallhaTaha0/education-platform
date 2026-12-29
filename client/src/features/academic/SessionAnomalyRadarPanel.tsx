import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../auth';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { IconAlert } from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { useLang } from '../../i18n';
import {
  anomalyReasonLabel,
  SessionTimelineDialog,
  type AnomalyReasonCode,
} from './SessionTimelineDialog';

export interface SessionAnomalyItem {
  studentId: string;
  displayName: string;
  email: string;
  phone: string;
  schoolYear: string | null;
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
  lastSeenAt: string | null;
  dismissedUntil: string | null;
  lastWarnedAt: string | null;
  lastAlertedAt: string | null;
  note: string | null;
}

interface RadarPayload {
  windowDays: number;
  summary: {
    totalFlagged: number;
    highCount: number;
    mediumCount: number;
  };
  items: SessionAnomalyItem[];
}

function readHashQueryParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  if (qIdx === -1) return null;
  const params = new URLSearchParams(hash.slice(qIdx + 1));
  return params.get(name);
}

function readAnomalyStudentIdFromHash(): string | null {
  const id = readHashQueryParam('anomalyStudent');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function SessionAnomalyRadarPanel({
  onSummaryChange,
}: {
  onSummaryChange?: (summary: { highCount: number; totalFlagged: number }) => void;
} = {}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [windowDays, setWindowDays] = useState<1 | 7 | 14>(7);
  const [highOnly, setHighOnly] = useState(false);
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [data, setData] = useState<RadarPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [timelineStudentId, setTimelineStudentId] = useState<string | null>(
    readAnomalyStudentIdFromHash,
  );
  const [confirmWarn, setConfirmWarn] = useState<SessionAnomalyItem | null>(null);
  const [confirmDismiss, setConfirmDismiss] = useState<SessionAnomalyItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const onSummaryChangeRef = useRef(onSummaryChange);
  onSummaryChangeRef.current = onSummaryChange;

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setHasError(false);
    try {
      const minScore = highOnly ? 65 : 40;
      const res = await apiFetch<{ data: RadarPayload }>(
        `/admin/ops/session-anomalies?windowDays=${windowDays}&minScore=${minScore}&includeDismissed=${includeDismissed ? 'true' : 'false'}&limit=50`,
        { retryOnAuth: true },
      );
      if (seq !== loadSeqRef.current) return;
      setData(res.data);
      onSummaryChangeRef.current?.({
        highCount: res.data.summary.highCount,
        totalFlagged: res.data.summary.totalFlagged,
      });
    } catch {
      if (seq !== loadSeqRef.current) return;
      setHasError(true);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [windowDays, highOnly, includeDismissed]);

  useEffect(() => {
    void load();
  }, [load]);

  // React to notification deep links & command palette ?focus=security even when already on #/admin/analytics.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromHash = () => {
      const studentId = readAnomalyStudentIdFromHash();
      if (studentId) setTimelineStudentId(studentId);
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const sendWarning = async (item: SessionAnomalyItem) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(item.studentId);
    setFeedback(null);
    try {
      await apiFetch(`/admin/ops/session-anomalies/${encodeURIComponent(item.studentId)}/warn`, {
        method: 'POST',
        retryOnAuth: true,
      });
      setFeedback({
        kind: 'success',
        text: ar
          ? `تم إرسال تنبيه أمان للطالب ${item.displayName}.`
          : `Security warning sent to ${item.displayName}.`,
      });
      await load();
    } catch {
      setFeedback({
        kind: 'error',
        text: ar ? 'تعذّر إرسال التنبيه.' : 'Could not send warning.',
      });
    } finally {
      busyRef.current = false;
      setBusyId(null);
      setConfirmWarn(null);
    }
  };

  const dismissStudent = async (item: SessionAnomalyItem) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(item.studentId);
    setFeedback(null);
    try {
      await apiFetch(`/admin/ops/session-anomalies/${encodeURIComponent(item.studentId)}/dismiss`, {
        method: 'POST',
        body: { days: 30 },
        retryOnAuth: true,
      });
      setFeedback({
        kind: 'success',
        text: ar
          ? `تم استبعاد ${item.displayName} من الرادار لمدة 30 يوماً.`
          : `Dismissed ${item.displayName} from the radar for 30 days.`,
      });
      await load();
    } catch {
      setFeedback({
        kind: 'error',
        text: ar ? 'تعذّر تحديث حالة الاستبعاد.' : 'Could not dismiss student.',
      });
    } finally {
      busyRef.current = false;
      setBusyId(null);
      setConfirmDismiss(null);
    }
  };

  return (
    <section
      ref={sectionRef}
      id="session-anomaly-radar"
      data-testid="session-anomaly-radar"
      className="space-y-4 text-start"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title flex items-center gap-2 text-ink">
            <IconAlert size={18} className="text-error-fg" />
            <span>
              {ar ? 'رادار الأمان ومشاركة الحسابات' : 'Account-Sharing Security Radar'}
            </span>
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {data
              ? ar
                ? `حالات عالية الخطورة: ${data.summary.highCount} · متوسطة: ${data.summary.mediumCount} (بدون تجميد تلقائي)`
                : `High risk: ${data.summary.highCount} · Medium: ${data.summary.mediumCount} (manual review only)`
              : ar
                ? 'تحليل الجلسات والأجهزة المتكررة لرصد مشاركة الحسابات بدون التأثير على الطلاب الملتزمين.'
                : 'Monitors repeated devices and session kicks to flag account sharing without affecting honest students.'}
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={ar ? 'تصفية رادار الأمان' : 'Security radar filters'}
        >
          {([1, 7, 14] as const).map((d) => (
            <Button
              key={d}
              size="sm"
              aria-pressed={windowDays === d}
              variant={windowDays === d ? 'admin' : 'secondary'}
              onClick={() => setWindowDays(d)}
            >
              {ar ? (d === 1 ? '24 ساعة' : `${d} أيام`) : d === 1 ? '24h' : `${d}d`}
            </Button>
          ))}
          <Button
            size="sm"
            aria-pressed={highOnly}
            variant={highOnly ? 'admin' : 'secondary'}
            onClick={() => setHighOnly((v) => !v)}
          >
            {ar ? 'عالي فقط' : 'High only'}
          </Button>
          <Button
            size="sm"
            aria-pressed={includeDismissed}
            variant={includeDismissed ? 'admin' : 'secondary'}
            onClick={() => setIncludeDismissed((v) => !v)}
          >
            {ar ? 'إظهار المستبعدين' : 'Show dismissed'}
          </Button>
        </div>
      </div>

      {feedback ? <Notice kind={feedback.kind}>{feedback.text}</Notice> : null}
      {hasError ? (
        <Notice kind="error">
          {ar
            ? 'تعذّر تحميل رادار مشاركة الحسابات.'
            : 'Could not load session anomaly radar.'}
        </Notice>
      ) : null}
      {loading ? <Loading text={ar ? 'جاري فحص الجلسات…' : 'Scanning sessions…'} /> : null}

      {!loading && data && data.items.length === 0 ? (
        <Card className="rounded-2xl !p-4 text-sm text-muted">
          {ar
            ? 'لا توجد حالات مشاركة حسابات مشبوهة خلال هذه الفترة.'
            : 'No suspicious account-sharing patterns detected in this window.'}
        </Card>
      ) : null}

      {!loading && data && data.items.length > 0 ? (
        <div className="space-y-3">
          {data.items.map((item) => (
            <Card key={item.studentId} className="rounded-2xl !p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-ink">{item.displayName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                        item.band === 'HIGH'
                          ? 'bg-error-bg text-error-fg'
                          : 'bg-pending-bg text-pending-fg'
                      }`}
                    >
                      {item.score}/100 ({item.band})
                    </span>
                    {item.dismissedUntil ? (
                      <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] font-bold text-muted">
                        {ar ? 'مستبعد مؤقتاً' : 'Dismissed'}
                      </span>
                    ) : null}
                    {item.lastWarnedAt ? (
                      <span className="rounded-full bg-info-bg px-2 py-0.5 text-[11px] font-bold text-info-fg">
                        {ar ? 'تم إرسال تنبيه' : 'Warned'}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted">
                    <bdi dir="ltr">{item.email}</bdi> ·{' '}
                    <span className="tabular-nums">{item.metrics.forcedKicks24h}</span>{' '}
                    {ar ? 'إخراج/24س' : 'kicks/24h'} ·{' '}
                    <span className="tabular-nums">{item.metrics.distinctDevices}</span>{' '}
                    {ar ? 'أجهزة' : 'devices'} ·{' '}
                    <span className="tabular-nums">{item.metrics.distinctAsns}</span>{' '}
                    {ar ? 'شبكات' : 'ISPs'}
                    {item.metrics.playbackPingPongs > 0 ? (
                      <>
                        {' · '}
                        <span className="tabular-nums">{item.metrics.playbackPingPongs}</span>{' '}
                        {ar ? 'تبادل مشاهدة' : 'ping-pongs'}
                      </>
                    ) : null}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {item.reasons.map((reason) => (
                      <span
                        key={reason}
                        className="rounded-full border border-border bg-elevated px-2 py-0.5 text-[11px] font-semibold text-ink"
                      >
                        {anomalyReasonLabel(reason, ar)}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setTimelineStudentId(item.studentId)}
                  >
                    {ar ? 'عرض السجل' : 'Inspect timeline'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === item.studentId}
                    onClick={() => setConfirmWarn(item)}
                  >
                    {ar ? 'إرسال تنبيه' : 'Send warning'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === item.studentId}
                    onClick={() => setConfirmDismiss(item)}
                  >
                    {ar ? 'استبعاد 30 يوماً' : 'Dismiss 30d'}
                  </Button>
                  <a
                    href="#/admin/students"
                    className="inline-flex min-h-[44px] items-center rounded-lg border border-border px-3 text-xs font-bold text-ink hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    {ar ? 'ملف الطالب' : 'Student profile'}
                  </a>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      <SessionTimelineDialog
        studentId={timelineStudentId}
        windowDays={windowDays}
        onClose={() => setTimelineStudentId(null)}
      />

      <ConfirmDialog
        open={confirmWarn !== null}
        title={ar ? 'إرسال تنبيه أمان للطالب' : 'Send security warning'}
        body={
          confirmWarn
            ? ar
              ? `سيتم إرسال إشعار لطيف للطالب ${confirmWarn.displayName} لتذكيره بأن الحساب شخصي لطالب واحد فقط.`
              : `This will send a polite in-app notification to ${confirmWarn.displayName} reminding them that accounts are personal.`
            : ''
        }
        confirmLabel={
          busyId !== null
            ? ar
              ? 'جاري الإرسال…'
              : 'Sending…'
            : ar
              ? 'إرسال التنبيه'
              : 'Send warning'
        }
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onCancel={() => {
          if (!busyRef.current) setConfirmWarn(null);
        }}
        onConfirm={() => {
          if (confirmWarn && !busyRef.current) void sendWarning(confirmWarn);
        }}
      />

      <ConfirmDialog
        open={confirmDismiss !== null}
        title={ar ? 'استبعاد الطالب من الرادار' : 'Dismiss student from radar'}
        body={
          confirmDismiss
            ? ar
              ? `سيتم إخفاء ${confirmDismiss.displayName} وإيقاف تنبيهات الأمان التلقائية له لمدة 30 يوماً.`
              : `${confirmDismiss.displayName} will be hidden and automatic admin alerts muted for 30 days.`
            : ''
        }
        confirmLabel={
          busyId !== null
            ? ar
              ? 'جاري الحفظ…'
              : 'Saving…'
            : ar
              ? 'استبعاد 30 يوماً'
              : 'Dismiss 30d'
        }
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onCancel={() => {
          if (!busyRef.current) setConfirmDismiss(null);
        }}
        onConfirm={() => {
          if (confirmDismiss && !busyRef.current) void dismissStudent(confirmDismiss);
        }}
      />
    </section>
  );
}
