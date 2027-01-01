import { useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { BrandMark } from '../../../components/ui/BrandMark';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { useSuccessFeedback } from '../../../components/ui/ErrorFeedback';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconEye, IconEyeOff } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize, useTitleFocus } from '../components/IdentityForm';
import { afterLoginHash } from '../loginReturn';
import { getDefaultAdminRoute } from '../permissions';
import { PasswordFields } from '../components/PasswordFields';
import { confirmPasswordErrorMessage, passwordErrorMessage } from '../components/passwordValidation';

export function ForceChangePasswordPage({ go }: { go: (route: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { user, reload, logout } = useAuth();
  const showSuccess = useSuccessFeedback();
  const titleRef = useTitleFocus();
  const [tempPassword, setTempPassword] = useState('');
  const [showTemp, setShowTemp] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const passwordErr = passwordErrorMessage(password, ar);
  const confirmErr = confirmPasswordErrorMessage(password, confirm, ar, true);
  const canSubmit = !busy && tempPassword.length > 0 && !passwordErr && !confirmErr;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSubmitted(true);
    if (!canSubmit) return;
    setBusy(true);
    setErrorCode(null);
    try {
      await apiFetch('/auth/profile', {
        method: 'PATCH',
        retryOnAuth: false,
        body: { currentPassword: tempPassword, password },
      });
      await reload();
      showSuccess(t.resetSuccess);
      const hasNext =
        typeof window !== 'undefined' &&
        Boolean(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('next'));
      go(
        user?.role === 'ADMIN'
          ? getDefaultAdminRoute(user)
          : hasNext
            ? afterLoginHash(window.location.hash)
            : '#/dashboard',
      );
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="py-8 md:max-lg:pb-12">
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
              {t.forceTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">{t.forceIntro}</p>
          </div>

          <Notice kind="error">{errorCode ? localize(t, errorCode) : null}</Notice>

          <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
            <Field
              id="force-temp-password"
              label={t.fieldTempPassword}
              error={errorCode === 'INVALID_CREDENTIALS' ? localize(t, errorCode) : undefined}
              endAdornment={
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={showTemp}
                  aria-label={
                    ar
                      ? showTemp
                        ? 'إخفاء كلمة المرور المؤقتة'
                        : 'إظهار كلمة المرور المؤقتة'
                      : showTemp
                        ? 'Hide temporary password'
                        : 'Show temporary password'
                  }
                  onClick={() => setShowTemp((v) => !v)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <span key={showTemp ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showTemp ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
                </button>
              }
            >
              <input
                id="force-temp-password"
                name="current-password"
                dir="ltr"
                type={showTemp ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={busy}
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                className={adornedInputClassName()}
              />
            </Field>

            <PasswordFields
              idPrefix="force"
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

            <FormActions className="mt-6">
              <Button
                type="submit"
                disabled={!canSubmit}
                disabledReason={
                  busy
                    ? { ar: 'جاري حفظ كلمة المرور…', en: 'Saving password…' }
                    : {
                        ar: 'اكتب كلمة المرور المؤقتة وكلمة المرور الجديدة الأول.',
                        en: 'Enter your temporary password and a valid new password first.',
                      }
                }
                className="w-full sm:w-auto sm:min-w-[200px]"
              >
                {busy ? t.loading : t.resetSubmit}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void logout().then((err) => {
                    if (err) setErrorCode(err);
                    else go('#/login');
                  })
                }
              >
                {t.logout}
              </Button>
            </FormActions>
          </form>
        </Card>
      </Container>
    </main>
  );
}
