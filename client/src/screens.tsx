import { useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth, type SafeUser } from './auth';
import { Button } from './components/ui/Button';
import { Card, Container } from './components/ui/Card';
import { Field, adornedInputClassName, textInputClassName } from './components/ui/Field';
import { IconArrowStart, IconEye, IconEyeOff, IconPlus, IconShield } from './components/ui/Icons';
import { Loading, Notice } from './components/ui/Notice';
import { useLang } from './i18n';
import { localize, useTitleFocus } from './features/identity/components/IdentityForm';

/** M2 identity screens (re-exported from feature pages; behavior preserved). */
export { RegisterScreen } from './features/identity/pages/RegisterPage';
export { LoginScreen } from './features/identity/pages/LoginPage';
export { AccountScreen } from './features/identity/pages/AccountPage';
export { ForgotPasswordPage } from './features/identity/pages/ForgotPasswordPage';
export { ResetPasswordPage } from './features/identity/pages/ResetPasswordPage';
export { ForceChangePasswordPage } from './features/identity/pages/ForceChangePasswordPage';

export function AdminScreen({ go }: { go: (route: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const titleRef = useTitleFocus();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<'name' | 'email' | 'phone' | 'password' | null>(null);
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);

  if (status === 'loading') {
    return (
      <Container>
        <div className="mx-auto max-w-[640px]">
          <Loading text={t.authChecking} />
        </div>
      </Container>
    );
  }

  if (status === 'anonymous' || !user) {
    return (
      <Container>
        <Card className="form-card mx-auto max-w-[640px] rounded-2xl border-border bg-surface !p-6 text-start sm:!p-8">
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {ar ? 'إضافة مشرف جديد' : 'Create an admin account'}
          </h1>
          <div className="mt-4">
            <Notice kind="info">{t.adminLoginRequired}</Notice>
          </div>
          <div className="mt-4 flex justify-start">
            <Button variant="secondary" onClick={() => go('#/login')}>
              {t.navLogin}
            </Button>
          </div>
        </Card>
      </Container>
    );
  }

  if (user.role !== 'ADMIN') {
    return (
      <Container>
        <Card className="form-card mx-auto max-w-[640px] rounded-2xl border-border bg-surface !p-6 text-start sm:!p-8">
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {t.forbiddenTitle}
          </h1>
          <div className="mt-4">
            <Notice kind="error" inline>
              <div>
                <p>
                  {ar
                    ? 'حسابك الحالي لا يملك صلاحية فتح هذه الصفحة.'
                    : t.forbiddenBody}
                </p>
                <a
                  href="#/account"
                  className="mt-2 inline-flex items-center gap-1.5 font-bold underline underline-offset-4"
                >
                  <IconArrowStart size={15} />
                  <span>{ar ? 'العودة إلى حسابي' : 'Back to my account'}</span>
                </a>
              </div>
            </Notice>
          </div>
        </Card>
      </Container>
    );
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorCode(null);
    setFieldError(null);
    setCreatedEmail(null);
    try {
      const body = await apiFetch<{ data: { user: SafeUser } }>('/admin/users', {
        method: 'POST',
        retryOnAuth: false,
        body: { displayName: name, email, phone, password },
      });
      setCreatedEmail(body.data.user.email);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      const apiField = err instanceof ApiError ? err.details?.['field'] : null;
      const field =
        err instanceof ApiError && err.code === 'EMAIL_TAKEN'
          ? 'email'
          : err instanceof ApiError && err.code === 'PHONE_TAKEN'
            ? 'phone'
            : apiField === 'displayName'
              ? 'name'
              : apiField === 'email' || apiField === 'phone' || apiField === 'password'
                ? apiField
                : null;
      setFieldError(field);
      if (field) document.getElementById(`adm-${field}`)?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <Card className="form-card mx-auto max-w-[640px] rounded-2xl border-border bg-surface !p-6 text-start sm:!p-8">
        <div className="mb-5 flex items-start gap-3 border-b border-border/70 pb-4">
          <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
            aria-hidden="true"
          >
            <IconShield size={20} />
          </span>
          <div>
            <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
              {ar ? 'إضافة مشرف جديد' : 'Create an admin account'}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {ar ? 'إنشاء حساب إدارة جديد. هذه الصفحة متاحة لحسابات الإدارة فقط.' : t.adminBody}
            </p>
          </div>
        </div>

        <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>
        <Notice kind="success">
          {createdEmail ? `${t.successAdminCreate} (${createdEmail})` : null}
        </Notice>

        <form onSubmit={(e) => void submit(e)}>
          <Field
            id="adm-name"
            label={t.fieldName}
            error={
              fieldError === 'name'
                ? ar
                  ? 'راجع الاسم بالكامل وحاول مرة أخرى.'
                  : 'Check the display name and try again.'
                : undefined
            }
          >
            <input
              id="adm-name"
              aria-invalid={fieldError === 'name' || undefined}
              aria-describedby={fieldError === 'name' ? 'adm-name-error' : undefined}
              name="name"
              autoComplete="off"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={textInputClassName(fieldError === 'name')}
            />
          </Field>

          <Field
            id="adm-email"
            label={t.fieldEmail}
            error={
              fieldError === 'email'
                ? errorCode === 'EMAIL_TAKEN'
                  ? ar
                    ? 'هذا البريد الإلكتروني مسجل بالفعل.'
                    : 'This email is already registered.'
                  : ar
                    ? 'راجع البريد الإلكتروني وحاول مرة أخرى.'
                    : 'Check the email and try again.'
                : undefined
            }
          >
            <input
              id="adm-email"
              dir="ltr"
              placeholder="name@example.com"
              aria-invalid={fieldError === 'email' || undefined}
              aria-describedby={fieldError === 'email' ? 'adm-email-error' : undefined}
              name="email"
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={textInputClassName(fieldError === 'email')}
            />
          </Field>

          <Field
            id="adm-phone"
            label={t.fieldPhone}
            error={
              fieldError === 'phone'
                ? errorCode === 'PHONE_TAKEN'
                  ? ar
                    ? 'هذا الرقم مسجل بالفعل.'
                    : 'This phone number is already registered.'
                  : ar
                    ? 'راجع رقم الموبايل وحاول مرة أخرى.'
                    : 'Check the phone number and try again.'
                : undefined
            }
          >
            <input
              id="adm-phone"
              dir="ltr"
              placeholder="010xxxxxxxx"
              aria-invalid={fieldError === 'phone' || undefined}
              aria-describedby={fieldError === 'phone' ? 'adm-phone-error' : undefined}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={textInputClassName(fieldError === 'phone')}
            />
          </Field>

          <Field
            id="adm-password"
            label={t.fieldPassword}
            hint={t.passwordHint}
            error={
              fieldError === 'password'
                ? ar
                  ? 'راجع كلمة المرور وحاول مرة أخرى.'
                  : 'Check the password and try again.'
                : undefined
            }
            endAdornment={
              <button
                type="button"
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
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-muted transition-colors hover:bg-elevated hover:text-ink"
              >
                <span key={showPassword ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
              </button>
            }
          >
            <input
              id="adm-password"
              dir="ltr"
              aria-invalid={fieldError === 'password' || undefined}
              name="new-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={256}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={
                fieldError === 'password' ? 'adm-password-hint adm-password-error' : 'adm-password-hint'
              }
              className={adornedInputClassName()}
            />
          </Field>

          <div className="mt-6 flex justify-start">
            <Button type="submit" variant="admin" className="w-full sm:w-auto" disabled={busy}>
              <IconPlus size={17} />
              <span>{t.submitAdminCreate}</span>
            </Button>
          </div>
        </form>
      </Card>
    </Container>
  );
}
