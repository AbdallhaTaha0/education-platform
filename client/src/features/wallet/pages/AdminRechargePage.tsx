import { useCallback, useEffect, useState, useRef } from 'react';
import { ApiError, apiResponse } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import {
  IconCheck,
  IconClock,
  IconClose,
  IconExternalLink,
  IconReceipt,
  IconSearch,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { fetchAdminRechargeById, fetchReviewPage, proofUrl, reviewRequest } from '../api/client';
import { adminRechargeRequestIdFromHash } from '../../../routes';
import { Pagination, type PageInfo } from '../../../components/ui/Pagination';
import { Money } from '../components/Money';
import { RequestStatus } from '../components/RequestStatus';
import type { AdminRechargeRow, RechargeStatus } from '../types/models';
import { InstaPaySettings } from '../components/InstaPaySettings';
import { AdminPaymobPaymentsPanel } from '../components/AdminPaymobPaymentsPanel';
import { SectionPanel, SectionTabs, type SectionTab } from '../../../components/ui/SectionTabs';
import { useRealtimeTick } from '../../notifications/context';

const paymentTabs: SectionTab[] = [
  {
    id: 'paymob',
    ar: 'مدفوعات Paymob والاسترجاع',
    en: 'Paymob payments & refunds',
    descriptionAr: 'اعرض معاملات Paymob ونفّذ الاسترجاع الكامل وإلغاء الاشتراكات (أو الحصص القادمة) بتأكيد كلمة المرور.',
    descriptionEn: 'Inspect Paymob transactions and issue step-up full refunds that revoke active subscriptions and upcoming package slots.',
  },
  {
    id: 'review',
    ar: 'مراجعة طلبات الشحن',
    en: 'Review recharge requests',
    descriptionAr: 'راجع بيانات الطلب وصورة الإيصال الأول قبل الموافقة. إرسال الطالب للطلب مش بيضيف رصيد تلقائي.',
    descriptionEn: 'Check the request and transfer receipt before approving credit. Submission alone never adds credit.',
  },
  {
    id: 'instapay',
    ar: 'إعدادات استقبال إنستاباي',
    en: 'InstaPay receiving details',
    descriptionAr: 'عدّل رقم أو عنوان الاستقبال واسم المستلم والتعليمات بالعربي والإنجليزي، وبعدين احفظ.',
    descriptionEn: 'Edit the receiving number/address, recipient and bilingual instructions, then save your changes.',
  },
  {
    id: 'vodafone',
    ar: 'إعدادات استقبال فودافون كاش',
    en: 'Vodafone Cash receiving details',
    descriptionAr: 'عدّل بيانات فودافون كاش بشكل مستقل عن إنستاباي. لو عطّلت الطريقة دي، هتتمنع الطلبات الجديدة بس.',
    descriptionEn: 'Edit Vodafone Cash independently of InstaPay. Disabling it prevents only new requests.',
  },
];

type Filter = '' | RechargeStatus;

export function AdminRechargePage(): JSX.Element {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const request = useRef(0);
  const [paymentTab, setPaymentTab] = useState('paymob');
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [filter, setFilter] = useState<Filter>('PENDING');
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
  const [channelFilter, setChannelFilter] = useState<'' | AdminRechargeRow['channel']>('');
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
  const shown = channelFilter ? rows.filter((r) => r.channel === channelFilter) : rows;

  async function exportRechargesCsv(): Promise<void> {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const params = new URLSearchParams();
      if (filter) params.set('status', filter);
      if (channelFilter) params.set('channel', channelFilter);
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      if (date) {
        params.set('from', date);
        params.set('to', date);
      }
      const res = await apiResponse(`/admin/ops/exports/recharge-requests?${params.toString()}`, {
        retryOnAuth: true,
        headers: { Accept: 'text/csv' },
      });
      if (!res.ok) throw new Error('EXPORT_FAILED');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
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
    } catch {
      /* ignore */
    }
  }

  const reload = useCallback(async (silent = false) => {
    const current = ++request.current;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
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
      if (!silent && current === request.current) {
        setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      }
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [filter, page, pageSize, debouncedSearch, date, channelFilter]);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    void reload(false);
  }, [reload]);

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (paymentTab !== 'review') return;
    void reloadRef.current(true);
  }, [realtimeTick, paymentTab]);

  const [deepLinkRequestId, setDeepLinkRequestId] = useState<string | null>(() =>
    adminRechargeRequestIdFromHash(),
  );
  const openedDeepLinkRef = useRef<string | null>(null);

  useEffect(() => {
    const syncDeepLink = () => {
      setDeepLinkRequestId(adminRechargeRequestIdFromHash());
    };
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
      .then((row) => {
        if (!active) return;
        open(row);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      });
    return () => {
      active = false;
    };
  }, [deepLinkRequestId, open]);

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
      if (selectedIdRef.current === targetId) {
        setDialogError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      }
    } finally {
      reviewBusyRef.current = false;
      setBusy(false);
    }
  }

  function channelBadgeLabel(ch: AdminRechargeRow['channel']): string {
    return ch === 'INSTAPAY'
      ? t.channelInstapay
      : ch === 'BANK_TRANSFER'
        ? t.channelBank
        : t.channelMobile;
  }

  const isPreviewableImage = selected
    ? /\.(png|jpe?g|webp)$/i.test(selected.proofFilename)
    : false;

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <div className="flex items-center gap-3 border-b border-border/70 pb-4">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconWallet size={20} />
            </span>
            <h1 className="page-title text-ink">{t.adminRechargeTitle}</h1>
          </div>

          <SectionTabs
            compactMobile
            tabs={paymentTabs}
            value={paymentTab}
            prefix="admin-payments"
            label={ar ? 'إدارة الشحن وطرق الدفع' : 'Recharge and payment management'}
            disabled={busy || selected !== null}
            onChange={setPaymentTab}
          />
          <SectionPanel tab={paymentTabs[0]} prefix="admin-payments" active={paymentTab === 'paymob'}>
            {paymentTab === 'paymob' ? <AdminPaymobPaymentsPanel /> : null}
          </SectionPanel>
          <SectionPanel tab={paymentTabs[2]} prefix="admin-payments" active={paymentTab === 'instapay'}>
            {paymentTab === 'instapay' ? <InstaPaySettings expanded /> : null}
          </SectionPanel>
          <SectionPanel tab={paymentTabs[3]} prefix="admin-payments" active={paymentTab === 'vodafone'}>
            {paymentTab === 'vodafone' ? <InstaPaySettings method="vodafone-cash" expanded /> : null}
          </SectionPanel>
          <SectionPanel tab={paymentTabs[1]} prefix="admin-payments" active={paymentTab === 'review'}>
            <div className="my-4 rounded-2xl border border-border bg-field/40 p-4">
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Field
                  id="recharge-request-search"
                  label={
                    ar
                      ? 'ابحث بالاسم أو الهاتف أو المرجع أو بريد الطالب'
                      : 'Search by sender, phone, reference, or student'
                  }
                  startAdornment={<IconSearch size={16} />}
                  className="!mb-0"
                >
                  <input
                    id="recharge-request-search"
                    maxLength={100}
                    className={adornedInputClassName()}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </Field>
                <Field
                  id="recharge-request-date"
                  label={ar ? 'تاريخ التحويل' : 'Transfer date'}
                  className="!mb-0"
                >
                  <FayqDatePicker
                    id="recharge-request-date"
                    value={date}
                    onChange={(val) => {
                      setDate(val);
                      setPage(1);
                    }}
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  {search || date || channelFilter ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearch('');
                        setDate('');
                        setChannelFilter('');
                        setPage(1);
                      }}
                    >
                      <IconClose size={15} />
                      <span>{ar ? 'مسح التصفية' : 'Clear filters'}</span>
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() => void reload()}
                  >
                    {ar ? 'تحديث النتائج' : 'Refresh results'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="admin-recharge-export-csv"
                    disabled={exportBusy}
                    onClick={() => void exportRechargesCsv()}
                  >
                    {exportBusy
                      ? ar ? 'جاري التصدير…' : 'Exporting…'
                      : ar ? 'تصدير CSV' : 'Export CSV'}
                  </Button>
                </div>
              </div>
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
                <div className="flex flex-wrap gap-2" role="group" aria-label={t.filterStatus}>
                  {(['PENDING', 'APPROVED', 'REJECTED', ''] as Filter[]).map((value) => {
                    const active = filter === value;
                    return (
                      <Button
                        key={value === '' ? 'all' : value}
                        size="sm"
                        variant={active ? 'admin' : 'secondary'}
                        aria-pressed={active}
                        className={
                          active
                            ? '!border-admin/60 !bg-admin-selected !text-admin !shadow-none hover:!bg-admin-selected'
                            : ''
                        }
                        onClick={() => {
                          setFilter(value);
                          setPage(1);
                        }}
                      >
                        {value === ''
                          ? t.filterAll
                          : value === 'PENDING'
                            ? t.rechargePending
                            : value === 'APPROVED'
                              ? t.rechargeApproved
                              : t.rechargeRejected}
                      </Button>
                    );
                  })}
                </div>
                <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
                  {ar ? `${pagination.total} طلب` : `${pagination.total} requests`}
                </span>
              </div>
              <div
                className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/50 pt-3"
                role="group"
                aria-label={ar ? 'تصفية بطريقة الدفع' : 'Filter by payment channel'}
              >
                <span className="w-full text-xs font-bold text-muted sm:w-auto">
                  {ar ? 'طريقة الدفع:' : 'Channel:'}
                </span>
                {(['', 'INSTAPAY', 'MOBILE_WALLET', 'BANK_TRANSFER'] as const).map((ch) => {
                  const active = channelFilter === ch;
                  return (
                    <Button
                      key={ch || 'all-channels'}
                      size="sm"
                      variant={active ? 'admin' : 'secondary'}
                      data-testid={`admin-recharge-channel-${ch || 'all'}`}
                      aria-pressed={active}
                      className={
                        active
                          ? '!border-admin/60 !bg-admin-selected !text-admin !shadow-none hover:!bg-admin-selected'
                          : ''
                      }
                      onClick={() => {
                        setChannelFilter(ch);
                        setPage(1);
                      }}
                    >
                      {ch === '' ? t.filterAll : channelBadgeLabel(ch)}
                    </Button>
                  );
                })}
              </div>
            </div>

            {loading ? <Loading text={t.loading} /> : null}
            {error !== null ? (
              <div className="mt-4">
                <Notice kind="error">{localizeCode(t, error)}</Notice>
              </div>
            ) : null}
            {!loading && rows.length === 0 ? (
              <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
                <span
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                  aria-hidden="true"
                >
                  <IconReceipt size={22} />
                </span>
                <p className="text-sm font-bold text-ink">{t.queueEmpty}</p>
                {filter !== '' || search || date || channelFilter ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFilter('');
                      setSearch('');
                      setDate('');
                      setChannelFilter('');
                      setPage(1);
                    }}
                  >
                    <span>{ar ? 'عرض كل الطلبات' : 'Show all requests'}</span>
                  </Button>
                ) : null}
              </div>
            ) : null}

            <ul className="mt-4 space-y-3">
              {rows.length > 0 && !shown.length ? (
                <li className="text-sm text-muted">
                  {ar
                    ? 'مفيش طلبات مطابقة للبحث ده. امسح البحث أو التاريخ عشان تشوف كل الطلبات.'
                    : 'No matching loaded requests. Clear search or date.'}
                </li>
              ) : null}
              {shown.map((row) => (
                <li key={row.id}>
                  <Card className="flex flex-col gap-3 rounded-2xl border-border bg-surface !p-4 transition-colors hover:border-admin-border sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap text-lg font-extrabold tabular-nums text-ink">
                          <Money piastres={row.amountPiastres} />
                        </span>
                        {newRowIds.has(row.id) ? (
                          <span
                            data-testid={`admin-recharge-new-${row.id}`}
                            className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink"
                          >
                            {ar ? 'جديد' : 'New'}
                          </span>
                        ) : null}
                        <span className="inline-flex whitespace-nowrap rounded-full border border-admin-border/70 bg-admin-selected px-2.5 py-0.5 text-xs font-bold text-admin">
                          {channelBadgeLabel(row.channel)}
                        </span>
                        <span className="w-full text-sm font-bold text-ink sm:w-auto">
                          {row.senderName}
                        </span>
                      </div>
                      <div className="grid gap-1.5 text-xs tabular-nums text-ink/85 sm:grid-cols-2 sm:gap-x-4">
                        {row.senderPhone ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-muted">{ar ? 'الهاتف:' : 'Phone:'}</span>
                            <button
                              type="button"
                              data-testid={`admin-copy-phone-${row.id}`}
                              onClick={() => void copyPhone(row.id, row.senderPhone ?? '')}
                              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-border bg-field px-2.5 py-0.5 font-mono text-xs font-semibold text-ink/90 transition-colors hover:border-admin-border hover:text-ink"
                              title={ar ? 'انسخ رقم المحوِّل' : 'Copy sender phone'}
                              dir="ltr"
                            >
                              <span>{row.senderPhone}</span>
                              <span className="font-sans text-[11px] font-bold text-admin">
                                {copiedPhoneId === row.id
                                  ? ar
                                    ? '✓ تم النسخ'
                                    : '✓ Copied'
                                  : ar
                                    ? 'نسخ'
                                    : 'Copy'}
                              </span>
                            </button>
                          </div>
                        ) : null}
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-muted">{ar ? 'المرجع:' : 'Reference:'}</span>
                          <span className="font-mono font-semibold text-ink/90" dir="ltr">
                            {row.referenceNorm}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-muted">{ar ? 'التاريخ:' : 'Date:'}</span>
                          <span className="inline-flex items-center gap-1">
                            <IconClock size={12} />
                            <span>
                              {new Date(row.transferDate).toLocaleDateString(
                                ar ? 'ar-EG-u-nu-latn' : 'en-GB',
                                { timeZone: 'Africa/Cairo' },
                              )}
                            </span>
                          </span>
                        </div>
                        {row.proofFilename ? (
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 font-semibold text-muted">
                              {ar ? 'الإيصال:' : 'Receipt:'}
                            </span>
                            <span className="min-w-0 truncate">{row.proofFilename}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <RequestStatus status={row.status} />
                        {row.status === 'PENDING' ? (() => {
                          const ageHours = (Date.now() - new Date(row.createdAt).getTime()) / 3_600_000;
                          if (ageHours < 2) return null;
                          const urgent = ageHours >= 6;
                          return (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                urgent
                                  ? 'bg-rejected-bg text-rejected-fg'
                                  : 'bg-pending-bg text-pending-fg'
                              }`}
                            >
                              <IconClock size={11} />
                              {ar
                                ? `معلّق منذ ${Math.floor(ageHours)} س`
                                : `Pending ${Math.floor(ageHours)}h`}
                            </span>
                          );
                        })() : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {row.proofFilename ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => open(row)}
                          >
                            <span>{ar ? 'عرض الإيصال' : 'View receipt'}</span>
                          </Button>
                        ) : null}
                        <Button
                          variant={row.status === 'PENDING' ? 'admin' : 'secondary'}
                          size="sm"
                          onClick={() => open(row)}
                        >
                          <IconReceipt size={15} />
                          <span>
                            {row.status === 'PENDING'
                              ? ar
                                ? 'مراجعة والبت'
                                : 'Review & decide'
                              : ar
                                ? 'عرض التفاصيل'
                                : 'View details'}
                          </span>
                        </Button>
                      </div>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>

            {pagination.total > pagination.pageSize ? (
              <Pagination
                {...pagination}
                id="admin-requests"
                disabled={loading || busy || selected !== null}
                onPage={setPage}
                onSize={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            ) : null}

            <Dialog open={selected !== null} title={t.reviewTitle} size="xl" onClose={closeDialog}>
              {selected !== null ? (
                <div className="text-start">
                  <div className={`grid gap-4 ${isPreviewableImage ? 'sm:grid-cols-2' : ''}`}>
                    <div className="space-y-3">
                      <div className="rounded-xl border border-admin-border bg-admin-surface p-3.5">
                        <p className="text-xl font-extrabold tabular-nums text-ink">
                          <Money piastres={selected.amountPiastres} />
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-muted">
                          {selected.senderName} · {channelBadgeLabel(selected.channel)}
                        </p>
                        <p className="mt-1 break-all font-mono text-xs tabular-nums text-admin" dir="ltr">
                          {selected.referenceNorm}
                        </p>
                      </div>
                      <dl className="divide-y divide-border/70 rounded-xl border border-border bg-field/40 px-3.5 text-xs tabular-nums sm:text-sm">
                        <div className="py-2">
                          <dt className="text-muted">{ar ? 'تاريخ التحويل' : 'Transfer date'}</dt>
                          <dd className="mt-0.5 font-semibold text-ink">
                            {new Date(selected.transferDate).toLocaleString(ar ? 'ar-EG' : 'en-GB', {
                              timeZone: 'Africa/Cairo',
                            })}
                          </dd>
                        </div>
                        <div className="py-2">
                          <dt className="text-muted">{ar ? 'رقم الطلب' : 'Request reference'}</dt>
                          <dd dir="ltr" className="mt-0.5 break-all font-mono text-xs text-ink">
                            {selected.id}
                          </dd>
                        </div>
                        <div className="py-2">
                          <dt className="text-muted">{ar ? 'حجم ملف الإيصال' : 'Proof size'}</dt>
                          <dd className="mt-0.5 font-semibold text-ink">
                            {Math.ceil(selected.proofSize / 1024)} KB
                          </dd>
                        </div>
                      </dl>
                      <a
                        className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 break-all text-sm font-bold text-admin underline underline-offset-4"
                        href={proofUrl(selected.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="min-w-0 break-all">
                          {t.proofOpen} ({selected.proofFilename})
                        </span>
                        <IconExternalLink size={15} />
                      </a>
                    </div>
                    {isPreviewableImage ? (
                      <div className="flex items-center justify-center rounded-xl border border-border bg-field p-2">
                        <img
                          src={proofUrl(selected.id)}
                          alt={
                            ar
                              ? 'صورة الإيصال المرفوعة؛ اتأكد من وصول التحويل فعليًا قبل الموافقة'
                              : 'Submitted transfer proof; verify receipt independently'
                          }
                          className="max-h-72 w-full rounded-lg object-contain"
                        />
                      </div>
                    ) : null}
                  </div>

                  {dialogDone !== null ? (
                    <div className="mt-4">
                      <Notice kind="success">
                        {dialogDone === 'APPROVE' ? t.reviewApproved : t.reviewRejected}
                      </Notice>
                    </div>
                  ) : null}
                  {dialogError !== null ? (
                    <div className="mt-4">
                      <Notice kind="error">{localizeCode(t, dialogError)}</Notice>
                    </div>
                  ) : null}
                  {selected.status !== 'PENDING' ? (
                    <div className="mt-4 space-y-2 rounded-xl border border-border bg-field/50 p-3.5">
                      <RequestStatus status={selected.status} />
                      <p className="text-sm text-muted">
                        {ar
                          ? 'الطلب ده اتراجع بالفعل. القرار محفوظ وما ينفعش يتغيّر.'
                          : 'This request has already been reviewed. Its decision is saved and cannot be changed.'}
                      </p>
                    </div>
                  ) : null}
                  {selected.status === 'PENDING' && dialogDone === null ? (
                    <div className="mt-4 border-t border-border/70 pt-4">
                      <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t.reviewDecision}>
                        <label
                          className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control border px-3.5 py-2 text-sm font-bold transition-colors ${
                            decision === 'APPROVE'
                              ? 'border-admin bg-admin-selected text-admin'
                              : 'border-border bg-field text-ink'
                          }`}
                        >
                          <input
                            type="radio"
                            name="decision"
                            checked={decision === 'APPROVE'}
                            onChange={() => {
                              setDecision('APPROVE');
                              setReasonMissing(false);
                            }}
                          />
                          <span>{t.approveAction}</span>
                        </label>
                        <label
                          className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control border px-3.5 py-2 text-sm font-bold transition-colors ${
                            decision === 'REJECT'
                              ? 'border-error-fg bg-error-bg text-error-fg'
                              : 'border-border bg-field text-ink'
                          }`}
                        >
                          <input
                            type="radio"
                            name="decision"
                            checked={decision === 'REJECT'}
                            onChange={() => setDecision('REJECT')}
                          />
                          <span>{t.rejectAction}</span>
                        </label>
                      </div>
                      {decision === 'REJECT' ? (
                        <Field id="review-reason" label={t.rejectReason} className="mt-3">
                          <textarea
                            id="review-reason"
                            ref={reasonRef}
                            aria-invalid={reasonMissing || undefined}
                            aria-describedby={reasonMissing ? 'review-reason-error' : undefined}
                            rows={3}
                            value={reason}
                            onChange={(e) => {
                              setReason(e.target.value);
                              if (e.target.value.trim()) setReasonMissing(false);
                            }}
                            className={textInputClassName(reasonMissing)}
                          />
                          {reasonMissing ? (
                            <p id="review-reason-error" role="alert" className="mt-2 text-sm font-semibold text-error-fg">
                              {ar
                                ? 'اكتب سبب الرفض الأول قبل ما تأكد القرار.'
                                : 'Enter a rejection reason before confirming the decision.'}
                            </p>
                          ) : null}
                        </Field>
                      ) : null}
                      {decision === 'APPROVE' ? (
                        <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-control border border-admin-border/70 bg-admin-surface p-3">
                          <input
                            type="checkbox"
                            checked={verified}
                            onChange={(e) => setVerified(e.target.checked)}
                            className="mt-1 h-4 w-4"
                          />
                          <span className="text-sm font-semibold text-ink">{t.receiptVerified}</span>
                        </label>
                      ) : null}
                      <p className="mt-2 text-xs text-muted sm:text-sm">
                        {decision === 'APPROVE' ? t.approveEffect : t.rejectEffect}
                      </p>
                    </div>
                  ) : null}
                  <FormActions className="mt-4">
                    {selected.status === 'PENDING' && dialogDone === null ? (
                      <Button
                        variant={decision === 'REJECT' ? 'danger' : 'admin'}
                        onClick={() => void submitReview()}
                        disabled={busy || dialogDone !== null || (decision === 'APPROVE' && !verified)}
                        disabledReason={
                          busy
                            ? undefined
                            : dialogDone !== null
                              ? {
                                  ar: 'الطلب ده اتنفّذ خلاص. اقفل النافذة دي.',
                                  en: 'This request has been processed. Close this dialog to view the result.',
                                }
                              : {
                                  ar: 'اتأكد الأول إن التحويل وصلك وعلّم على مربع التأكيد قبل الموافقة.',
                                  en: 'Verify the transfer was received and check the confirmation box before approving.',
                                }
                        }
                      >
                        <IconCheck size={16} />
                        <span>{t.confirmReview}</span>
                      </Button>
                    ) : null}
                    {dialogDone !== null ? (() => {
                      const nextPending = rows.find(
                        (r) => r.status === 'PENDING' && r.id !== selected.id,
                      );
                      return nextPending ? (
                        <Button
                          variant="admin"
                          onClick={() => open(nextPending)}
                        >
                          <span>{ar ? 'الطلب المعلّق التالي' : 'Next pending request'}</span>
                        </Button>
                      ) : null;
                    })() : null}
                    <Button variant="secondary" onClick={closeDialog}>
                      {t.close}
                    </Button>
                  </FormActions>
                </div>
              ) : null}
            </Dialog>
          </SectionPanel>
        </Container>
      </section>
    </main>
  );
}
