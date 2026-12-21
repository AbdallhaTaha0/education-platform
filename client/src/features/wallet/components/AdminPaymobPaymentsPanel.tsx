import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { Loading, Notice } from '../../../components/ui/Notice';
import { Pagination } from '../../../components/ui/Pagination';
import { useLang } from '../../../i18n';
import { formatEgp } from '../../catalog/types/models';
import {
  fetchAdminPaymobPayments,
  refundAdminPaymobPayment,
  type AdminPaymobPaymentRow,
} from '../../purchase/api/paymob';

const STATUS_OPTIONS = ['', 'PAID', 'REFUNDED', 'VOIDED', 'PENDING', 'EXPIRED', 'FAILED'] as const;

export function canRefundPaymobPayment(
  row: Pick<AdminPaymobPaymentRow, 'status' | 'paymobTransactionId'>,
): boolean {
  return row.status === 'PAID' && Boolean(row.paymobTransactionId);
}

export function paymobStatusLabel(status: AdminPaymobPaymentRow['status'], ar: boolean): string {
  const map: Record<AdminPaymobPaymentRow['status'], [string, string]> = {
    PAID: ['مدفوع', 'Paid'],
    REFUNDED: ['تم الاسترجاع', 'Refunded'],
    VOIDED: ['ملغي (Void)', 'Voided'],
    PENDING: ['قيد الانتظار', 'Pending'],
    FAILED: ['فشل', 'Failed'],
    EXPIRED: ['منتهي', 'Expired'],
  };
  return map[status]?.[ar ? 0 : 1] ?? status;
}

export function AdminPaymobPaymentsPanel(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<AdminPaymobPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [target, setTarget] = useState<AdminPaymobPaymentRow | null>(null);
  const [mode, setMode] = useState<'REFUND' | 'VOID'>('REFUND');
  const [reason, setReason] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const refundBusyRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchAdminPaymobPayments({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        page,
        pageSize,
      });
      setRows(res.payments);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? ar
            ? 'تعذّر تحميل مدفوعات Paymob حاليًا.'
            : 'Unable to load Paymob payments right now.'
          : ar
            ? 'حدث خطأ أثناء تحميل المدفوعات.'
            : 'An error occurred while loading payments.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, debouncedSearch, page, pageSize, ar]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function openRefundDialog(row: AdminPaymobPaymentRow): void {
    setTarget(row);
    setMode('REFUND');
    setReason('');
    setAdminPassword('');
    setDialogError('');
  }

  function closeRefundDialog(): void {
    if (busy) return;
    setTarget(null);
    setAdminPassword('');
    setDialogError('');
  }

  async function submitRefund(): Promise<void> {
    if (!target || busy || refundBusyRef.current) return;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      setDialogError(ar ? 'يرجى كتابة سبب الاسترجاع.' : 'Please enter a refund reason.');
      return;
    }
    if (!adminPassword) {
      setDialogError(ar ? 'يرجى إدخال كلمة مرور المسؤول للتأكيد.' : 'Please enter your admin password to confirm.');
      return;
    }

    refundBusyRef.current = true;
    setBusy(true);
    setDialogError('');
    setFeedback('');
    try {
      const res = await refundAdminPaymobPayment(target.id, {
        adminPassword,
        reason: cleanReason,
        mode,
      });
      setTarget(null);
      setAdminPassword('');
      setFeedback(
        res.alreadyRefunded
          ? ar
            ? `الطلب ${res.merchantOrderId} تم استرجاعه أو إلغاؤه مسبقًا (${paymobStatusLabel(res.status, true)}).`
            : `Order ${res.merchantOrderId} was already refunded or voided (${paymobStatusLabel(res.status, false)}).`
          : ar
            ? `تم تنفيذ ${mode === 'VOID' ? 'الإلغاء (Void)' : 'الاسترجاع'} للطلب ${res.merchantOrderId}. الاشتراكات الملغاة: ${res.revokedSubscriptionsCount} · الحصص القادمة الملغاة: ${res.cancelledUpcomingSlotsCount}.`
            : `${mode === 'VOID' ? 'Void' : 'Refund'} completed for ${res.merchantOrderId}. Revoked subscriptions: ${res.revokedSubscriptionsCount} · Cancelled upcoming slots: ${res.cancelledUpcomingSlotsCount}.`,
      );
      await reload();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'SERVICE_ERROR';
      setDialogError(
        code === 'INVALID_CREDENTIALS'
          ? ar
            ? 'كلمة مرور المسؤول غير صحيحة.'
            : 'Admin password is incorrect.'
          : code === 'PAYMOB_NOT_CONFIGURED'
            ? ar
              ? 'مفتاح Paymob السري غير مفعّل بعد.'
              : 'Paymob secret key is not configured yet.'
            : code === 'PAYMOB_REFUND_FAILED'
              ? ar
                ? 'رفضت بوابة Paymob عملية الاسترجاع. تحقّق من لوحة تحكم Paymob.'
                : 'Paymob rejected the refund request. Check the Paymob dashboard.'
              : code === 'PAYMENT_NOT_REFUNDABLE'
                ? ar
                  ? 'يمكن استرجاع المدفوعات بحالة مدفوع فقط.'
                  : 'Only PAID transactions can be refunded.'
                : ar
                  ? 'تعذّر تنفيذ الاسترجاع حاليًا.'
                  : 'Unable to process the refund right now.',
      );
    } finally {
      refundBusyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label={ar ? 'ابحث في مدفوعات Paymob' : 'Search Paymob payments'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            ar
              ? 'ابحث بالبريد أو الهاتف أو رقم الطلب أو رقم عملية Paymob'
              : 'Search by email, phone, order ID, or Paymob Tx ID'
          }
          className={`${textInputClassName(false)} min-w-[240px] flex-1`}
        />
        {search ? (
          <Button
            variant="secondary"
            onClick={() => {
              setSearch('');
              setDebouncedSearch('');
              setPage(1);
            }}
          >
            {ar ? 'مسح' : 'Clear'}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt || 'ALL'}
              type="button"
              onClick={() => {
                setStatusFilter(opt);
                setPage(1);
              }}
              className={`rounded-control border px-3 py-1.5 text-xs font-bold transition-colors ${
                statusFilter === opt
                  ? 'border-admin-border bg-admin-selected text-admin'
                  : 'border-border bg-elevated text-muted hover:text-ink'
              }`}
            >
              {opt ? paymobStatusLabel(opt as AdminPaymobPaymentRow['status'], ar) : ar ? 'الكل' : 'All'}
            </button>
          ))}
        </div>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>
          {ar ? 'تحديث' : 'Refresh'}
        </Button>
      </div>

      {feedback ? <Notice kind="success">{feedback}</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}

      {loading ? (
        <Loading text={ar ? 'جاري تحميل مدفوعات Paymob…' : 'Loading Paymob payments…'} />
      ) : rows.length === 0 ? (
        <Card className="rounded-xl !p-6 text-sm text-muted">
          {ar ? 'لا توجد معاملات Paymob مطابقة حاليًا.' : 'No matching Paymob transactions yet.'}
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Card key={row.id} className="rounded-xl !p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-ink">{row.student.displayName}</span>
                    <span className="rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-bold text-ink">
                      {paymobStatusLabel(row.status, ar)}
                    </span>
                    {row.status === 'PAID' && row.failureReason === 'DUPLICATE_PAYMENT_NEEDS_REFUND' ? (
                      <span className="rounded-full border border-error-fg/50 bg-error-bg px-2.5 py-0.5 text-xs font-bold text-error-fg">
                        {ar ? 'دفع مكرر — يحتاج استرجاع' : 'Duplicate payment — needs refund'}
                      </span>
                    ) : null}
                    <span className="text-xs font-semibold text-muted">
                      {row.targetType === 'PACKAGE' ? (ar ? 'باقة 3 دورات' : '3-Course Package') : ar ? 'دورة' : 'Course'}
                    </span>
                  </div>
                  <p dir="ltr" className="break-all text-xs text-muted">
                    {row.student.email} · {row.student.phone}
                  </p>
                  <p dir="ltr" className="break-all text-xs font-mono text-muted">
                    Order: {row.merchantOrderId}
                    {row.paymobTransactionId ? ` · Tx: ${row.paymobTransactionId}` : ''}
                  </p>
                  {row.refundedAt ? (
                    <p className="text-xs font-semibold text-pending-fg">
                      {ar
                        ? `مسترجع: ${row.refundReason ?? '—'}${row.refundTransactionId ? ` (${row.refundTransactionId})` : ''}`
                        : `Refunded: ${row.refundReason ?? '—'}${row.refundTransactionId ? ` (${row.refundTransactionId})` : ''}`}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="text-base font-extrabold tabular-nums text-ink">
                    {formatEgp(row.amountPiastres, lang)}
                  </span>
                  {canRefundPaymobPayment(row) ? (
                    <Button variant="danger" onClick={() => openRefundDialog(row)}>
                      {ar ? 'استرجاع وإلغاء الاشتراك' : 'Refund & Revoke'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {total > pageSize ? (
        <Pagination
          id="admin-paymob-pagination"
          page={page}
          pageSize={pageSize}
          total={total}
          onPage={setPage}
          onSize={(size: number) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      ) : null}

      <Dialog
        open={target !== null}
        title={ar ? 'تأكيد الاسترجاع وإلغاء الاشتراك' : 'Confirm refund & revoke access'}
        onClose={closeRefundDialog}
      >
        {target ? (
          <div className="space-y-4 text-start">
            <p className="text-sm text-muted">
              {ar
                ? `سيتم استرجاع المبلغ بالكامل (${formatEgp(target.amountPiastres, 'ar')}) للطالب ${target.student.displayName} عبر Paymob، وإلغاء الاشتراكات المرتبطة وأي حصص قادمة غير مفعّلة.`
                : `This will issue a full ${formatEgp(target.amountPiastres, 'en')} refund to ${target.student.displayName} via Paymob, revoke linked subscriptions, and cancel any unfulfilled upcoming package slots.`}
            </p>

            <div className="flex gap-3 text-sm font-semibold">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="paymob-refund-mode"
                  checked={mode === 'REFUND'}
                  onChange={() => setMode('REFUND')}
                />
                <span>{ar ? 'Refund (بعد التسوية)' : 'Refund (settled)'}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="paymob-refund-mode"
                  checked={mode === 'VOID'}
                  onChange={() => setMode('VOID')}
                />
                <span>{ar ? 'Void (نفس اليوم)' : 'Void (same day)'}</span>
              </label>
            </div>

            <Field id="paymob-refund-reason" label={ar ? 'سبب الاسترجاع' : 'Refund reason'}>
              <input
                id="paymob-refund-reason"
                type="text"
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={textInputClassName(false)}
                placeholder={ar ? 'مثال: طلب الطالب خلال 14 يومًا قبل المشاهدة' : 'e.g. Student request within 14 days (unwatched)'}
              />
            </Field>

            <Field id="paymob-refund-password" label={ar ? 'كلمة مرور المسؤول للتأكيد' : 'Admin password confirmation'}>
              <input
                id="paymob-refund-password"
                type="password"
                autoComplete="current-password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                className={textInputClassName(false)}
              />
            </Field>

            {dialogError ? <Notice kind="error">{dialogError}</Notice> : null}

            <FormActions>
              <Button variant="danger" onClick={() => void submitRefund()} disabled={busy}>
                {busy
                  ? ar
                    ? 'جاري التنفيذ…'
                    : 'Processing…'
                  : ar
                    ? 'تأكيد الاسترجاع النهائي'
                    : 'Confirm refund'}
              </Button>
              <Button variant="secondary" onClick={closeRefundDialog} disabled={busy}>
                {ar ? 'إلغاء' : 'Cancel'}
              </Button>
            </FormActions>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
