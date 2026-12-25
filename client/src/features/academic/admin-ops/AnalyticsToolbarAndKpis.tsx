import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { Field } from '../../../components/ui/Field';
import { IconArrowEnd } from '../../../components/ui/Icons';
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

  return (
    <>
      <Card className="rounded-2xl border-border bg-surface !p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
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
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportBusy !== null}
              onClick={() => void onExport('purchases', { from: analyticsFrom, to: analyticsTo })}
            >
              {ar ? 'تصدير المشتريات CSV' : 'Purchases CSV'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportBusy !== null}
              onClick={() => void onExport('subscriptions', { from: analyticsFrom, to: analyticsTo })}
            >
              {ar ? 'تصدير الاشتراكات CSV' : 'Subscriptions CSV'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportBusy !== null}
              onClick={() => void onExport('course-rosters')}
            >
              {ar ? 'تصدير كشوف الكورسات CSV' : 'Course rosters CSV'}
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">
            {analytics.range
              ? ar
                ? <>إجمالي الإيرادات (<bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>)</>
                : <>Revenue (<bdi dir="ltr">{analytics.range.from} – {analytics.range.to}</bdi>)</>
              : ar ? 'إجمالي الإيرادات (6 شهور)' : '6-month revenue'}
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-primary-strong">
            {formatMoney(analytics.totalRevenue6MonthsPiastres, ar)}
          </p>
          <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
            {ar
              ? `${formatNumber(totalApprovedCount, ar)} عملية شحن معتمدة`
              : `${formatNumber(totalApprovedCount, ar)} approved recharges`}
          </p>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-4">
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
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {formatMoney(currentMonth, ar)}
          </p>
          <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
            {ar ? `الشهر السابق: ${formatMoney(previousMonth, ar)}` : `Last month: ${formatMoney(previousMonth, ar)}`}
          </p>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">
            {ar ? 'متوسط قيمة الشحن' : 'Average recharge'}
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {formatMoney(avgTicket, ar)}
          </p>
          <div className="mt-1 text-xs">
            {pendingRecharges > 0 ? (
              <a
                href="#/admin/recharge"
                className="inline-flex items-center gap-1.5 whitespace-nowrap font-bold text-primary-strong underline-offset-2 hover:underline"
              >
                <span>
                  {ar
                    ? `مراجعة ${formatNumber(pendingRecharges, ar)} طلب شحن معلق`
                    : `Review ${formatNumber(pendingRecharges, ar)} pending recharges`}
                </span>
                <IconArrowEnd size={13} />
              </a>
            ) : (
              <span className="font-semibold tabular-nums text-muted">
                {ar ? 'قيد المراجعة: ' : 'Pending review: '}
                <span dir="ltr" className="inline-block">{formatNumber(0, ar)}</span>
              </span>
            )}
          </div>
        </Card>

        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">
            {ar ? 'الطلاب النشطون (7 أيام)' : 'Weekly active learners'}
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {formatNumber(analytics.weeklyActiveLearners, ar)}
          </p>
          <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
            {ar ? 'إجمالي الاشتراكات النشطة: ' : 'Active subscriptions: '}
            <span dir="ltr" className="inline-block">{formatNumber(totalSubs, ar)}</span>
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">{ar ? 'إجمالي الطلاب المسجلين' : 'Total students'}</p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {formatNumber(analytics.totalStudents ?? 0, ar)}
          </p>
          <p className="mt-1 text-xs font-semibold tabular-nums text-muted">
            {ar
              ? `جدد خلال الفترة: ${formatNumber(analytics.newStudentsInRange ?? 0, ar)}`
              : `New in range: ${formatNumber(analytics.newStudentsInRange ?? 0, ar)}`}
          </p>
        </Card>
        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">{ar ? 'معدل إكمال الدروس' : 'Lesson completion rate'}</p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {analytics.lessonCompletionRate === null || analytics.lessonCompletionRate === undefined
              ? '—'
              : `${analytics.lessonCompletionRate}%`}
          </p>
        </Card>
        <Card className="rounded-2xl border-border bg-surface !p-4">
          <p className="text-xs font-bold text-muted">{ar ? 'نسبة النجاح في التقييمات' : 'Assessment pass rate'}</p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink">
            {analytics.assessmentPassRate === null || analytics.assessmentPassRate === undefined
              ? '—'
              : `${analytics.assessmentPassRate}%`}
          </p>
        </Card>
      </div>
    </>
  );
}
