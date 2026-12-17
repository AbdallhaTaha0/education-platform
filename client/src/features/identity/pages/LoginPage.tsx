import { useState, type FormEvent } from 'react';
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
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});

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

        {lastAuthCode === 'ACCOUNT_DISABLED' && errorCode === null ? (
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
                className="text-xs font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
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
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              className={adornedInputClassName()}
            />
          </Field>

          {!identifier.trim() || !password ? (
            <p className="mt-3 text-center text-sm text-ink/80">
              {ar
                ? 'أدخل البريد الإلكتروني أو رقم الهاتف وكلمة المرور لتفعيل تسجيل الدخول.'
                : 'Enter your email or mobile number and password to enable sign in.'}
            </p>
          ) : null}

          <FormActions className="mt-5">
            <Button
              type="submit"
              disabled={busy || !identifier.trim() || !password}
              disabledReason={
                busy
                  ? undefined
                  : {
                      ar: 'أدخل البريد الإلكتروني أو رقم الهاتف وكلمة المرور للمتابعة.',
                      en: 'Enter your email or mobile number and password to continue.',
                    }
              }
              className="w-full sm:w-auto sm:min-w-[200px]"
            >
              <span key={busy ? 'busy' : 'idle'} className="fayq-label-swap">{busy ? t.loading : t.submitLogin}</span>
            </Button>
          </FormActions>
        </form>

        <div className="mt-6 border-t border-border/70 pt-5 text-center" data-testid="login-help">
          <p className="text-sm">
            <a href="#/register" className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85">
              {ar ? 'ليس لديك حساب بعد؟ أنشئ حساب طالب' : 'New here? Create a student account'}
            </a>
          </p>
        </div>
      </Card>
    </Container>
  );
}
