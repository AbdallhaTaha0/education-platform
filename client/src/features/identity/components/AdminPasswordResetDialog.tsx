import { useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconEye, IconEyeOff } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize } from './IdentityForm';

interface AdminPasswordResetDialogProps {
  student: { id: string; displayName: string; email: string } | null;
  onClose: () => void;
}

const CHECKLIST_ITEMS: Array<{ id: string; ar: string; en: string }> = [
  {
    id: 'phone',
    ar: 'الطالب بيتواصل معانا من رقم موبايله المسجّل في الحساب (ولو مش متأكد، اتصلنا بيه على نفس الرقم).',
    en: 'The student is contacting support from their registered mobile number (called back on that number if unsure).',
  },
  {
    id: 'identity',
    ar: 'الطالب قال الإيميل المسجّل والاسم بالكامل بشكل صحيح.',
    en: 'The student correctly stated their registered email and full name.',
  },
  {
    id: 'fact',
    ar: 'الطالب أكّد معلومة من حسابه: اسم كورس مشترك فيه أو قيمة آخر طلب شحن.',
    en: 'The student confirmed one account fact: a subscribed course name or their last recharge request amount.',
  },
  {
    id: 'parent',
    ar: 'لو الطالب أقل من 18 سنة وفيه أي حاجة مش متطابقة، اتأكدنا مع رقم ولي الأمر المسجّل.',
    en: 'If the student is under 18 and anything did not match, we confirmed with the registered parent phone.',
  },
  {
    id: 'selfService',
    ar: 'وجّهنا الطالب يجرّب «نسيت كلمة المرور؟» الأول، ومقدرتش تنفع معاه (فقد الوصول للـ Gmail).',
    en: 'The student was asked to try "Forgot password?" first, and could not use it (lost Gmail access).',
  },
];

export function AdminPasswordResetDialog({
  student,
  onClose,
}: AdminPasswordResetDialogProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const allChecked = CHECKLIST_ITEMS.every((item) => Boolean(checked[item.id]));
  const reasonValid = reason.trim().length >= 3 && reason.trim().length <= 300;
  const canSubmit = Boolean(student) && !busy && allChecked && reasonValid && adminPassword.length > 0;

  function resetAndClose(): void {
    setChecked({});
    setReason('');
    setAdminPassword('');
    setShowPassword(false);
    setErrorCode(null);
    setTempPassword(null);
    setCopied(false);
    onClose();
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!student || !canSubmit) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await apiFetch<{ data: { temporaryPassword: string } }>(
        `/admin/students/${encodeURIComponent(student.id)}/password-reset`,
        {
          method: 'POST',
          retryOnAuth: false,
          body: { adminPassword, reason: reason.trim() },
        },
      );
      setTempPassword(res.data.temporaryPassword);
      setAdminPassword('');
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function copyTemp(): Promise<void> {
    if (!tempPassword) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tempPassword);
      } else {
        const el = document.createElement('textarea');
        el.value = tempPassword;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* ignore */
    }
  }

  return (
    <Dialog
      open={student !== null}
      title={ar ? 'إعادة تعيين كلمة مرور الطالب' : 'Reset student password'}
      onClose={resetAndClose}
    >
      {student ? (
        <div className="space-y-4 text-start">
          <div className="rounded-control border border-border bg-field/60 p-3 text-sm">
            <p className="font-bold text-ink">{student.displayName}</p>
            <p dir="ltr" className="font-mono text-xs text-muted">
              {student.email}
            </p>
          </div>

          <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>

          {tempPassword ? (
            <div
              role="status"
              data-testid="admin-temp-password-result"
              className="space-y-3 rounded-card border border-success-fg/50 bg-success-bg/70 p-4 text-sm text-success-fg"
            >
              <p className="font-bold">
                {ar
                  ? 'كلمة المرور المؤقتة — هتظهر مرة واحدة بس. ابعتها للطالب على رقمه المسجّل، وهو هيغيّرها أول ما يدخل.'
                  : 'Temporary password — shown once only. Send it to the student on their registered mobile number; they will be forced to change it on sign-in.'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2.5">
                <code
                  dir="ltr"
                  data-testid="admin-temp-password-value"
                  className="select-all font-mono text-base font-extrabold tracking-wider text-ink"
                >
                  {tempPassword}
                </code>
                <Button type="button" size="sm" variant="admin" onClick={() => void copyTemp()}>
                  {copied ? (
                    <>
                      <IconCheck size={15} />
                      <span>{ar ? 'تم النسخ' : 'Copied'}</span>
                    </>
                  ) : (
                    <span>{ar ? 'نسخ' : 'Copy'}</span>
                  )}
                </Button>
              </div>
              <div className="flex justify-end pt-1">
                <Button type="button" variant="secondary" size="sm" onClick={resetAndClose}>
                  {t.close}
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
              <fieldset className="space-y-2 rounded-control border border-border bg-field/40 p-3.5">
                <legend className="px-1 text-xs font-extrabold text-ink">
                  {ar ? 'قائمة التحقق من هوية الطالب (كلها مطلوبة)' : 'Identity verification checklist (all required)'}
                </legend>
                {CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-start gap-2.5 py-1 text-xs leading-relaxed text-ink"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checked[item.id])}
                      onChange={(e) =>
                        setChecked((prev) => ({ ...prev, [item.id]: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span>{ar ? item.ar : item.en}</span>
                  </label>
                ))}
              </fieldset>

              <Field
                id="admin-reset-reason"
                label={ar ? 'سبب إعادة التعيين (3 إلى 300 حرف)' : 'Reset reason (3–300 chars)'}
              >
                <textarea
                  id="admin-reset-reason"
                  rows={2}
                  minLength={3}
                  maxLength={300}
                  required
                  disabled={busy}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    ar
                      ? 'مثال: الطالب فقد الوصول لحساب Gmail وتم التحقق من هويته عبر رقمه المسجّل.'
                      : 'Example: Student lost Gmail access; identity verified via registered mobile.'
                  }
                  className={`${textInputClassName(false)} min-h-[68px] resize-y py-2`}
                />
              </Field>

              <Field
                id="admin-reset-password"
                label={ar ? 'كلمة المرور بتاعتك (للتأكيد)' : 'Your admin password (step-up confirmation)'}
                endAdornment={
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={showPassword}
                    aria-label={
                      ar
                        ? showPassword
                          ? 'إخفاء كلمة المرور'
                          : 'إظهار كلمة المرور'
                        : showPassword
                          ? 'Hide password'
                          : 'Show password'
                    }
                    onClick={() => setShowPassword((v) => !v)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <span key={showPassword ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
                  </button>
                }
              >
                <input
                  id="admin-reset-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  required
                  disabled={busy}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className={adornedInputClassName()}
                />
              </Field>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={resetAndClose}>
                  {ar ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button
                  type="submit"
                  variant="admin"
                  size="sm"
                  disabled={!canSubmit}
                  disabledReason={
                    busy
                      ? { ar: 'جاري التنفيذ…', en: 'Resetting…' }
                      : {
                          ar: 'أكمل كل بنود التحقق واكتب السبب وكلمة مرورك الأول.',
                          en: 'Complete all checklist items, enter a reason (3+ chars), and confirm your password.',
                        }
                  }
                >
                  {busy
                    ? ar
                      ? 'جاري إعادة التعيين…'
                      : 'Resetting…'
                    : ar
                      ? 'تأكيد إعادة تعيين كلمة المرور'
                      : 'Confirm password reset'}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}
