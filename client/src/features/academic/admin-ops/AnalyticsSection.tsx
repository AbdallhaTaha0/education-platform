import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, useAuth } from '../../../auth';
import { hasAdminPermission } from '../../identity/permissions';
import { Loading, Notice } from '../../../components/ui/Notice';
import { AtRiskRadarPanel } from '../AtRiskRadarPanel';
import { SessionAnomalyRadarPanel } from '../SessionAnomalyRadarPanel';
import { AnalyticsChartsAndBreakdown } from './AnalyticsChartsAndBreakdown';
import {
  buildAnalyticsTabHash,
  resolveAnalyticsTab,
  type AnalyticsTabId,
} from './analyticsTabs';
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
    { key: 'wallet', label: ar ? 'فودافون كاش / محافظ إلكترونية' : 'Mobile Wallets', piastres: channels.mobileWalletPiastres, count: channels.mobileWalletCount, barClass: 'bg-success-fg' },
    { key: 'bank', label: ar ? 'تحويل بنكي' : 'Bank Transfer', piastres: channels.bankPiastres, count: channels.bankCount, barClass: 'bg-pending-fg' },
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

interface TabDef {
  id: AnalyticsTabId;
  ar: string;
  en: string;
}

const TABS: TabDef[] = [
  { id: 'revenue', ar: 'الإيرادات والمالية', en: 'Revenue & Finance' },
  { id: 'security', ar: 'الأمان ومشاركة الحسابات', en: 'Security Radar' },
  { id: 'at-risk', ar: 'المعرّضون للانقطاع', en: 'At-Risk Students' },
];

function readInitialTab(): AnalyticsTabId {
  if (typeof window === 'undefined') return 'revenue';
  return resolveAnalyticsTab(window.location.hash || '');
}

export function AnalyticsSection({ ar }: { ar: boolean }): JSX.Element {
  const { user } = useAuth();
  const canAnalytics = hasAdminPermission(user, 'analytics.view');
  const canSecurity = hasAdminPermission(user, 'security.manage');
  const visibleTabs = TABS.filter((tab) =>
    tab.id === 'security' ? canSecurity : canAnalytics,
  );
  const [activeTab, setActiveTab] = useState<AnalyticsTabId>(() => {
    const requested = readInitialTab();
    if (visibleTabs.some((t) => t.id === requested)) return requested;
    return visibleTabs[0]?.id ?? 'revenue';
  });
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [analyticsFrom, setAnalyticsFrom] = useState('');
  const [analyticsTo, setAnalyticsTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [securitySummary, setSecuritySummary] = useState<{ highCount: number; totalFlagged: number } | null>(null);
  const [atRiskTotal, setAtRiskTotal] = useState<number | null>(null);

  const { exportBusy, downloadExport } = useOpsExport(
    ar,
    (text) => setExportErr(text),
    () => setExportErr(null),
  );

  // Keep active tab in sync with notifications, Command Palette, and sidebar links, clamped to permitted tabs.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const requested = resolveAnalyticsTab(window.location.hash || '');
      const allowed = visibleTabs.some((t) => t.id === requested);
      setActiveTab(allowed ? requested : (visibleTabs[0]?.id ?? 'revenue'));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [visibleTabs]);

  // Prefetch lightweight badge counts only for permitted inactive tabs so direct deep links never double-fetch.
  useEffect(() => {
    let active = true;
    const initialTab = readInitialTab();
    const jobs: Array<Promise<void>> = [];
    if (canSecurity && initialTab !== 'security') {
      jobs.push(
        apiFetch<{ data: { summary: { highCount: number; totalFlagged: number } } }>(
          '/admin/ops/session-anomalies?windowDays=7&minScore=40&limit=1',
          { retryOnAuth: true },
        )
          .then((secRes) => {
            if (active) {
              setSecuritySummary({
                highCount: secRes.data.summary.highCount,
                totalFlagged: secRes.data.summary.totalFlagged,
              });
            }
          })
          .catch(() => undefined),
      );
    }
    if (canAnalytics && initialTab !== 'at-risk') {
      jobs.push(
        apiFetch<{ data: { total: number } }>(
          '/admin/ops/at-risk-students?inactiveDays=7&limit=1',
          { retryOnAuth: true },
        )
          .then((riskRes) => {
            if (active) {
              setAtRiskTotal(riskRes.data.total);
            }
          })
          .catch(() => undefined),
      );
    }
    void Promise.allSettled(jobs);
    return () => {
      active = false;
    };
  }, [canAnalytics, canSecurity]);

  const analyticsSeqRef = useRef(0);
  const loadAnalytics = useCallback(async () => {
    const seq = ++analyticsSeqRef.current;
    setLoading(true);
    setHasError(false);
    try {
      const params = new URLSearchParams();
      if (analyticsFrom) params.set('from', analyticsFrom);
      if (analyticsTo) params.set('to', analyticsTo);
      const qs = params.toString();
      const res = await apiFetch<{ data: AnalyticsPayload }>(
        `/admin/ops/analytics${qs ? `?${qs}` : ''}`,
        { retryOnAuth: true },
      );
      if (seq !== analyticsSeqRef.current) return;
      setAnalytics(res.data);
    } catch {
      if (seq !== analyticsSeqRef.current) return;
      setHasError(true);
    } finally {
      if (seq === analyticsSeqRef.current) setLoading(false);
    }
  }, [analyticsFrom, analyticsTo]);

  useEffect(() => {
    if (activeTab === 'revenue' && canAnalytics) {
      void loadAnalytics();
    }
  }, [activeTab, canAnalytics, loadAnalytics]);

  const selectTab = (next: AnalyticsTabId) => {
    setActiveTab(next);
    if (typeof window !== 'undefined') {
      const nextHash = buildAnalyticsTabHash(next, window.location.hash || '');
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
        window.dispatchEvent(new Event('hashchange'));
      }
    }
  };

  const metrics = analytics ? deriveAnalyticsMetrics(analytics, ar) : null;

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={ar ? 'أقسام التحليلات والرادارات' : 'Analytics and radar sections'}
        data-testid="analytics-hub-tabs"
        className="flex flex-nowrap gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible"
      >
        {visibleTabs.map((tab, index) => {
          const selected = activeTab === tab.id;
          const badge =
            tab.id === 'security' && securitySummary
              ? securitySummary.highCount > 0
                ? { count: securitySummary.highCount, cls: 'bg-error-bg text-error-fg' }
                : securitySummary.totalFlagged > 0
                  ? { count: securitySummary.totalFlagged, cls: 'bg-elevated text-muted' }
                  : null
              : tab.id === 'at-risk' && atRiskTotal !== null && atRiskTotal > 0
                ? { count: atRiskTotal, cls: 'bg-pending-bg text-pending-fg' }
                : null;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`analytics-tab-${tab.id}`}
              aria-controls={`analytics-panel-${tab.id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`analytics-tab-${tab.id}`}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => {
                const nextIdx =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? TABS.length - 1
                      : event.key === 'ArrowRight'
                        ? (index + (ar ? -1 : 1) + TABS.length) % TABS.length
                        : event.key === 'ArrowLeft'
                          ? (index + (ar ? 1 : -1) + TABS.length) % TABS.length
                          : null;
                if (nextIdx === null) return;
                event.preventDefault();
                const nextTab = TABS[nextIdx]!;
                selectTab(nextTab.id);
                document.getElementById(`analytics-tab-${nextTab.id}`)?.focus();
              }}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control border px-4 py-2 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                selected
                  ? 'border-admin/60 bg-admin-selected text-admin'
                  : 'border-border-strong bg-surface text-muted hover:bg-interactive hover:text-ink'
              }`}
            >
              <span>{ar ? tab.ar : tab.en}</span>
              {badge ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${badge.cls}`}
                >
                  {badge.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab === 'revenue' ? (
        <div
          role="tabpanel"
          id="analytics-panel-revenue"
          aria-labelledby="analytics-tab-revenue"
          className="space-y-4"
        >
          {exportErr ? <Notice kind="error">{exportErr}</Notice> : null}
          {hasError ? (
            <Notice kind="error">
              {ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.'}
            </Notice>
          ) : null}
          {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}
          {analytics && metrics ? (
            <>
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
            </>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'security' ? (
        <div
          role="tabpanel"
          id="analytics-panel-security"
          aria-labelledby="analytics-tab-security"
        >
          <SessionAnomalyRadarPanel onSummaryChange={setSecuritySummary} />
        </div>
      ) : null}

      {activeTab === 'at-risk' ? (
        <div
          role="tabpanel"
          id="analytics-panel-at-risk"
          aria-labelledby="analytics-tab-at-risk"
        >
          <AtRiskRadarPanel onTotalChange={setAtRiskTotal} />
        </div>
      ) : null}
    </div>
  );
}
