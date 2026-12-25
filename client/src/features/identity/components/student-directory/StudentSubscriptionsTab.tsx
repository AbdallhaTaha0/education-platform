import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../auth';
import { StatusBadge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import { textInputClassName } from '../../../../components/ui/Field';
import { Notice } from '../../../../components/ui/Notice';
import { formatDate } from '../../../../utils/format';
import { SubscriptionGrantForm } from './SubscriptionGrantForm';
import type { StudentSubscriptionRow } from './types';

interface StudentSubscriptionsTabProps {
  studentId: string;
  ar: boolean;
}

export function StudentSubscriptionsTab({
  studentId,
  ar,
}: StudentSubscriptionsTabProps): JSX.Element {
  const [notice, setNotice] = useState('');
  const [subsData, setSubsData] = useState<StudentSubscriptionRow[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'shorten' | 'revoke' | null>(null);
  const [expiryInput, setExpiryInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSubscriptions = useCallback(async () => {
    setSubsLoading(true);
    try {
      const res = await apiFetch<{ data: { subscriptions: StudentSubscriptionRow[] } }>(
        `/admin/ops/students/${studentId}/subscriptions`,
        { retryOnAuth: true },
      );
      setSubsData(res.data.subscriptions ?? []);
    } catch {
      setSubsData([]);
    } finally {
      setSubsLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    setNotice('');
    setActionId(null);
    setActionMode(null);
    void loadSubscriptions();
  }, [loadSubscriptions]);

  async function submitUpdate(sub: StudentSubscriptionRow): Promise<void> {
    if (busy || !reasonInput.trim()) return;
    setBusy(true);
    setNotice('');
    try {
      if (actionMode === 'revoke') {
        await apiFetch(`/admin/ops/subscriptions/${sub.id}/revoke`, {
          method: 'POST',
          retryOnAuth: true,
          body: { reason: reasonInput.trim() },
        });
        setNotice(
          ar
            ? 'تمت إزالة الاشتراك وإخفاء الكورس من لوحة الطالب.'
            : 'Access removed and hidden from the student dashboard.',
        );
      } else {
        const nextExpiry = expiryInput.trim() ? `${expiryInput.trim()}T23:59:59.000Z` : null;
        await apiFetch(`/admin/ops/subscriptions/${sub.id}`, {
          method: 'PATCH',
          retryOnAuth: true,
          body: { expiresAt: nextExpiry, reason: reasonInput.trim() },
        });
        setNotice(ar ? 'تم تحديث تاريخ انتهاء الاشتراك بنجاح.' : 'Subscription expiry updated.');
      }
      setActionId(null);
      setActionMode(null);
      setExpiryInput('');
      setReasonInput('');
      await loadSubscriptions();
    } catch {
      setNotice(
        ar
          ? 'تعذّر تنفيذ الإجراء على الاشتراك. تأكد من البيانات وحاول مرة أخرى.'
          : 'Could not update subscription. Please check inputs and retry.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      id="student-drawer-panel-subscriptions"
      role="tabpanel"
      aria-labelledby="student-drawer-tab-subscriptions"
      className="space-y-4 text-sm"
    >
      <SubscriptionGrantForm
        studentId={studentId}
        ar={ar}
        notice={notice}
        onNotice={setNotice}
        onGranted={loadSubscriptions}
      />

      <div>
        <p className="mb-2 text-xs font-bold text-muted">
          {ar ? 'اشتراكات الطالب الحالية والسابقة' : 'Student subscriptions'}
        </p>
        {subsLoading ? (
          <p className="text-xs text-muted">{ar ? 'جاري التحميل…' : 'Loading…'}</p>
        ) : subsData.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted">
            {ar ? 'لا توجد اشتراكات مسجّلة لهذا الطالب.' : 'No subscriptions recorded for this student.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {subsData.map((sub) => {
              const editing = actionId === sub.id;
              const tone =
                sub.state === 'REVOKED'
                  ? 'error'
                  : sub.state === 'ACTIVE'
                    ? 'success'
                    : 'neutral';
              const label =
                sub.state === 'REVOKED'
                  ? ar ? 'مزال' : 'Revoked'
                  : sub.state === 'ACTIVE'
                    ? ar ? 'نشط' : 'Active'
                    : sub.state === 'EXPIRED'
                      ? ar ? 'منتهي' : 'Expired'
                      : ar ? 'مجدول' : 'Scheduled';
              return (
                <li key={sub.id} className="space-y-2 rounded-xl border border-border bg-surface p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-bold text-ink">
                        {(ar ? sub.courseTitleAr : sub.courseTitleEn) || sub.courseId}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={tone} className="px-2 py-0 text-[11px]">
                          {label}
                        </StatusBadge>
                        {sub.packageDerived ? (
                          <StatusBadge tone="warning" className="px-2 py-0 text-[11px]">
                            {ar ? 'ضمن باقة' : 'Package-derived'}
                          </StatusBadge>
                        ) : null}
                        <span className="tabular-nums text-muted">
                          {sub.expiresAt
                            ? `${ar ? 'ينتهي:' : 'Expires:'} ${formatDate(sub.expiresAt, ar)}`
                            : ar ? 'حتى الإزالة اليدوية' : 'Until removed'}
                        </span>
                      </div>
                      {sub.revokedReason ? (
                        <p className="text-[11px] text-error-fg">
                          {ar ? `سبب الإزالة: ${sub.revokedReason}` : `Revoked reason: ${sub.revokedReason}`}
                        </p>
                      ) : null}
                    </div>
                    {sub.state !== 'REVOKED' ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setActionId(sub.id);
                            setActionMode('shorten');
                            setExpiryInput(sub.expiresAt ? sub.expiresAt.slice(0, 10) : '');
                            setReasonInput('');
                          }}
                        >
                          {ar ? 'تعديل المدة' : 'Edit expiry'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setActionId(sub.id);
                            setActionMode('revoke');
                            setReasonInput('');
                          }}
                        >
                          {ar ? 'إزالة الاشتراك' : 'Remove access'}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {editing ? (
                    <div className="space-y-2 border-t border-border/60 pt-2">
                      {sub.packageDerived ? (
                        <Notice kind="info" inline>
                          {ar
                            ? 'تنبيه: هذا الاشتراك ناتج عن شراء باقة. تعديله أو إزالته يؤثر على هذا الكورس فقط ولا يلغي السجل المالي.'
                            : 'Warning: This subscription came from a package purchase. Changing or removing it affects only this course and preserves financial history.'}
                        </Notice>
                      ) : null}
                      {actionMode === 'revoke' ? (
                        <p className="text-[11px] font-semibold text-error-fg">
                          {ar
                            ? 'سيُخفى هذا الكورس تمامًا من لوحة الطالب (ولن يظهر حتى كمنتهي).'
                            : 'The student will no longer see this course on their dashboard at all (not even as expired).'}
                        </p>
                      ) : (
                        <input
                          type="date"
                          aria-label={ar ? 'تاريخ الانتهاء الجديد (فارغ = حتى الإزالة)' : 'New expiry date (blank = until removed)'}
                          value={expiryInput}
                          onChange={(e) => setExpiryInput(e.target.value)}
                          className={textInputClassName(false, 'tabular-nums')}
                        />
                      )}
                      <input
                        type="text"
                        maxLength={240}
                        value={reasonInput}
                        onChange={(e) => setReasonInput(e.target.value)}
                        placeholder={ar ? 'السبب (مطلوب للتدقيق)…' : 'Audit reason (required)…'}
                        className={textInputClassName(false)}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={actionMode === 'revoke' ? 'danger' : 'admin'}
                          disabled={busy || !reasonInput.trim()}
                          onClick={() => void submitUpdate(sub)}
                        >
                          {busy
                            ? ar ? 'جاري التنفيذ…' : 'Saving…'
                            : actionMode === 'revoke'
                              ? ar ? 'تأكيد الإزالة' : 'Confirm remove'
                              : ar ? 'حفظ المدة' : 'Save expiry'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setActionId(null);
                            setActionMode(null);
                          }}
                        >
                          {ar ? 'إلغاء' : 'Cancel'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
