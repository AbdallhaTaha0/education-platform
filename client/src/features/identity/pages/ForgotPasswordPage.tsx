import { useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconCheck, IconInfo } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize, useTitleFocus } from '../components/IdentityForm';

export function ForgotPasswordPage({ go }: { go: (route: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const titleRef = useTitleFocus();
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const canSubmit = !busy && identifier.trim().length > 0;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setErrorCode(null);
    try {
      await apiFetch('/auth/password-reset/request', {
        method: 'POST',
        retryOnAuth: false,
        body: { identifier: identifier.trim() },
      });
      setSent(true);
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
            {sent ? (ar ? 'تحقّق من بريدك الإلكتروني' : 'Check your email') : t.forgotTitle}
          </h1>
          {!sent ? <p className="mt-2 text-sm leading-relaxed text-muted">{t.forgotIntro}</p> : null}
        </div>

        <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>

        {sent ? (
          <div
            role="status"
            data-testid="forgot-password-sent"
            className="space-y-3 rounded-card border border-success-fg/50 bg-success-bg/70 p-4 text-sm text-success-fg"
          >
            <div className="flex items-start gap-2.5">
              <span aria-hidden="true" className="mt-0.5 shrink-0">
                <IconCheck size={18} />
              </span>
              <div className="space-y-1.5">
                <p className="font-bold">{t.forgotSent}</p>
                <p className="text-xs text-ink">{t.forgotCheckSpam}</p>
              </div>
            </div>
            <FormActions className="mt-4">
              <Button type="button" variant="primary" onClick={() => setSent(false)}>
                {ar ? 'جرّب بريدًا أو رقم هاتف آخر' : 'Try another email or phone'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => go('#/login')}>
                {t.backToLogin}
              </Button>
            </FormActions>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate>
            <Field
              id="forgot-id"
              label={t.forgotField}
              hint={
                ar
                  ? 'أدخل البريد الإلكتروني أو رقم الهاتف المسجّل في حسابك لتفعيل زر الإرسال.'
                  : 'Enter the email or mobile number registered on your account to enable sending.'
              }
            >
              <input
                id="forgot-id"
                name="identifier"
                dir="ltr"
                autoComplete="username"
                placeholder="student@gmail.com / +20 1xxxxxxxxx"
                required
                disabled={busy}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className={textInputClassName(false)}
              />
            </Field>

            <FormActions className="mt-6">
              <Button
                type="submit"
                disabled={!canSubmit}
                disabledReason={
                  busy
                    ? { ar: t.forgotSending, en: t.forgotSending }
                    : {
                        ar: 'أدخل البريد الإلكتروني أو رقم الهاتف المسجّل أولًا.',
                        en: 'Enter your registered email or mobile number first.',
                      }
                }
                className="w-full sm:w-auto sm:min-w-[200px]"
              >
                {busy ? t.forgotSending : t.forgotSubmit}
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => go('#/login')}>
                {t.backToLogin}
              </Button>
            </FormActions>
          </form>
        )}

        <div className="mt-6 border-t border-border/70 pt-5 text-center text-sm text-muted">
          <div className="flex items-start justify-center gap-2 text-start">
            <span aria-hidden="true" className="mt-0.5 shrink-0 text-primary-strong">
              <IconInfo size={16} />
            </span>
            <p className="leading-relaxed">{t.forgotNoEmail}</p>
          </div>
          <div className="mt-2 flex justify-center">
            <a
              href="#/support"
              className="inline-flex min-h-[44px] items-center justify-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
            >
              {ar ? 'افتح صفحة الدعم والتواصل' : 'Open support & contact page'}
            </a>
          </div>
        </div>
      </Card>
    </Container>
  );
}
