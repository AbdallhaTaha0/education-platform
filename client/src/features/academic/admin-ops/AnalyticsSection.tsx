import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../auth';
import { Loading, Notice } from '../../../components/ui/Notice';
import { AtRiskRadarPanel } from '../AtRiskRadarPanel';
import { SessionAnomalyRadarPanel } from '../SessionAnomalyRadarPanel';
import { AnalyticsChartsAndBreakdown } from './AnalyticsChartsAndBreakdown';
import { AnalyticsToolbarAndKpis } from './AnalyticsToolbarAndKpis';
import { type AnalyticsPayload } from './types';
import { useOpsExport } from './useOpsExport';

function deriveAnalyticsMetrics(analytics: AnalyticsPayload, ar: boolean) {
  const totalApprovedCount =
    analytics.totalApprovedCount ??
    analytics.monthlyRevenue.reduce((sum, m) => sum + m.count, 0);
  const currentMonth =
    analytics.currentMonthPiastres ??
    analytics.monthlyRevenue[analytics.monthlyRevenue.length - 1]?.totalPiastres ??
    0;
  const previousMonth =
    analytics.previousMonthPiastres ??
    analytics.monthlyRevenue[analytics.monthlyRevenue.length - 2]?.totalPiastres ??
    0;
  const avgTicket =
    totalApprovedCount > 0
      ? Math.round(analytics.totalRevenue6MonthsPiastres / totalApprovedCount)
      : 0;
  const pendingRecharges = analytics.pendingRechargesCount ?? 0;
  const totalSubs =
    analytics.totalActiveSubscriptions ??
    analytics.topCourses.reduce((sum, c) => sum + c.activeStudents, 0);
  const momDeltaPct =
    previousMonth > 0
      ? Math.round(((currentMonth - previousMonth) / previousMonth) * 100)
      : currentMonth > 0
        ? 100
        : 0;
  const channels = analytics.channelTotals ?? {
    instapayPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.instapayPiastres, 0),
    instapayCount: 0,
    mobileWalletPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.mobileWalletPiastres, 0),
    mobileWalletCount: 0,
    bankPiastres: analytics.monthlyRevenue.reduce((s, m) => s + m.bankPiastres, 0),
    bankCount: 0,
  };
  const channelRows = [
    { key: 'instapay', label: ar ? 'إنستاباي (InstaPay)' : 'InstaPay', piastres: channels.instapayPiastres, count: channels.instapayCount, barClass: 'bg-primary' },
    { key: 'wallet', label: ar ? 'فودافون كاش / محافظ إلكترونية' : 'Mobile Wallets', piastres: channels.mobileWalletPiastres, count: channels.mobileWalletCount, barClass: 'bg-emerald-500' },
    { key: 'bank', label: ar ? 'تحويل بنكي' : 'Bank Transfer', piastres: channels.bankPiastres, count: channels.bankCount, barClass: 'bg-amber-500' },
  ];
  const maxMonth = Math.max(1, ...analytics.monthlyRevenue.map((m) => m.totalPiastres));
  const maxCourseStudents = Math.max(1, ...analytics.topCourses.map((c) => c.activeStudents));
  return {
    totalApprovedCount,
    currentMonth,
    previousMonth,
    avgTicket,
    pendingRecharges,
    totalSubs,
    momDeltaPct,
    channelRows,
    maxMonth,
    maxCourseStudents,
  };
}

export function AnalyticsSection({ ar }: { ar: boolean }): JSX.Element {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [analyticsFrom, setAnalyticsFrom] = useState('');
  const [analyticsTo, setAnalyticsTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const { exportBusy, downloadExport } = useOpsExport(
    ar,
    (text) => setMsg({ kind: 'error', text }),
    () => setMsg(null),
  );

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setMsg(null);
    try {
      const params = new URLSearchParams();
      if (analyticsFrom) params.set('from', analyticsFrom);
      if (analyticsTo) params.set('to', analyticsTo);
      const qs = params.toString();
      const res = await apiFetch<{ data: AnalyticsPayload }>(
        `/admin/ops/analytics${qs ? `?${qs}` : ''}`,
        { retryOnAuth: true },
      );
      setAnalytics(res.data);
    } catch {
      setMsg({
        kind: 'error',
        text: ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.',
      });
    } finally {
      setLoading(false);
    }
  }, [analyticsFrom, analyticsTo, ar]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const metrics = analytics ? deriveAnalyticsMetrics(analytics, ar) : null;

  return (
    <>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}
      {analytics && metrics ? (
        <div className="space-y-4">
          <AnalyticsToolbarAndKpis
            ar={ar}
            analytics={analytics}
            analyticsFrom={analyticsFrom}
            setAnalyticsFrom={setAnalyticsFrom}
            analyticsTo={analyticsTo}
            setAnalyticsTo={setAnalyticsTo}
            exportBusy={exportBusy}
            onExport={downloadExport}
            totalApprovedCount={metrics.totalApprovedCount}
            currentMonth={metrics.currentMonth}
            previousMonth={metrics.previousMonth}
            avgTicket={metrics.avgTicket}
            pendingRecharges={metrics.pendingRecharges}
            totalSubs={metrics.totalSubs}
            momDeltaPct={metrics.momDeltaPct}
          />
          <AnalyticsChartsAndBreakdown
            ar={ar}
            analytics={analytics}
            totalApprovedCount={metrics.totalApprovedCount}
            channelRows={metrics.channelRows}
            maxMonth={metrics.maxMonth}
            maxCourseStudents={metrics.maxCourseStudents}
          />
        </div>
      ) : null}
      <div className="mt-8 space-y-8">
        <SessionAnomalyRadarPanel />
        <AtRiskRadarPanel />
      </div>
    </>
  );
}
