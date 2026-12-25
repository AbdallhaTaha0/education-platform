import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../../../auth';
import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { textInputClassName } from '../../../components/ui/Field';
import { Loading, Notice } from '../../../components/ui/Notice';
import { formatNumber } from '../../../utils/format';
import { AuditEventsView } from './AuditEventsView';
import { AUDIT_QUICK_FILTERS, normalizeAuditQuery } from './auditMeta';
import { useOpsExport } from './useOpsExport';
import { type AuditRow } from './types';

export function AuditSection({ ar }: { ar: boolean }): JSX.Element {
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [appliedAuditFilter, setAppliedAuditFilter] = useState('');
  const [auditEntityType, setAuditEntityType] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditCursors, setAuditCursors] = useState<Array<string | null>>([null]);
  const [auditNextCursor, setAuditNextCursor] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const { exportBusy, downloadExport } = useOpsExport(
    ar,
    (text) => setMsg({ kind: 'error', text }),
    () => setMsg(null),
  );
  const requestSeq = useRef(0);
  const auditCursor = auditCursors[auditCursors.length - 1] ?? null;

  const loadAudit = useCallback(
    async (filterValue: string, cursorValue: string | null = null) => {
      const reqId = ++requestSeq.current;
      setAuditBusy(true);
      setMsg(null);
      try {
        const params = new URLSearchParams({ limit: '40' });
        const normalized = normalizeAuditQuery(filterValue);
        if (normalized) params.set('action', normalized);
        if (auditEntityType) params.set('entityType', auditEntityType);
        if (auditFrom) params.set('from', auditFrom);
        if (auditTo) params.set('to', auditTo);
        if (cursorValue) params.set('cursor', cursorValue);
        const res = await apiFetch<{ data: { events: AuditRow[]; nextCursor?: string | null } }>(
          `/admin/ops/audit-logs?${params.toString()}`,
          { retryOnAuth: true },
        );
        if (reqId !== requestSeq.current) return;
        setAuditEvents(res.data.events);
        setAuditNextCursor(res.data.nextCursor ?? null);
        setAuditLoaded(true);
      } catch {
        if (reqId !== requestSeq.current) return;
        setMsg({
          kind: 'error',
          text: ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.',
        });
      } finally {
        if (reqId === requestSeq.current) setAuditBusy(false);
      }
    },
    [ar, auditEntityType, auditFrom, auditTo],
  );

  useEffect(() => {
    void loadAudit(appliedAuditFilter, auditCursor);
  }, [appliedAuditFilter, auditCursor, loadAudit]);

  function submitAuditSearch(event: FormEvent): void {
    event.preventDefault();
    const trimmed = auditQuery.trim();
    setAuditCursors([null]);
    if (trimmed === appliedAuditFilter) {
      void loadAudit(trimmed, null);
      return;
    }
    setAppliedAuditFilter(trimmed);
  }

  function selectAuditQuickFilter(value: string): void {
    setAuditQuery('');
    setAuditCursors([null]);
    if (value === appliedAuditFilter) {
      void loadAudit(value, null);
      return;
    }
    setAppliedAuditFilter(value);
  }

  return (
    <>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      <Card className="rounded-2xl border-border bg-surface !p-5">
        <div className="mb-4 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-ink">
                {ar ? 'العمليات المسجلة' : 'Recorded events'}
              </h2>
              {auditLoaded ? (
                <StatusBadge tone="neutral" className="tabular-nums">
                  {formatNumber(auditEvents.length, ar)}
                </StatusBadge>
              ) : null}
            </div>
            <form onSubmit={submitAuditSearch} className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <input
                type="search"
                aria-label={ar ? 'تصفية سجل العمليات' : 'Filter audit log'}
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder={ar ? 'ابحث في السجل…' : 'Search the log…'}
                className={`${textInputClassName(false)} min-w-0 flex-1 sm:w-[200px]`}
              />
              <Button type="submit" size="sm" variant="admin" disabled={auditBusy}>
                {auditBusy ? (ar ? 'جاري البحث…' : 'Searching…') : ar ? 'بحث' : 'Search'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={exportBusy !== null}
                onClick={() =>
                  void downloadExport('audit-logs', {
                    action: normalizeAuditQuery(appliedAuditFilter),
                    entityType: auditEntityType,
                    from: auditFrom,
                    to: auditTo,
                  })
                }
              >
                {ar ? 'تصدير CSV' : 'Export CSV'}
              </Button>
            </form>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <FayqSelect
              ariaLabel={ar ? 'نوع العنصر' : 'Entity type'}
              value={auditEntityType}
              onChange={(val) => {
                setAuditEntityType(val);
                setAuditCursors([null]);
              }}
              options={[
                { value: '', label: ar ? 'كل العناصر' : 'All entities' },
                { value: 'User', label: ar ? 'حساب مستخدم' : 'User' },
                { value: 'AuthSession', label: ar ? 'جلسة' : 'Session' },
                { value: 'Subscription', label: ar ? 'اشتراك' : 'Subscription' },
                { value: 'Coupon', label: ar ? 'كوبون' : 'Coupon' },
                { value: 'RechargeRequest', label: ar ? 'طلب شحن' : 'Recharge' },
                { value: 'Course', label: ar ? 'كورس' : 'Course' },
              ]}
            />
            <FayqDatePicker
              id="audit-from"
              value={auditFrom}
              onChange={(val) => {
                setAuditFrom(val);
                setAuditCursors([null]);
              }}
            />
            <FayqDatePicker
              id="audit-to"
              value={auditTo}
              onChange={(val) => {
                setAuditTo(val);
                setAuditCursors([null]);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'تصفية سريعة' : 'Quick filters'}>
            {AUDIT_QUICK_FILTERS.map((item) => {
              const active = normalizeAuditQuery(appliedAuditFilter) === item.value;
              return (
                <button
                  key={item.value || 'all'}
                  type="button"
                  onClick={() => selectAuditQuickFilter(item.value)}
                  className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'border-primary-strong bg-primary text-primary-ink'
                      : 'border-border bg-field text-ink hover:border-primary/50 hover:bg-surface'
                  }`}
                >
                  {ar ? item.ar : item.en}
                </button>
              );
            })}
          </div>
        </div>

        {!auditLoaded && auditBusy ? (
          <Loading text={ar ? 'جاري تحميل السجل…' : 'Loading audit log…'} />
        ) : auditEvents.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            {ar ? 'لا توجد عمليات مطابقة للتصفية المحددة.' : 'No matching audit events.'}
          </p>
        ) : (
          <AuditEventsView
            ar={ar}
            auditEvents={auditEvents}
            auditBusy={auditBusy}
            auditCursors={auditCursors}
            auditNextCursor={auditNextCursor}
            onNewerPage={() => setAuditCursors((prev) => prev.slice(0, -1))}
            onOlderPage={() => {
              if (!auditNextCursor) return;
              setAuditCursors((prev) => [...prev, auditNextCursor]);
            }}
          />
        )}
      </Card>
    </>
  );
}
