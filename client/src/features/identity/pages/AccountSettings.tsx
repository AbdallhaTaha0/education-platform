import { useState, type FormEvent } from 'react';
import { apiFetch, useAuth } from '../../../auth';
import { StudentProfileForm } from '../components/StudentProfileForm';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconEye, IconEyeOff, IconLock, IconSettings } from '../../../components/ui/Icons';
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
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useUnsavedChanges(
    name !== baseline || !!(current || password || confirm),
    label(
      'في تعديلات لسه ما اتحفظتش في حسابك. متأكد إنك عايز تخرج من غير ما تحفظها؟',
      'You have unsaved account changes. Leave without saving?',
    ),
  );

  async function save(event: FormEvent<HTMLFormElement>, changePassword: boolean): Promise<void> {
    event.preventDefault();
    if (busy || !event.currentTarget.reportValidity()) return;
    setError('');
    setSuccess('');
    if (changePassword && password !== confirm) {
      setError(label('كلمة المرور الجديدة وتأكيدها مش متطابقين.', 'Passwords do not match.'));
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

  const passwordFields = [
    [
      'acc-current-password',
      label('كلمة المرور الحالية', 'Current password'),
      current,
      setCurrent,
      'current-password',
      1,
    ],
    [
      'acc-new-password',
      label('كلمة المرور الجديدة', 'New password'),
      password,
      setPassword,
      'new-password',
      12,
    ],
    [
      'acc-confirm-password',
      label('تأكيد كلمة المرور الجديدة', 'Confirm new password'),
      confirm,
      setConfirm,
      'new-password',
      12,
    ],
  ] as const;

  return (
    <section className="my-6 space-y-5 border-t border-border pt-6" data-testid="account-settings">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
        <IconSettings size={18} className="text-primary-strong" />
        <span>{label('إعدادات الحساب', 'Account settings')}</span>
      </h2>

      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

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

      <details className="rounded-control border border-border bg-field/60 p-4">
        <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 font-bold text-ink">
          <IconLock size={16} className="text-primary-strong" />
          <span>{label('تغيير كلمة المرور', 'Change password')}</span>
        </summary>
        <form onSubmit={(e) => void save(e, true)} className="mt-4 space-y-3">
          {passwordFields.map(([id, title, value, setter, auto, minLen]) => (
            <Field key={id} id={id} label={title}>
              <input
                id={id}
                required
                type={show ? 'text' : 'password'}
                autoComplete={auto}
                minLength={minLen}
                maxLength={256}
                dir="ltr"
                className={textInputClassName(false)}
                value={value}
                onChange={(e) => setter(e.target.value)}
              />
            </Field>
          ))}
          <FormActions>
            <Button
              type="button"
              variant="secondary"
              aria-pressed={show}
              onClick={() => setShow((v) => !v)}
            >
              {show ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              <span>
                {show
                  ? label('إخفاء كلمات المرور', 'Hide passwords')
                  : label('إظهار كلمات المرور', 'Show passwords')}
              </span>
            </Button>
          </FormActions>
          <p className="text-start text-sm text-muted">
            {label(
              'اكتب كلمة المرور الحالية والجديدة (12 حرف على الأقل). لما تغيّرها، هنسجّل خروج من باقي أجهزتك تلقائيًا.',
              'At least 12 characters.',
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
