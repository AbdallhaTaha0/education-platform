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
import { Card } from '../../../components/ui/Card';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconChevronDown, IconEye, IconEyeOff, IconLock, IconSettings } from '../../../components/ui/Icons';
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
      'توجد تعديلات غير محفوظة في حسابك. هل تريد المغادرة دون حفظ؟',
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
            'تم تغيير كلمة المرور، وتم تسجيل الخروج من باقي الأجهزة لحماية حسابك.',
            'Password changed. Other sessions were signed out.',
          ),
        );
      } else {
        setBaseline(name);
        setSuccess(label('تم حفظ الاسم.', 'Your name was saved.'));
      }
      await reload();
    } catch {
      setError(
        changePassword
          ? label(
              'تعذّر تغيير كلمة المرور. تحقّق من كلمة المرور الحالية وحاول مرة أخرى.',
              'Could not change your password. Check the current password and retry.',
            )
          : label(
              'تعذّر حفظ الاسم. راجع الاسم المدخل وحاول مرة أخرى.',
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
    <div className="space-y-5" data-testid="account-settings">
      <Card className="space-y-4 rounded-2xl !p-4 sm:!p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <IconSettings size={18} className="text-primary-strong" />
          <span>{label('الأمان وكلمة المرور', 'Security & password')}</span>
        </h2>

        {error ? <Notice kind="error">{error}</Notice> : null}
        {success ? <Notice kind="success">{success}</Notice> : null}

        {!isStudent ? (
          <form onSubmit={(e) => void save(e, false)} className="space-y-3">
            <Field id="acc-display-name" label={label('الاسم بالكامل', 'Display name')} className="!mb-0">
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
        ) : null}

        <details className="group rounded-control border border-border bg-field/60 px-4 py-3">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 font-bold text-ink [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2.5">
              <IconLock size={16} className="shrink-0 text-primary-strong" />
              <span>
                <span className="block text-sm font-extrabold text-ink">
                  {label('تغيير كلمة المرور', 'Change password')}
                </span>
                <span className="block text-xs font-normal text-ink/70">
                  {label('تحديث كلمة مرور حسابك وتسجيل الخروج من الأجهزة الأخرى', 'Update your password and sign out other devices')}
                </span>
              </span>
            </span>
            <IconChevronDown
              size={18}
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
            />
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
                'عند تغيير كلمة المرور، سيتم تسجيل الخروج من جميع الأجهزة الأخرى تلقائيًا لحماية حسابك.',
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
      </Card>

      {user?.role === 'STUDENT' ? (
        <Card className="rounded-2xl !p-4 sm:!p-6">
          <StudentProfileForm />
        </Card>
      ) : null}
    </div>
  );
}
