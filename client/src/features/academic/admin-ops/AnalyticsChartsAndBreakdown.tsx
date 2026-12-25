import { Card } from '../../../components/ui/Card';
import { formatMoney, formatNumber } from '../../../utils/format';
import { compactEgp, formatMonthLabel, type AnalyticsPayload } from './types';

interface ChannelRow {
  key: string;
  label: string;
  piastres: number;
  count: number;
  barClass: string;
}

interface AnalyticsChartsAndBreakdownProps {
  ar: boolean;
  analytics: AnalyticsPayload;
  totalApprovedCount: number;
  channelRows: ChannelRow[];
  maxMonth: number;
  maxCourseStudents: number;
}

export function AnalyticsChartsAndBreakdown(props: AnalyticsChartsAndBreakdownProps): JSX.Element {
  const { ar, analytics, totalApprovedCount, channelRows, maxMonth, maxCourseStudents } = props;

  return (
    <>
      <Card className="rounded-2xl border-border bg-surface !p-5">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-ink">
              {ar ? 'تطور الإيرادات الشهرية' : 'Monthly revenue trend'}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {ar
                ? 'مقارنة آخر 6 شهور بالجنيه المصري وعدد عمليات الشحن المعتمدة'
                : 'Last 6 months approved EGP revenue and recharge count'}
            </p>
            {totalApprovedCount === 0 ? (
              <p className="mt-1.5 text-xs font-semibold text-muted">
                {ar ? 'لا توجد عمليات شحن معتمدة خلال آخر 6 شهور.' : 'No approved recharges in the last 6 months.'}
              </p>
            ) : null}
          </div>
        </div>
        <ul className="space-y-2.5 sm:hidden">
          {analytics.monthlyRevenue.map((m, idx) => {
            const isCurrent = idx === analytics.monthlyRevenue.length - 1;
            const pct = m.totalPiastres > 0 ? Math.max(4, Math.round((m.totalPiastres / maxMonth) * 100)) : 0;
            return (
              <li key={m.month} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className={`font-bold ${isCurrent ? 'text-primary-strong' : 'text-ink'}`}>
                    {formatMonthLabel(m.month, ar)}
                  </span>
                  <span className="tabular-nums text-muted">
                    <span className="font-bold text-ink">
                      {m.totalPiastres > 0 ? formatMoney(m.totalPiastres, ar) : '0'}
                    </span>
                    {' · '}
                    {ar ? `${formatNumber(m.count, ar)} عملية` : `${formatNumber(m.count, ar)} tx`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-field">
                  <div
                    className={`h-full rounded-full ${isCurrent ? 'bg-primary-strong' : 'bg-primary/70'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden grid-cols-6 items-end gap-2 pt-2 sm:grid sm:gap-4" style={{ minHeight: 200 }}>
          {analytics.monthlyRevenue.map((m, idx) => {
            const isCurrent = idx === analytics.monthlyRevenue.length - 1;
            const pct = m.totalPiastres > 0 ? Math.max(8, Math.round((m.totalPiastres / maxMonth) * 100)) : 2;
            return (
              <div key={m.month} className="flex flex-col items-center gap-2 text-center">
                <span className="whitespace-nowrap text-[11px] font-bold tabular-nums text-ink sm:text-xs">
                  <span className="sm:hidden">{m.totalPiastres > 0 ? compactEgp(m.totalPiastres, ar) : '0'}</span>
                  <span className="hidden sm:inline">{m.totalPiastres > 0 ? formatMoney(m.totalPiastres, ar) : '0'}</span>
                </span>
                <div className="flex h-36 w-full max-w-[56px] items-end justify-center rounded-xl bg-field/80 p-1">
                  <div
                    className={`w-full rounded-lg transition-all ${isCurrent ? 'bg-primary-strong' : 'bg-primary/70'}`}
                    style={{ height: `${pct}%` }}
                    title={`${formatMonthLabel(m.month, ar)}: ${formatMoney(m.totalPiastres, ar)} (${m.count})`}
                  />
                </div>
                <div className="h-9 w-full space-y-0.5 overflow-hidden">
                  <p className={`truncate text-xs font-bold ${isCurrent ? 'text-primary-strong' : 'text-ink'}`}>
                    {formatMonthLabel(m.month, ar)}
                  </p>
                  <p className="truncate text-[11px] tabular-nums text-muted">
                    {ar ? `${formatNumber(m.count, ar)} عملية` : `${formatNumber(m.count, ar)} tx`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card className="min-w-0 rounded-2xl border-border bg-surface !p-5">
          <h2 className="text-base font-extrabold text-ink">
            {ar ? 'توزيع الإيرادات حسب وسيلة الدفع' : 'Revenue by payment channel'}
          </h2>
          <div className="mt-4 space-y-3.5">
            {channelRows.map((ch) => {
              const share =
                analytics.totalRevenue6MonthsPiastres > 0
                  ? Math.round((ch.piastres / analytics.totalRevenue6MonthsPiastres) * 100)
                  : 0;
              return (
                <div key={ch.key} className="min-w-0 space-y-1.5">
                  <div className="flex min-w-0 flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:text-sm">
                    <span className="min-w-0 font-bold text-ink">{ch.label}</span>
                    <span className="shrink-0 font-extrabold tabular-nums text-ink">
                      {formatMoney(ch.piastres, ar)}{' '}
                      <span className="font-semibold text-muted">({share}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-field">
                    <div className={`h-full rounded-full ${ch.barClass}`} style={{ width: `${share}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="min-w-0 rounded-2xl border-border bg-surface !p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-ink">
              {ar ? 'أكثر الكورسات اشتراكًا' : 'Top courses by active students'}
            </h2>
            <a href="#/admin/catalog" className="text-xs font-bold text-primary-strong hover:underline">
              {ar ? 'إدارة الكورسات' : 'Manage courses'}
            </a>
          </div>
          {analytics.topCourses.length === 0 ? (
            <p className="mt-4 text-sm text-muted">
              {ar ? 'لا توجد اشتراكات نشطة حاليًا.' : 'No active enrollments yet.'}
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {analytics.topCourses.map((c, idx) => {
                const pct = Math.round((c.activeStudents / maxCourseStudents) * 100);
                return (
                  <li key={c.courseId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-field text-xs font-extrabold tabular-nums text-muted">
                          {idx + 1}
                        </span>
                        <span className="line-clamp-2 font-bold text-ink sm:truncate">
                          {ar ? c.titleAr : c.titleEn}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-admin">
                        {formatNumber(c.activeStudents, ar)} {ar ? 'طالب' : 'students'}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-field">
                      <div className="h-full rounded-full bg-primary/80" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
