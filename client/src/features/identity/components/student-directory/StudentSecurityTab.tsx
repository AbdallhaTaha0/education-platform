import { useState } from 'react';
import { apiFetch } from '../../../../auth';
import { Button } from '../../../../components/ui/Button';
import { textInputClassName } from '../../../../components/ui/Field';
import { IconExternalLink, IconLock, IconShield } from '../../../../components/ui/Icons';
import { AdminStudentDevices } from '../../../learning/devices/AdminStudentDevices';
import type { StudentRow } from './types';

interface StudentSecurityTabProps {
  student: StudentRow;
  ar: boolean;
  codingEnabled: boolean;
  statusNotice?: string;
  onResetPassword: () => void;
  onStatusUpdated: (
    studentId: string,
    disabledAt: string | null,
    disabledReason: string | null,
    notice: string,
  ) => void;
}

export function StudentSecurityTab({
  student,
  ar,
  codingEnabled,
  statusNotice,
  onResetPassword,
  onStatusUpdated,
}: StudentSecurityTabProps): JSX.Element {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const isFrozen = Boolean(student.disabledAt);

  async function toggleStatus(): Promise<void> {
    if (busy) return;
    const disabled = !isFrozen;
    setBusy(true);
    try {
      const res = await apiFetch<{
        data: { student: { id: string; disabledAt: string | null; disabledReason: string | null } };
      }>(`/admin/students/${student.id}/status`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: {
          disabled,
          ...(disabled && reason.trim() ? { reason: reason.trim() } : {}),
        },
      });
      setReason('');
      onStatusUpdated(
        student.id,
        res.data.student.disabledAt,
        res.data.student.disabledReason,
        disabled
          ? ar
            ? 'تم تجميد حساب الطالب وإنهاء جلساته النشطة فورًا.'
            : 'Student account frozen and active sessions terminated.'
          : ar
            ? 'تمت إعادة تفعيل حساب الطالب بنجاح.'
            : 'Student account re-enabled.',
      );
    } catch {
      onStatusUpdated(
        student.id,
        student.disabledAt ?? null,
        student.disabledReason ?? null,
        ar
          ? 'تعذّر تحديث حالة الحساب حاليًا. حاول مرة أخرى.'
          : 'Could not update account status right now. Please retry.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      id="student-drawer-panel-security"
      role="tabpanel"
      aria-labelledby="student-drawer-tab-security"
      className="space-y-5"
    >
      <AdminStudentDevices studentId={student.id} />

      {codingEnabled ? (
        <div className="border-t border-border/70 pt-4">
          <a
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border bg-field px-3 text-xs font-bold text-ink no-underline transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin"
            href="#/admin/practice"
          >
            <span>{ar ? 'إدارة حدود التدريب' : 'Manage practice limits'}</span>
            <IconExternalLink size={14} />
          </a>
        </div>
      ) : null}

      <div className="space-y-3 rounded-2xl border border-error-fg/40 bg-error-bg/15 p-4 text-sm">
        <div className="flex items-center gap-2 font-bold text-error-fg">
          <IconShield size={16} />
          <span>{ar ? 'إجراءات الأمان الحساسة' : 'Sensitive security actions'}</span>
        </div>

        <Button type="button" size="sm" variant="danger" onClick={onResetPassword}>
          <span>{ar ? 'إعادة تعيين كلمة المرور' : 'Reset password'}</span>
        </Button>

        <div className="space-y-2.5 border-t border-error-fg/25 pt-3">
          <p className="font-bold text-ink">
            {isFrozen
              ? ar ? 'تأكيد إعادة تفعيل حساب الطالب' : 'Confirm re-enabling student account'
              : ar ? 'تجميد حساب الطالب مؤقتًا' : 'Freeze student account'}
          </p>
          <p className="text-xs leading-relaxed text-muted">
            {isFrozen
              ? ar
                ? 'سيتمكن الطالب من تسجيل الدخول والوصول إلى دوراته مرة أخرى فور إعادة التفعيل.'
                : 'The student will be able to sign in and access their courses again immediately.'
              : ar
                ? 'سيتم إنهاء جميع جلسات الطالب النشطة فورًا ومنعه من تسجيل الدخول حتى تعيد تفعيل الحساب.'
                : 'All active sessions will be revoked immediately and sign-in will be blocked until re-enabled.'}
          </p>
          {!isFrozen ? (
            <input
              type="text"
              maxLength={300}
              aria-label={ar ? 'سبب التجميد (اختياري)' : 'Freeze reason (optional)'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                ar
                  ? 'سبب التجميد (اختياري، مثال: مشاركة الحساب)…'
                  : 'Reason (optional, e.g. account sharing)…'
              }
              className={textInputClassName(false)}
            />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={isFrozen ? 'primary' : 'danger'}
              disabled={busy}
              data-testid={`student-status-confirm-${student.id}`}
              onClick={() => void toggleStatus()}
            >
              <IconLock size={14} />
              <span>
                {busy
                  ? ar ? 'جاري التنفيذ…' : 'Saving…'
                  : isFrozen
                    ? ar ? 'تأكيد إعادة التفعيل' : 'Confirm re-enable'
                    : ar ? 'تأكيد التجميد' : 'Confirm freeze'}
              </span>
            </Button>
            {statusNotice ? (
              <p role="status" className="text-xs font-semibold text-primary-strong">
                {statusNotice}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
