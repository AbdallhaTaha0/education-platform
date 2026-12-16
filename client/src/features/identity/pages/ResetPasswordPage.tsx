import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { useSuccessFeedback } from '../../../components/ui/ErrorFeedback';
import { FormActions } from '../../../components/ui/FormActions';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { resetTokenFromHash } from '../../../routes';
import { localize, useTitleFocus } from '../components/IdentityForm';
import { PasswordFields } from '../components/PasswordFields';
import { confirmPasswordErrorMessage, passwordErrorMessage } from '../components/passwordValidation';

export function ResetPasswordPage({ go }: { go: (route: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const showSuccess = useSuccessFeedback();
  const titleRef = useTitleFocus();
  // Read reset token once from the URL fragment into memory only, then scrub
  // it immediately from the browser address bar/history (never store in storage).
  const [token] = useState<string>(() => resetTokenFromHash());
  const scrubbedRef = useRef(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(() =>
    token ? null : 'RESET_TOKEN_INVALID',
  );

  useEffect(() => {
    if (scrubbedRef.current) return;
    scrubbedRef.current = true;
    if (window.location.hash.includes('token=')) {
      window.history.replaceState(null, '', '#/reset-password');
    }
  }, []);

  const invalidToken = !token || errorCode === 'RESET_TOKEN_INVALID';
  const passwordErr = passwordErrorMessage(password, ar);
  const confirmErr = confirmPasswordErrorMessage(password, confirm, ar, true);
  const canSubmit = !busy && !invalidToken && !passwordErr && !confirmErr;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSubmitted(true);
    if (busy || invalidToken) return;
    if (passwordErr || confirmErr) return;
    setBusy(true);
    setErrorCode(null);
    try {
      await apiFetch('/auth/password-reset/confirm', {
        method: 'POST',
        retryOnAuth: false,
        body: { token, newPassword: password },
      });
      showSuccess(t.resetSuccess);
      go('#/login');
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
        className="form-card mx-auto my-2 w-full max-w-[540px] rounded-2xl !p-5 text-start sm:my-10 sm:!p-8"
      >
        <div className="auth-form-header mb-4 sm:mb-6">
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {invalidToken
              ? ar
                ? 'هذا الرابط غير صالح'
                : 'This link is no longer valid'
              : t.resetTitle}
          </h1>
          {!invalidToken ? (
            <p className="mt-2 text-sm leading-relaxed text-muted">{t.resetIntro}</p>
          ) : null}
        </div>

        {invalidToken ? (
          <div className="space-y-5">
            <Notice kind="error" inline>
              {localize(t, errorCode ?? 'RESET_TOKEN_INVALID')}
            </Notice>
            <FormActions>
              <Button type="button" onClick={() => go('#/forgot-password')} className="w-full sm:w-auto">
                {t.resetRequestNew}
              </Button>
              <Button type="button" variant="secondary" onClick={() => go('#/login')} className="w-full sm:w-auto">
                {t.backToLogin}
              </Button>
            </FormActions>
          </div>
        ) : (
          <>
          <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>
          <form onSubmit={(e) => void submit(e)} noValidate>
            <PasswordFields
              idPrefix="reset"
              password={password}
              confirm={confirm}
              onPasswordChange={setPassword}
              onConfirmChange={setConfirm}
              passwordLabel={t.fieldPassword}
              confirmLabel={t.fieldPasswordConfirm}
              ar={ar}
              submitted={submitted}
              disabled={busy}
            />

            <p className="mt-4 text-sm leading-relaxed text-ink/85">
              {ar
                ? 'يُفعَّل زر الحفظ بعد استيفاء الشروط الأربعة وتطابق كلمتي المرور.'
                : 'Save activates once all four requirements are met and both passwords match.'}
            </p>

            <FormActions className="mt-5">
              <Button
                type="submit"
                disabled={!canSubmit}
                disabledReason={
                  busy
                    ? { ar: 'جاري حفظ كلمة المرور…', en: 'Saving password…' }
                    : {
                        ar: 'استوفِ شروط كلمة المرور وتأكيدها أولًا.',
                        en: 'Complete all password requirements and confirmation first.',
                      }
                }
                className="w-full sm:w-auto sm:min-w-[200px]"
              >
                {busy ? t.loading : t.resetSubmit}
              </Button>
              <button
                type="button"
                disabled={busy}
                onClick={() => go('#/login')}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border/60 bg-transparent px-4 py-2 text-sm font-semibold text-muted transition-colors hover:border-border-strong hover:text-ink disabled:opacity-50 sm:w-auto"
              >
                {t.backToLogin}
              </button>
            </FormActions>
          </form>
          </>
        )}
      </Card>
    </Container>
  );
}
