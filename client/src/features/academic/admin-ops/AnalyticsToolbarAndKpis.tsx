import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { Field } from '../../../components/ui/Field';
import { IconArrowEnd, IconChevronDown, IconDownload } from '../../../components/ui/Icons';
import { formatMoney, formatNumber } from '../../../utils/format';
import { type AnalyticsPayload } from './types';

interface AnalyticsToolbarAndKpisProps {
  ar: boolean;
  analytics: AnalyticsPayload;
  analyticsFrom: string;
  setAnalyticsFrom: (val: string) => void;
  analyticsTo: string;
  setAnalyticsTo: (val: string) => void;
  exportBusy: string | null;
  onExport: (entity: string, paramsObj?: Record<string, string | undefined>) => Promise<void>;
  totalApprovedCount: number;
  currentMonth: number;
  previousMonth: number;
  avgTicket: number;
  pendingRecharges: number;
  totalSubs: number;
  momDeltaPct: number;
}

export function AnalyticsToolbarAndKpis(props: AnalyticsToolbarAndKpisProps): JSX.Element {
  const {
    ar, analytics, analyticsFrom, setAnalyticsFrom, analyticsTo, setAnalyticsTo,
    exportBusy, onExport, totalApprovedCount, currentMonth, previousMonth,
    avgTicket, pendingRecharges, totalSubs, momDeltaPct,
  } = props;

  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusTrigger = () => {
    menuRef.current?.querySelector<HTMLButtonElement>('[data-testid="analytics-export-menu-trigger"]')?.focus();
  };

  useEffect(() => {
    if (!exportOpen) return;
    itemRefs.current[0]?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExportOpen(false);
        focusTrigger();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportOpen]);

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => el !== null);
    if (items.length === 0) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown') nextIdx = (currentIdx + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIdx = (currentIdx - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = items.length - 1;
    if (nextIdx !== null) {
      event.preventDefault();
      items[nextIdx]?.focus();
    }
  };

  const triggerExport = (entity: string, paramsObj?: Record<string, string | undefined>) => {
    setExportOpen(false);
    focusTrigger();
    void onExport(entity, paramsObj);
  };

  return (
    <>
      <Card className="rounded-2xl border-border bg-surface !p-3">
        <div className="flex flex-wrap items-end justify-between gap-2.5">
          <div className="flex flex-wrap items-end gap-2.5">
            <Field id="analytics-from" label={ar ? 'من تاريخ' : 'From'} className="!mb-0">
              <FayqDatePicker id="analytics-from" value={analyticsFrom} onChange={setAnalyticsFrom} />
            </Field>
            <Field id="analytics-to" label={ar ? 'إلى تاريخ' : 'To'} className="!mb-0">
              <FayqDatePicker id="analytics-to" value={analyticsTo} onChange={setAnalyticsTo} />
            </Field>
            {analyticsFrom || analyticsTo ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setAnalyticsFrom('');
                  setAnalyticsTo('');
                }}
              >
                {ar ? 'إعادة ضبط' : 'Reset'}
              </Button>
            ) : null}
          </div>

          <div ref={menuRef} className="relative">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportBusy !== null}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              data-testid="analytics-export-menu-trigger"
              onClick={() => setExportOpen((prev) => !prev)}
            >
              <IconDownload size={14} />
              <span>{exportBusy ? (ar ? 'جاري التصدير…' : 'Exporting…') : (ar ? 'تصدير CSV' : 'Export CSV')}</span>
              <IconChevronDown size={14} />
            </Button>
            {exportOpen ? (
              <div
                role="menu"
                aria-label={ar ? 'خيارات تصدير CSV' : 'CSV export options'}
                data-testid="analytics-export-menu"
                onKeyDown={onMenuKeyDown}
                className="absolute end-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-border-strong bg-elevated p-1.5 shadow-lift"
              >
                <button
                  ref={(el) => { itemRefs.current[0] = el; }}
                  type="button"
                  role="menuitem"
                  className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-start text-xs font-bold text-ink transition-colors hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                  onClick={() => triggerExport('purchases', { from: analyticsFrom, to: analyticsTo })}
                >
                  {ar ? 'تصدير المشتريات CSV' : 'Purchases CSV'}
                </button>
                <button
                  ref={(el) => { itemRefs.current[1] = el; }}
                  type="button"
                  role="menuitem"
                  className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-start text-xs font-bold text-ink transition-colors hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                  onClick={() => triggerExport('subscriptions', { from: analyticsFrom, to: analyticsTo })}
                >
                  {ar ? 'تصدير الاشتراكات CSV' : 'Subscriptions CSV'}
                </button>
                <button
                  ref={(el) => { itemRefs.current[2] = el; }}
                  type="button"
                  role="menuitem"
                  className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-start text-xs font-bold text-ink transition-colors hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                  onClick={() => triggerExport('course-rosters')}
                >
                  {ar ? 'تصدير كشوف الكورسات CSV' : 'Course rosters CSV'}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="rounded-2xl border-border bg-surface !p-3.5">
          <p className="text-xs font-bold text-muted">
            {analytics.range
              ? ar
                ? <>إجمالي الإيرادات (<bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>)</>
                : <>Revenue (<bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>)</>
              : ar ? 'إجمالي الإيرادات (6 شهور)' : '6-month revenue'}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-primary-strong">
            {formatMoney(analytics.totalRevenue6MonthsPiastres, ar)}
          </p>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted">
            {ar
              ? `${formatNumber(totalApprovedCount, ar)} عملية شحن معتمدة`
              : `${formatNumber(totalApprovedCount, ar)} approved recharges`}
          </p>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-muted">
              {ar ? 'إيرادات الشهر الحالي' : 'This month'}
            </p>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                momDeltaPct > 0
                  ? 'bg-success-bg text-success-fg'
                  : momDeltaPct < 0
                    ? 'bg-error-bg text-error-fg'
                    : 'bg-field text-muted'
              }`}
            >
              {momDeltaPct > 0 ? `+${momDeltaPct}%` : momDeltaPct < 0 ? `${momDeltaPct}%` : '0%'}
            </span>
          </div>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
            {formatMoney(currentMonth, ar)}
          </p>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted">
            {ar ? `الشهر السابق: ${formatMoney(previousMonth, ar)}` : `Last month: ${formatMoney(previousMonth, ar)}`}
          </p>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-3.5">
          <p className="text-xs font-bold text-muted">
            {ar ? 'متوسط قيمة الشحن' : 'Average recharge'}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
            {formatMoney(avgTicket, ar)}
          </p>
          <div className="mt-0.5 text-xs">
            {pendingRecharges > 0 ? (
              <a
                href="#/admin/recharge"
                className="inline-flex items-center gap-1 whitespace-nowrap font-bold text-primary-strong underline-offset-2 hover:underline"
              >
                <span>
                  {ar
                    ? `مراجعة ${formatNumber(pendingRecharges, ar)} طلب معلق`
                    : `Review ${formatNumber(pendingRecharges, ar)} pending`}
                </span>
                <IconArrowEnd size={13} />
              </a>
            ) : (
              <span className="font-semibold tabular-nums text-muted">
                {ar ? 'قيد المراجعة: ' : 'Pending review: '}
                <span className="inline-block">{formatNumber(0, ar)}</span>
              </span>
            )}
          </div>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-3.5">
          <p className="text-xs font-bold text-muted">
            {ar ? 'الطلاب النشطون (7 أيام)' : 'Weekly active learners'}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
            {formatNumber(analytics.weeklyActiveLearners, ar)}
          </p>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted">
            {ar ? 'الاشتراكات النشطة: ' : 'Active subs: '}
            <span className="inline-block">{formatNumber(totalSubs, ar)}</span>
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center justify-between gap-2 rounded-2xl border-border bg-surface !px-4 !py-3">
          <div>
            <p className="text-xs font-bold text-muted">{ar ? 'إجمالي الطلاب المسجلين' : 'Total students'}</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted">
              {ar
                ? `جدد خلال الفترة: ${formatNumber(analytics.newStudentsInRange ?? 0, ar)}`
                : `New in range: ${formatNumber(analytics.newStudentsInRange ?? 0, ar)}`}
            </p>
          </div>
          <p className="text-xl font-extrabold tabular-nums text-ink">
            {formatNumber(analytics.totalStudents ?? 0, ar)}
          </p>
        </Card>
        <Card className="flex items-center justify-between gap-2 rounded-2xl border-border bg-surface !px-4 !py-3">
          <p className="text-xs font-bold text-muted">{ar ? 'معدل إكمال الدروس' : 'Lesson completion rate'}</p>
          <p className="text-xl font-extrabold tabular-nums text-ink">
            {analytics.lessonCompletionRate === null || analytics.lessonCompletionRate === undefined
              ? '—'
              : `${analytics.lessonCompletionRate}%`}
          </p>
        </Card>
        <Card className="flex items-center justify-between gap-2 rounded-2xl border-border bg-surface !px-4 !py-3">
          <p className="text-xs font-bold text-muted">{ar ? 'نسبة النجاح في التقييمات' : 'Assessment pass rate'}</p>
          <p className="text-xl font-extrabold tabular-nums text-ink">
            {analytics.assessmentPassRate === null || analytics.assessmentPassRate === undefined
              ? '—'
              : `${analytics.assessmentPassRate}%`}
          </p>
        </Card>
      </div>
    </>
  );
}
