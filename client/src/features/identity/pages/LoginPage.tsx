import { useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { BrandMark } from '../../../components/ui/BrandMark';
import { Card, Container } from '../../../components/ui/Card';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { IconEye, IconEyeOff } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize, useTitleFocus } from '../components/IdentityForm';

export function LoginScreen({ onDone }: { onDone: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { reload } = useAuth();
  const titleRef = useTitleFocus();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    if (!identifier.trim() || !password) {
      setErrorCode('VALIDATION_ERROR');
      return;
    }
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
          <div className="mb-4 flex justify-center">
            <BrandMark size="md" />
          </div>
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {t.loginTitle}
          </h1>
        </div>

        <div id="login-error">
          <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>
        </div>

        <form onSubmit={(e) => void submit(e)} noValidate>
          <Field id="login-id" label={t.fieldIdentifier}>
            <input
              id="login-id"
              name="username"
              dir="ltr"
              autoComplete="username"
              placeholder="student@example.com / +2010…"
              required
              aria-invalid={errorCode !== null || undefined}
              aria-describedby={errorCode !== null ? 'login-error' : undefined}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className={textInputClassName(false)}
            />
          </Field>

          <Field
            id="login-password"
            label={t.fieldPassword}
            labelAside={
              <a
                href="#/forgot-password"
                className="text-xs font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
              >
                {t.forgotTitle}
              </a>
            }
            shake={errorCode !== null}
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
              aria-invalid={errorCode !== null || undefined}
              aria-describedby={errorCode !== null ? 'login-error' : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={adornedInputClassName()}
            />
          </Field>

          <FormActions className="mt-6">
            <Button type="submit" disabled={busy} className="w-full sm:w-auto sm:min-w-[200px]">
              <span key={busy ? 'busy' : 'idle'} className="fayq-label-swap">{busy ? t.loading : t.submitLogin}</span>
            </Button>
          </FormActions>
        </form>

        <div className="mt-6 border-t border-border/70 pt-5 text-center" data-testid="login-help">
          <p className="text-sm">
            <a href="#/register" className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85">
              {ar ? 'معندكش حساب لسه؟ اعمل حساب طالب' : 'New here? Create a student account'}
            </a>
          </p>
        </div>
      </Card>
    </Container>
  );
}
