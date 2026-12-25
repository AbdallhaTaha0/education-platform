import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiResponse } from '../../../auth';
import type { PageInfo } from '../../../components/ui/Pagination';
import { adminRechargeRequestIdFromHash } from '../../../routes';
import { useRealtimeTick } from '../../notifications/context';
import { fetchAdminRechargeById, fetchReviewPage, reviewRequest } from '../api/client';
import type { AdminRechargeRow } from '../types/models';
import type {
  AdminRechargeChannelFilter,
  AdminRechargeStatusFilter,
} from '../components/AdminRechargeFilters';

export function useAdminRecharge(paymentTab: string, setPaymentTab: (tab: string) => void) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const request = useRef(0);
  const [filter, setFilter] = useState<AdminRechargeStatusFilter>('PENDING');
  const [rows, setRows] = useState<AdminRechargeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminRechargeRow | null>(null);
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [verified, setVerified] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [dialogDone, setDialogDone] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [date, setDate] = useState('');
  const [channelFilter, setChannelFilter] = useState<AdminRechargeChannelFilter>('');
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [newRowIds, setNewRowIds] = useState<Set<string>>(() => new Set());
  const seenRowIdsRef = useRef<Set<string>>(new Set());
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const reload = useCallback(async (silent = false) => {
    const current = ++request.current;
    if (!silent) { setLoading(true); setError(null); }
    try {
      const data = await fetchReviewPage(filter, page, pageSize, debouncedSearch, date, channelFilter);
      if (current !== request.current) return;
      if (silent && seenRowIdsRef.current.size > 0) {
        const arrived: string[] = [];
        for (const r of data.requests) {
          if (!seenRowIdsRef.current.has(r.id)) {
            arrived.push(r.id);
            seenRowIdsRef.current.add(r.id);
          }
        }
        if (arrived.length > 0) {
          setNewRowIds((prev) => {
            const next = new Set(prev);
            for (const id of arrived) next.add(id);
            return next;
          });
        }
      } else {
        seenRowIdsRef.current = new Set(data.requests.map((r) => r.id));
        setNewRowIds(new Set());
      }
      setRows(data.requests);
      setPagination(data.pagination);
      setPage(data.pagination.page);
    } catch (err) {
      if (!silent && current === request.current) setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [filter, page, pageSize, debouncedSearch, date, channelFilter]);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => { void reload(false); }, [reload]);
  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (paymentTab === 'review') void reloadRef.current(true);
  }, [realtimeTick, paymentTab]);

  const [deepLinkRequestId, setDeepLinkRequestId] = useState<string | null>(() => adminRechargeRequestIdFromHash());
  const openedDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    const syncDeepLink = () => setDeepLinkRequestId(adminRechargeRequestIdFromHash());
    window.addEventListener('hashchange', syncDeepLink);
    return () => window.removeEventListener('hashchange', syncDeepLink);
  }, []);

  const open = useCallback((row: AdminRechargeRow): void => {
    setSelected(row);
    setDecision('APPROVE');
    setVerified(false);
    setReason('');
    setReasonMissing(false);
    setDialogError(null);
    setDialogDone(null);
  }, []);

  const reviewBusyRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.id ?? null;

  const closeDialog = useCallback((): void => {
    if (reviewBusyRef.current) return;
    setSelected(null);
    openedDeepLinkRef.current = null;
    if (adminRechargeRequestIdFromHash()) {
      window.history.replaceState(null, '', '#/admin/recharge');
      setDeepLinkRequestId(null);
    }
  }, []);

  useEffect(() => {
    if (!deepLinkRequestId || openedDeepLinkRef.current === deepLinkRequestId) return;
    let active = true;
    openedDeepLinkRef.current = deepLinkRequestId;
    setPaymentTab('review');
    void fetchAdminRechargeById(deepLinkRequestId)
      .then((row) => { if (active) open(row); })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR'); });
    return () => { active = false; };
  }, [deepLinkRequestId, open, setPaymentTab]);

  async function submitReview(): Promise<void> {
    if (selected === null || selected.status !== 'PENDING' || reviewBusyRef.current || busy || dialogDone !== null) return;
    if (decision === 'REJECT' && reason.trim().length === 0) {
      setReasonMissing(true);
      reasonRef.current?.focus();
      return;
    }
    const targetId = selected.id;
    reviewBusyRef.current = true;
    setBusy(true);
    setDialogError(null);
    try {
      await reviewRequest(targetId, {
        decision,
        ...(decision === 'REJECT' ? { reason: reason.trim() } : {}),
        receiptVerified: decision === 'APPROVE' ? verified : false,
      });
      if (selectedIdRef.current === targetId) setDialogDone(decision);
      await reload();
    } catch (err) {
      if (selectedIdRef.current === targetId) setDialogError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      reviewBusyRef.current = false;
      setBusy(false);
    }
  }

  async function exportRechargesCsv(): Promise<void> {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const params = new URLSearchParams();
      if (filter) params.set('status', filter);
      if (channelFilter) params.set('channel', channelFilter);
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      if (date) { params.set('from', date); params.set('to', date); }
      const res = await apiResponse(`/admin/ops/exports/recharge-requests?${params.toString()}`, {
        retryOnAuth: true, headers: { Accept: 'text/csv' },
      });
      if (!res.ok) throw new Error('EXPORT_FAILED');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `fayq-recharge-requests-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      setError('SERVICE_ERROR');
    } finally {
      setExportBusy(false);
    }
  }

  async function copyPhone(rowId: string, phone: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
      } else {
        const el = document.createElement('textarea');
        el.value = phone;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedPhoneId(rowId);
      setTimeout(() => setCopiedPhoneId((prev) => (prev === rowId ? null : prev)), 2500);
    } catch { /* ignore */ }
  }

  return {
    page, setPage, pageSize, setPageSize, pagination, filter, setFilter, rows,
    shown: channelFilter ? rows.filter((r) => r.channel === channelFilter) : rows,
    loading, error, selected, decision, setDecision, verified, setVerified,
    reason, setReason, reasonMissing, setReasonMissing, reasonRef, busy,
    dialogError, dialogDone, search, setSearch, date, setDate,
    channelFilter, setChannelFilter, copiedPhoneId, exportBusy, newRowIds,
    reload, open, closeDialog, submitReview, exportRechargesCsv, copyPhone,
  };
}
