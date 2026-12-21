import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconCopy, IconShare, IconTrash } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { displayDeadline } from '../../academic/model';

interface ParentLinkRow {
  id: string;
  label: string | null;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
}

export function AdminParentReportLinksDialog({
  open,
  onClose,
  studentId,
  studentName,
  parentPhone,
}: {
  open: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
  parentPhone?: string | null;
}): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [links, setLinks] = useState<ParentLinkRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { links: ParentLinkRow[] } }>(
        `/admin/students/${encodeURIComponent(studentId)}/parent-report-links`,
      );
      setLinks(res.data.links);
    } catch {
      setError(ar ? 'تعذّر تحميل روابط ولي الأمر.' : 'Could not load parent report links.');
    } finally {
      setLoading(false);
    }
  }, [studentId, ar]);

  useEffect(() => {
    if (open) {
      setCreatedUrl(null);
      void load();
    }
  }, [open, load]);

  if (!open) return null;

  async function createLink(): Promise<void> {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { id: string; token: string; path: string; expiresAt: string } }>(
        `/admin/students/${encodeURIComponent(studentId)}/parent-report-links`,
        {
          method: 'POST',
          body: { expiresInDays: 30, label: ar ? 'تقرير متابعة' : 'Progress report' },
        },
      );
      setCreatedUrl(`${window.location.origin}${res.data.path}`);
      await load();
    } catch {
      setError(ar ? 'تعذّر إنشاء الرابط.' : 'Could not create link.');
    } finally {
      setCreating(false);
    }
  }

  async function revokeLink(linkId: string): Promise<void> {
    try {
      await apiFetch(
        `/admin/students/${encodeURIComponent(studentId)}/parent-report-links/${encodeURIComponent(linkId)}`,
        { method: 'DELETE' },
      );
      await load();
    } catch {
      setError(ar ? 'تعذّر إلغاء الرابط.' : 'Could not revoke link.');
    }
  }

  const digits = parentPhone ? parentPhone.replace(/\D/g, '') : '';
  const waTarget = digits.startsWith('0') && digits.length === 11 ? `2${digits}` : digits;
  const waMessage = createdUrl
    ? ar
      ? `السلام عليكم ولي أمر الطالب/ة ${studentName}، يمكنك متابعة تقدم الطالب والدرجات من منصة فائق عبر الرابط التالي:\n${createdUrl}`
      : `Hello, you can follow ${studentName}'s progress on FAYQ here:\n${createdUrl}`
    : '';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={ar ? `روابط متابعة ولي الأمر — ${studentName}` : `Parent Report Links — ${studentName}`}
    >
      <div className="space-y-4 text-start">
        <p className="text-sm text-muted">
          {ar
            ? 'أنشئ رابط قراءة فقط (صالح 30 يوم، بدون تسجيل دخول) لولي الأمر. يمكنك إلغاؤه في أي وقت.'
            : 'Generate a read-only link (valid 30 days, no login required) for the parent. Revoke anytime.'}
        </p>

        <Button size="sm" variant="admin" disabled={creating} onClick={createLink}>
          {creating
            ? ar ? 'جاري الإنشاء...' : 'Creating...'
            : ar ? 'إنشاء رابط متابعة جديد' : 'Create new report link'}
        </Button>

        {createdUrl ? (
          <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
            <p className="text-xs font-bold text-primary-strong">
              {ar ? 'انسخ الرابط الآن (لن يظهر مرة أخرى):' : 'Copy this link now (shown once):'}
            </p>
            <input
              type="text"
              readOnly
              value={createdUrl}
              dir="ltr"
              className={textInputClassName(false, '!py-1.5 font-mono text-xs')}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    if (!navigator.clipboard?.writeText) return;
                    await navigator.clipboard.writeText(createdUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  } catch {
                    // Clipboard unavailable; input stays selectable for manual copy.
                  }
                }}
              >
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                <span>{copied ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ' : 'Copy'}</span>
              </Button>
              <a
                href={`https://wa.me/${waTarget}?text=${encodeURIComponent(waMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-ink hover:bg-interactive"
              >
                <IconShare size={14} />
                <span>{ar ? 'إرسال واتساب' : 'Send WhatsApp'}</span>
              </a>
            </div>
          </div>
        ) : null}

        {error ? <Notice kind="error" inline>{error}</Notice> : null}

        <div className="space-y-2">
          {loading ? (
            <p className="text-xs text-muted">{ar ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : links.length === 0 ? (
            <p className="text-xs text-muted">{ar ? 'لا توجد روابط منشأة بعد.' : 'No links created yet.'}</p>
          ) : (
            links.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-bold text-ink">
                    {l.label || (ar ? 'رابط متابعة' : 'Report link')}
                    {l.revokedAt ? (
                      <span className="ms-2 text-rejected-fg">{ar ? '(ملغي)' : '(Revoked)'}</span>
                    ) : null}
                  </p>
                  <p className="text-muted">
                    {ar ? 'ينتهي: ' : 'Expires: '}
                    {displayDeadline(l.expiresAt, lang)}
                  </p>
                </div>
                {!l.revokedAt ? (
                  <button
                    type="button"
                    onClick={() => revokeLink(l.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold text-rejected-fg hover:bg-rejected-bg"
                  >
                    <IconTrash size={13} />
                    <span>{ar ? 'إلغاء' : 'Revoke'}</span>
                  </button>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function AdminWalletAdjustDialog({
  open,
  onClose,
  studentId,
  studentName,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
  onSuccess?: () => void;
}): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [direction, setDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [egpAmount, setEgpAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const makeKey = () =>
    `adj-${studentId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeKey);

  useEffect(() => {
    if (open) {
      setDirection('CREDIT');
      setEgpAmount('');
      setReason('');
      setConfirmed(false);
      setError(null);
      setDone(null);
      setIdempotencyKey(makeKey());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, studentId]);

  if (!open) return null;

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const numeric = Number(egpAmount);
    const piastres = Math.round(numeric * 100);
    if (!Number.isFinite(numeric) || piastres < 1) {
      setError(ar ? 'أدخل مبلغاً صحيحاً بالجنيه.' : 'Enter a valid EGP amount.');
      return;
    }
    if (reason.trim().length < 5) {
      setError(ar ? 'السبب إجباري (5 أحرف على الأقل).' : 'Reason is required (min 5 characters).');
      return;
    }
    if (!confirmed) {
      setError(ar ? 'أكد العملية أولاً.' : 'Please confirm the adjustment first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { balancePiastres: number } }>(`/admin/wallets/${encodeURIComponent(studentId)}/adjust`, {
        method: 'POST',
        body: {
          direction,
          amountPiastres: piastres,
          reason: reason.trim(),
          idempotencyKey,
        },
      });
      setDone(
        ar
          ? `تم التعديل بنجاح. الرصيد الجديد: ${(res.data.balancePiastres / 100).toFixed(2)} ج.م`
          : `Adjustment complete. New balance: ${(res.data.balancePiastres / 100).toFixed(2)} EGP`,
      );
      onSuccess?.();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(
        code === 'INSUFFICIENT_FUNDS'
          ? ar ? 'رصيد الطالب غير كافٍ للخصم.' : 'Student wallet has insufficient balance.'
          : ar ? 'تعذّر تنفيذ تعديل الرصيد.' : 'Could not apply wallet adjustment.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={ar ? `تعديل رصيد المحفظة — ${studentName}` : `Adjust Wallet — ${studentName}`}
    >
      <form onSubmit={submit} className="space-y-4 text-start">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setDirection('CREDIT');
              setIdempotencyKey(makeKey());
            }}
            className={`flex-1 rounded-xl border px-3 py-2 text-sm font-bold ${
              direction === 'CREDIT'
                ? 'border-approved-fg bg-approved-bg text-approved-fg'
                : 'border-border bg-canvas text-muted'
            }`}
          >
            {ar ? 'إضافة رصيد / استرداد (+)' : 'Credit / Refund (+)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('DEBIT');
              setIdempotencyKey(makeKey());
            }}
            className={`flex-1 rounded-xl border px-3 py-2 text-sm font-bold ${
              direction === 'DEBIT'
                ? 'border-rejected-fg bg-rejected-bg text-rejected-fg'
                : 'border-border bg-canvas text-muted'
            }`}
          >
            {ar ? 'خصم رصيد (-)' : 'Debit (-)'}
          </button>
        </div>

        <Field label={ar ? 'المبلغ (بالجنيه المصري)' : 'Amount (EGP)'} id="adj-amount">
          <input
            id="adj-amount"
            type="number"
            step="0.01"
            min="0.01"
            value={egpAmount}
            onChange={(e) => {
              setEgpAmount(e.target.value);
              setIdempotencyKey(makeKey());
            }}
            className={textInputClassName(false)}
            dir="ltr"
          />
        </Field>

        <Field label={ar ? 'السبب (إجباري — يظهر في سجل التدقيق)' : 'Reason (required — audited)'} id="adj-reason">
          <textarea
            id="adj-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className={textInputClassName(false)}
            maxLength={500}
          />
        </Field>

        <label className="flex items-start gap-2 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            {ar
              ? 'أؤكد أن هذا التعديل المالي صحيح وسيتم تسجيله بشكل دائم في دفتر المحفظة وسجل التدقيق.'
              : 'I confirm this wallet adjustment is accurate and will be permanently logged in the ledger and audit trail.'}
          </span>
        </label>

        {error ? <Notice kind="error" inline>{error}</Notice> : null}
        {done ? <Notice kind="info" inline>{done}</Notice> : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </Button>
          <Button type="submit" variant="admin" size="sm" disabled={busy || !confirmed || Boolean(done)}>
            {busy ? (ar ? 'جاري التنفيذ...' : 'Applying...') : ar ? 'تنفيذ التعديل' : 'Apply adjustment'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
