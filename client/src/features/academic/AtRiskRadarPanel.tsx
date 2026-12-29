import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../auth';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { IconAlert, IconCheck, IconCopy, IconShare } from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { useLang } from '../../i18n';

interface AtRiskItem {
  studentId: string;
  displayName: string;
  schoolYear: string | null;
  courseId: string;
  courseTitleAr: string;
  courseTitleEn: string;
  parentPhone: string | null;
  whatsappUrl: string | null;
  messageAr: string;
  reasons: Array<'INACTIVE' | 'FAILED_ASSESSMENT'>;
  failedCount: number;
  expiresAt: string | null;
}

export function AtRiskRadarPanel({
  onTotalChange,
}: {
  onTotalChange?: (total: number) => void;
} = {}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [inactiveDays, setInactiveDays] = useState(7);
  const [items, setItems] = useState<AtRiskItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const onTotalChangeRef = useRef(onTotalChange);
  onTotalChangeRef.current = onTotalChange;

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { inactiveDays: number; total: number; items: AtRiskItem[] } }>(
        `/admin/ops/at-risk-students?inactiveDays=${inactiveDays}&limit=50`,
      );
      if (seq !== loadSeqRef.current) return;
      setItems(res.data.items);
      setTotal(res.data.total);
      onTotalChangeRef.current?.(res.data.total);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setError(ar ? 'تعذّر تحميل قائمة الطلاب المعرّضين للانقطاع.' : 'Could not load at-risk students.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [inactiveDays, ar]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="space-y-4 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title flex items-center gap-2 text-ink">
            <IconAlert size={18} className="text-pending-fg" />
            <span>{ar ? 'رادار الطلاب المعرّضين للانقطاع' : 'At-Risk Student Radar'}</span>
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {ar
              ? `إجمالي الحالات التي تحتاج متابعة: ${total}`
              : `Total students needing follow-up: ${total}`}
          </p>
        </div>
        <div
          className="flex items-center gap-2"
          role="group"
          aria-label={ar ? 'تصفية مدة عدم النشاط' : 'Inactivity window filter'}
        >
          {[7, 14, 30].map((d) => (
            <Button
              key={d}
              size="sm"
              aria-pressed={inactiveDays === d}
              variant={inactiveDays === d ? 'admin' : 'secondary'}
              onClick={() => setInactiveDays(d)}
            >
              {ar ? `${d} أيام` : `${d}d`}
            </Button>
          ))}
        </div>
      </div>

      {loading ? <Loading text={ar ? 'جاري التحليل...' : 'Scanning...'} /> : null}
      {!loading && error ? <Notice kind="error" inline>{error}</Notice> : null}
      {!loading && !error && items.length === 0 ? (
        <Card className="rounded-2xl !p-5 text-sm font-semibold text-success-fg">
          {ar ? 'ممتاز! لا يوجد طلاب غير نشطين في هذه الفترة.' : 'Great! No at-risk students in this window.'}
        </Card>
      ) : null}

      <div className="space-y-2.5">
        {items.map((item) => {
          const key = `${item.studentId}:${item.courseId}`;
          return (
            <Card key={key} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl !p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-extrabold text-ink">{item.displayName}</p>
                <p className="text-xs text-muted">{ar ? item.courseTitleAr : item.courseTitleEn}</p>
                <div className="flex flex-wrap gap-1.5">
                  {item.reasons.includes('INACTIVE') ? (
                    <span className="rounded-full bg-pending-bg px-2 py-0.5 text-[11px] font-bold text-pending-fg">
                      {ar ? `غير نشط +${inactiveDays} أيام` : `Inactive ${inactiveDays}d+`}
                    </span>
                  ) : null}
                  {item.reasons.includes('FAILED_ASSESSMENT') ? (
                    <span className="rounded-full bg-error-bg px-2 py-0.5 text-[11px] font-bold text-error-fg">
                      {ar ? `اختبارات تحتاج مراجعة: ${item.failedCount}` : `Failed attempts: ${item.failedCount}`}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      if (!navigator.clipboard?.writeText) return;
                      await navigator.clipboard.writeText(item.messageAr);
                      setCopiedKey(key);
                      setTimeout(() => setCopiedKey(null), 2000);
                    } catch {
                      // Clipboard unavailable.
                    }
                  }}
                >
                  {copiedKey === key ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  <span>{copiedKey === key ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ الرسالة' : 'Copy msg'}</span>
                </Button>
                {item.whatsappUrl ? (
                  <a
                    href={item.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-success-bg px-3 text-xs font-bold text-success-fg hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <IconShare size={14} />
                    <span>{ar ? 'واتساب ولي الأمر' : 'WhatsApp parent'}</span>
                  </a>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
