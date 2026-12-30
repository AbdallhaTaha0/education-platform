import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { IconEye, IconEyeOff } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize, useTitleFocus } from '../components/IdentityForm';
import { isExpiredLoginReason } from '../loginReturn';

export function LoginScreen({ onDone }: { onDone: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { reload, lastAuthCode } = useAuth();
  const expiredNotice =
    lastAuthCode === 'SESSION_EXPIRED' ||
    (typeof window !== 'undefined' && isExpiredLoginReason(window.location.hash));
  const titleRef = useTitleFocus();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState<'error' | 'disabled' | 'account_disabled' | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
  const nextParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('next')
      : null;
  const googleStartHref = nextParam
    ? `/api/auth/google/start?intent=login&next=${encodeURIComponent(nextParam)}`
    : '/api/auth/google/start?intent=login';
  const registerHref = nextParam
    ? `#/register?next=${encodeURIComponent(nextParam)}`
    : '#/register';

  useEffect(() => {
    let active = true;
    if (typeof window !== 'undefined') {
      const hashQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      const googleParam = hashQuery.get('google');
      if (
        googleParam === 'error' ||
        googleParam === 'disabled' ||
        googleParam === 'account_disabled'
      ) {
        setGoogleNotice(googleParam);
      }
    }
    void apiFetch<{ data: { enabled: boolean } }>('/auth/google/status', { retryOnAuth: false })
      .then((res) => {
        if (active) setGoogleEnabled(Boolean(res.data.enabled));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const nextErrors: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) {
      nextErrors.identifier = ar
        ? 'أدخل البريد الإلكتروني أو رقم الهاتف.'
        : 'Enter your email or mobile number.';
    }
    if (!password) {
      nextErrors.password = ar ? 'أدخل كلمة المرور.' : 'Enter your password.';
    }
    if (nextErrors.identifier || nextErrors.password) {
      setFieldErrors(nextErrors);
      setErrorCode(null);
      document.getElementById(nextErrors.identifier ? 'login-id' : 'login-password')?.focus();
      return;
    }
    setFieldErrors({});
    setBusy(true);
    setErrorCode(null);
    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        retryOnAuth: false,
        body: { identifier, password },
      });
      await reload();
      onDone();
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <Card
        elevated
        className="form-card mx-auto my-6 w-full max-w-[540px] rounded-2xl !p-6 text-start sm:my-10 sm:!p-8"
      >
        <div className="auth-form-header mb-6">
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {t.loginTitle}
          </h1>
        </div>

        {googleNotice === 'error' && errorCode === null ? (
          <Notice kind="error" inline>
            {ar
              ? 'تعذّر تسجيل الدخول بحساب جوجل. يرجى المحاولة مرة أخرى.'
              : 'Could not sign in with Google. Please try again.'}
          </Notice>
        ) : googleNotice === 'disabled' && errorCode === null ? (
          <Notice kind="info" inline>
            {ar
              ? 'تسجيل الدخول بحساب جوجل غير مفعّل حاليًا. استخدم البريد الإلكتروني أو رقم الهاتف وكلمة المرور.'
              : 'Google sign-in is currently unavailable. Use your email or phone and password.'}
          </Notice>
        ) : (googleNotice === 'account_disabled' || lastAuthCode === 'ACCOUNT_DISABLED') && errorCode === null ? (
          <Notice kind="error" inline>
            {localize(t, 'ACCOUNT_DISABLED')}
          </Notice>
        ) : expiredNotice && errorCode === null ? (
          <Notice kind="info" inline>
            {ar
              ? 'انتهت جلستك لحماية حسابك — سجّل الدخول لتعود إلى الصفحة التي كنت فيها.'
              : 'Your session ended for your account safety — sign in to return right where you left off.'}
          </Notice>
        ) : null}

        <div id="login-error">
          <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>
        </div>

        <form onSubmit={(e) => void submit(e)} noValidate>
          <Field
            id="login-id"
            label={t.fieldIdentifier}
            error={fieldErrors.identifier}
            shake={Boolean(fieldErrors.identifier) || errorCode !== null}
          >
            <input
              id="login-id"
              name="username"
              dir="ltr"
              autoComplete="username"
              placeholder={ar ? 'البريد الإلكتروني أو رقم الهاتف' : 'Email or mobile number'}
              required
              aria-invalid={Boolean(fieldErrors.identifier) || errorCode !== null || undefined}
              aria-describedby={
                fieldErrors.identifier
                  ? 'login-id-error'
                  : errorCode !== null
                    ? 'login-error'
                    : undefined
              }
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (errorCode !== null) setErrorCode(null);
                if (fieldErrors.identifier) {
                  setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                }
              }}
              className={textInputClassName(Boolean(fieldErrors.identifier))}
            />
          </Field>

          <Field
            id="login-password"
            label={t.fieldPassword}
            error={fieldErrors.password}
            labelAside={
              <a
                href="#/forgot-password"
                className="-my-2 inline-flex min-h-[44px] items-center text-xs font-bold text-primary-strong underline underline-offset-4 hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              >
                {t.forgotTitle}
              </a>
            }
            shake={Boolean(fieldErrors.password) || errorCode !== null}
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
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span key={showPassword ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
              </button>
            }
          >
            <input
              id="login-password"
              name="current-password"
              dir="ltr"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              aria-invalid={Boolean(fieldErrors.password) || errorCode !== null || undefined}
              aria-describedby={
                fieldErrors.password
                  ? 'login-password-error'
                  : errorCode !== null
                    ? 'login-error'
                    : undefined
              }
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorCode !== null) setErrorCode(null);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              className={adornedInputClassName()}
            />
          </Field>

          <FormActions className="mt-5">
            <Button
              type="submit"
              disabled={busy}
              className="w-full sm:w-auto sm:min-w-[200px]"
            >
              <span key={busy ? 'busy' : 'idle'} className="fayq-label-swap">{busy ? t.loading : t.submitLogin}</span>
            </Button>
          </FormActions>
        </form>

        {googleEnabled ? (
          <div className="mt-6 flex flex-col items-center gap-3">
            <div className="flex w-full items-center gap-3 text-xs font-semibold text-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-border" />
              <span>{ar ? 'أو' : 'or'}</span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <a
              href={googleStartHref}
              data-testid="login-google-signin"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-control border border-border bg-surface px-5 py-2 text-sm font-bold text-ink no-underline shadow-rest transition-colors hover:border-primary-strong/45 hover:bg-interactive"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
                <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24Z" />
                <path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l4-3.1Z" />
                <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.7-4.9 6.8-4.9Z" />
              </svg>
              <span>{ar ? 'تسجيل الدخول بحساب جوجل' : 'Sign in with Google'}</span>
            </a>
          </div>
        ) : null}

        <div className="mt-6 border-t border-border/70 pt-5 text-center" data-testid="login-help">
          <p className="text-sm">
            <a href={registerHref} className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85">
              {ar ? 'ليس لديك حساب بعد؟ أنشئ حساب طالب' : 'New here? Create a student account'}
            </a>
          </p>
        </div>
      </Card>
    </Container>
  );
}
