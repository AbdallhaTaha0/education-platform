import { useRef, useState, type FormEvent } from 'react';
import { apiFetch, useAuth } from '../../../auth';
import { StudentProfileForm } from '../components/StudentProfileForm';
import { PasswordFields } from '../components/PasswordFields';
import {
  confirmPasswordErrorMessage,
  passwordErrorMessage,
} from '../components/passwordValidation';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconEye, IconEyeOff, IconLock, IconSettings, IconShield } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

export function AccountSettings({ displayName }: { displayName: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { reload, user } = useAuth();
  const label = (a: string, e: string): string => (ar ? a : e);
  const [name, setName] = useState(displayName);
  const [baseline, setBaseline] = useState(displayName);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [pwdSubmitted, setPwdSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const currentRef = useRef<HTMLInputElement>(null);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);

  const isStudent = user?.role === 'STUDENT';

  useUnsavedChanges(
    (!isStudent && name !== baseline) || !!(current || password || confirm),
    label(
      'في تعديلات لسه ما اتحفظتش في حسابك. متأكد إنك عايز تخرج من غير ما تحفظها؟',
      'You have unsaved account changes. Leave without saving?',
    ),
  );

  async function save(event: FormEvent<HTMLFormElement>, changePassword: boolean): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setError('');
    setSuccess('');
    if (changePassword) {
      setPwdSubmitted(true);
      if (!current) {
        currentRef.current?.focus();
        return;
      }
      if (passwordErrorMessage(password, ar)) {
        newPasswordRef.current?.focus();
        return;
      }
      if (confirmPasswordErrorMessage(password, confirm, ar, true)) {
        confirmPasswordRef.current?.focus();
        return;
      }
    } else if (!event.currentTarget.reportValidity()) {
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/auth/profile', {
        method: 'PATCH',
        body: changePassword ? { currentPassword: current, password } : { displayName: name },
      });
      if (changePassword) {
        setCurrent('');
        setPassword('');
        setConfirm('');
        setPwdSubmitted(false);
        setSuccess(
          label(
            'تم تغيير كلمة المرور، وسجّلنا خروج من باقي أجهزتك للأمان.',
            'Password changed. Other sessions were signed out.',
          ),
        );
      } else {
        setBaseline(name);
        setSuccess(label('تم حفظ اسمك.', 'Your name was saved.'));
      }
      await reload();
    } catch {
      setError(
        changePassword
          ? label(
              'ما قدرناش نغيّر كلمة المرور. اتأكد إن كلمة المرور الحالية صح وجرّب تاني.',
              'Could not change your password. Check the current password and retry.',
            )
          : label(
              'ما قدرناش نحفظ الاسم. راجع الاسم اللي كتبته وجرّب تاني.',
              'Could not save your name. Check the value and retry.',
            ),
      );
    } finally {
      setBusy(false);
    }
  }

  const currentError =
    pwdSubmitted && !current
      ? label('يرجى إدخال كلمة المرور الحالية.', 'Please enter your current password.')
      : undefined;

  return (
    <section className="my-6 space-y-5 border-t border-border pt-6" data-testid="account-settings">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
        <IconSettings size={18} className="text-primary-strong" />
        <span>{label('إعدادات الحساب', 'Account settings')}</span>
      </h2>

      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

      {isStudent ? (
        <div
          className="flex items-start gap-2.5 rounded-control border border-border bg-field px-3.5 py-3 text-sm"
          data-testid="student-display-name-locked"
        >
          <IconShield size={16} className="mt-0.5 shrink-0 text-primary-strong" />
          <div className="min-w-0">
            <p className="text-ink">
              {label('الاسم المسجّل', 'Registered name')}:{' '}
              <strong className="font-bold">{displayName}</strong>
            </p>
            <p className="mt-1 text-xs text-muted">
              {label(
                'لو محتاج تعدّل الاسم، تواصل مع فريق الدعم.',
                'Contact support to update your name.',
              )}
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void save(e, false)} className="space-y-3">
          <Field id="acc-display-name" label={label('اسمك بالكامل', 'Display name')} className="!mb-0">
            <input
              id="acc-display-name"
              required
              minLength={2}
              maxLength={100}
              className={textInputClassName(false)}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <FormActions>
            <Button type="submit" disabled={busy}>
              {label('حفظ الاسم', 'Save name')}
            </Button>
          </FormActions>
        </form>
      )}

      <details className="rounded-control border border-border bg-field/60 p-4">
        <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 font-bold text-ink">
          <IconLock size={16} className="text-primary-strong" />
          <span>{label('تغيير كلمة المرور', 'Change password')}</span>
        </summary>
        <form onSubmit={(e) => void save(e, true)} noValidate className="mt-4 space-y-3">
          <Field
            id="acc-current-password"
            label={label('كلمة المرور الحالية', 'Current password')}
            error={currentError}
            endAdornment={
              <button
                type="button"
                aria-pressed={showCurrent}
                aria-label={
                  showCurrent
                    ? label('إخفاء كلمة المرور الحالية', 'Hide current password')
                    : label('إظهار كلمة المرور الحالية', 'Show current password')
                }
                onClick={() => setShowCurrent((v) => !v)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span key={showCurrent ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showCurrent ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
              </button>
            }
          >
            <input
              ref={currentRef}
              id="acc-current-password"
              required
              type={showCurrent ? 'text' : 'password'}
              autoComplete="current-password"
              maxLength={256}
              dir="ltr"
              aria-invalid={currentError ? true : undefined}
              aria-describedby={currentError ? 'acc-current-password-error' : undefined}
              className={adornedInputClassName()}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </Field>
          <PasswordFields
            idPrefix="acc-new"
            password={password}
            confirm={confirm}
            onPasswordChange={setPassword}
            onConfirmChange={setConfirm}
            passwordLabel={label('كلمة المرور الجديدة', 'New password')}
            confirmLabel={label('تأكيد كلمة المرور الجديدة', 'Confirm new password')}
            ar={ar}
            submitted={pwdSubmitted}
            passwordInputRef={newPasswordRef}
            confirmInputRef={confirmPasswordRef}
            disabled={busy}
          />
          <p className="text-start text-sm text-muted">
            {label(
              'لما تغيّر كلمة المرور، هنسجّل خروج من باقي أجهزتك تلقائيًا للأمان.',
              'Changing your password will sign out your other devices automatically.',
            )}
          </p>
          <FormActions>
            <Button type="submit" disabled={busy}>
              {label('حفظ كلمة المرور', 'Save password')}
            </Button>
          </FormActions>
        </form>
      </details>

      {user?.role === 'STUDENT' ? <StudentProfileForm /> : null}
    </section>
  );
}
