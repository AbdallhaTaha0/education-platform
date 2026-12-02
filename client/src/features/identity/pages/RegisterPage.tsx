import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { BrandMark } from '../../../components/ui/BrandMark';
import { Card, Container } from '../../../components/ui/Card';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconEye, IconEyeOff, IconLock } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { fieldError, localize, useTitleFocus } from '../components/IdentityForm';
import {
  StudentDetailsFields,
  emptyStudentDetails,
  studentDataError,
} from '../components/StudentDetailsFields';

export function RegisterScreen({ onDone }: { onDone: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { reload } = useAuth();
  const titleRef = useTitleFocus();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [details, setDetails] = useState({ ...emptyStudentDetails });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | undefined>(undefined);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleVerifiedEmail, setGoogleVerifiedEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hashQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (hashQuery.get('google') === 'error') {
      setErrorCode('GOOGLE_AUTH_FAILED');
    }
    void apiFetch<{ data: { enabled: boolean; verifiedEmail: string | null } }>('/auth/google/status')
      .then((res) => {
        if (!active) return;
        setGoogleEnabled(res.data.enabled);
        setGoogleVerifiedEmail(res.data.verifiedEmail);
        if (res.data.verifiedEmail) {
          setEmail(res.data.verifiedEmail);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function normalizePhoneDigits(raw: string): string {
    const ascii = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^\d+]/g, '');
    if (ascii.startsWith('+20')) return ascii.slice(3);
    if (ascii.startsWith('20') && ascii.length === 12) return ascii.slice(2);
    if (ascii.startsWith('0') && ascii.length === 11) return ascii.slice(1);
    return ascii;
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    if (googleEnabled && !googleVerifiedEmail) {
      setErrorCode('GOOGLE_EMAIL_REQUIRED');
      setErrorField('email');
      return;
    }
    if (password !== confirm) {
      setErrorCode(null);
      setErrorField(undefined);
      // Confirmation mismatch is purely client-side.
      setErrorCode('MISMATCH');
      return;
    }
    const cleanPhone = normalizePhoneDigits(phone);
    const cleanParent = normalizePhoneDigits(details.parentPhone);
    if (cleanPhone && cleanParent && cleanPhone === cleanParent) {
      setErrorCode('PARENT_PHONE_SAME_AS_STUDENT');
      setErrorField('parentPhone');
      return;
    }
    setBusy(true);
    setErrorCode(null);
    setErrorField(undefined);
    try {
      const displayName = `${firstName.trim()} ${lastName.trim()}`.trim();
      await apiFetch('/auth/register', {
        method: 'POST',
        retryOnAuth: false,
        body: { firstName, lastName, displayName, email, phone, password, ...details },
      });
      await reload();
      onDone();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorCode(err.code);
        const field = (err.details as { field?: string } | undefined)?.field;
        setErrorField(typeof field === 'string' ? field : undefined);
      } else {
        setErrorCode('SERVICE_ERROR');
      }
    } finally {
      setBusy(false);
    }
  }

  const emailInvalid = errorField === 'email' || errorCode === 'EMAIL_TAKEN';
  const phoneInvalid = errorField === 'phone' || errorCode === 'PHONE_TAKEN';
  const firstNameInvalid = errorField === 'firstName' || errorField === 'displayName';
  const lastNameInvalid = errorField === 'lastName' || errorField === 'displayName';
  const passwordInvalid = errorField === 'password';
  const confirmInvalid = errorCode === 'MISMATCH';

  const passwordToggle = (
    <button
      type="button"
      aria-pressed={showPassword}
      aria-label={
        ar
          ? showPassword
            ? 'إخفاء كلمات المرور'
            : 'إظهار كلمات المرور'
          : showPassword
            ? 'Hide passwords'
            : 'Show passwords'
      }
      onClick={() => setShowPassword((v) => !v)}
      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
    >
      {showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}
    </button>
  );

  return (
    <Container>
      <Card
        elevated
        className="form-card mx-auto my-6 w-full max-w-2xl rounded-2xl !p-6 text-start sm:my-10 sm:!p-8"
      >
        <div className="auth-form-header mb-6">
          <div className="mb-4 flex justify-center">
            <BrandMark size="md" />
          </div>
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {t.registerTitle}
          </h1>
        </div>

        <Notice kind="error">
          {errorCode === 'MISMATCH'
            ? t.passwordsMismatch
            : errorCode === 'GOOGLE_EMAIL_REQUIRED'
              ? ar
                ? 'أكّد حساب جوجل الأول قبل إنشاء الحساب.'
                : 'Verify your Google account before registering.'
              : errorCode === 'GOOGLE_EMAIL_MISMATCH'
                ? ar
                  ? 'البريد الإلكتروني لازم يطابق حساب جوجل اللي أكدته.'
                  : 'Email must match your verified Google account.'
                : errorCode === 'GOOGLE_AUTH_FAILED'
                  ? ar
                    ? 'ما قدرناش نأكد حساب جوجل. جرّب تاني.'
                    : 'Could not verify your Google account. Please try again.'
                  : errorCode
                    ? [
                        'PARENT_PHONE_SAME_AS_STUDENT',
                        'NATIONAL_ID_TAKEN',
                        'STUDENT_DATA_UNCONFIGURED',
                        'STUDENT_PROFILE_UNAVAILABLE',
                      ].includes(errorCode)
                      ? studentDataError(errorCode, ar)
                      : localize(t, errorCode)
                    : null}
        </Notice>

        {googleEnabled ? (
          <div className="mb-6 rounded-card border border-border bg-field/60 p-4 text-center sm:p-5">
            {googleVerifiedEmail ? (
              <div className="flex flex-col items-center justify-center gap-3">
                <div className="inline-flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-success-fg">
                  <IconCheck size={16} />
                  <span>
                    {ar ? 'تم تأكيد حساب جوجل:' : 'Google account verified:'}{' '}
                    <bdi dir="ltr" className="font-mono text-ink">
                      {googleVerifiedEmail}
                    </bdi>
                  </span>
                </div>
                <a
                  href="/api/auth/google/start"
                  className="inline-flex min-h-[40px] items-center justify-center rounded-control border border-border bg-surface px-4 text-xs font-bold text-ink no-underline transition-colors hover:bg-interactive"
                >
                  {ar ? 'تغيير حساب جوجل' : 'Change Google account'}
                </a>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3">
                <p className="max-w-md text-sm font-medium leading-relaxed text-muted">
                  {ar
                    ? 'أكّد حساب جوجل الخاص بك أولاً للتأكد من صحة البريد الإلكتروني قبل التسجيل.'
                    : 'Verify your Google account first to confirm your Gmail address before registering.'}
                </p>
                <a
                  href="/api/auth/google/start"
                  data-testid="register-google-verify"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2.5 rounded-control border border-border bg-surface px-5 py-2 text-sm font-bold text-ink no-underline shadow-rest transition-colors hover:border-primary-strong/45 hover:bg-interactive"
                >
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
                    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24Z" />
                    <path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l4-3.1Z" />
                    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.7-4.9 6.8-4.9Z" />
                  </svg>
                  <span>{ar ? 'تأكيد حساب جوجل' : 'Verify with Google'}</span>
                </a>
              </div>
            )}
          </div>
        ) : null}
        <Notice kind="success">{null}</Notice>

        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <Field
              id="reg-first-name"
              label={ar ? 'الاسم الأول' : 'First name'}
              error={firstNameInvalid ? fieldError(t, errorCode ?? undefined, errorField) : undefined}
            >
              <input
                id="reg-first-name"
                name="firstName"
                autoComplete="given-name"
                required
                minLength={1}
                maxLength={50}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                aria-invalid={firstNameInvalid}
                aria-describedby={firstNameInvalid ? 'reg-first-name-error' : undefined}
                className={textInputClassName(firstNameInvalid)}
              />
            </Field>

            <Field
              id="reg-last-name"
              label={ar ? 'الاسم الأخير' : 'Last name'}
              error={lastNameInvalid ? fieldError(t, errorCode ?? undefined, errorField) : undefined}
            >
              <input
                id="reg-last-name"
                name="lastName"
                autoComplete="family-name"
                required
                minLength={1}
                maxLength={50}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                aria-invalid={lastNameInvalid}
                aria-describedby={lastNameInvalid ? 'reg-last-name-error' : undefined}
                className={textInputClassName(lastNameInvalid)}
              />
            </Field>

            <Field
              id="reg-email"
              label={t.fieldEmail}
              error={emailInvalid ? fieldError(t, errorCode ?? undefined, 'email') : undefined}
            >
              <input
                id="reg-email"
                name="email"
                dir="ltr"
                type="email"
                placeholder={
                  googleEnabled && !googleVerifiedEmail
                    ? ar
                      ? 'أكّد حساب جوجل بالأعلى أولاً'
                      : 'Verify with Google above first'
                    : 'student@example.com'
                }
                autoComplete="email"
                required
                readOnly={googleEnabled}
                value={email}
                onChange={(e) => {
                  if (!googleEnabled) setEmail(e.target.value);
                }}
                aria-invalid={emailInvalid}
                aria-describedby={emailInvalid ? 'reg-email-error' : undefined}
                className={textInputClassName(emailInvalid)}
              />
            </Field>

            <Field
              id="reg-phone"
              label={t.fieldPhone}
              error={phoneInvalid ? fieldError(t, errorCode ?? undefined, 'phone') : undefined}
            >
              <input
                id="reg-phone"
                name="phone"
                dir="ltr"
                type="tel"
                placeholder="+201012345678"
                inputMode="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={phoneInvalid}
                aria-describedby={phoneInvalid ? 'reg-phone-error' : undefined}
                className={textInputClassName(phoneInvalid)}
              />
            </Field>
          </div>

          <div className="border-t border-border/70 pt-5">
            <StudentDetailsFields
              prefix="reg"
              value={details}
              onChange={setDetails}
              disabled={busy}
              errorField={errorField}
              errorCode={errorCode ?? undefined}
            />
          </div>

          <div className="border-t border-border/70 pt-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-ink">
              <IconLock size={16} className="text-primary-strong" />
              <span>{ar ? 'كلمة المرور والأمان' : 'Password & security'}</span>
            </h2>
            <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <Field
                id="reg-password"
                label={t.fieldPassword}
                hint={t.passwordHint}
                hintDir={ar ? 'rtl' : 'ltr'}
                endAdornment={passwordToggle}
                error={passwordInvalid ? fieldError(t, errorCode ?? undefined, 'password') : undefined}
              >
                <input
                  id="reg-password"
                  name="new-password"
                  dir="ltr"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={256}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={
                    passwordInvalid ? 'reg-password-hint reg-password-error' : 'reg-password-hint'
                  }
                  aria-invalid={passwordInvalid}
                  className={adornedInputClassName()}
                />
              </Field>

              <Field
                id="reg-confirm"
                label={t.fieldPasswordConfirm}
                endAdornment={passwordToggle}
                error={confirmInvalid ? t.passwordsMismatch : undefined}
              >
                <input
                  id="reg-confirm"
                  name="confirm-password"
                  dir="ltr"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  aria-invalid={confirmInvalid}
                  aria-describedby={confirmInvalid ? 'reg-confirm-error' : undefined}
                  className={adornedInputClassName()}
                />
              </Field>
            </div>
          </div>

          <FormActions>
            <Button type="submit" disabled={busy} className="w-full sm:w-auto sm:min-w-[220px]">
              {busy ? t.loading : t.submitRegister}
            </Button>
          </FormActions>
        </form>

        <p className="mt-6 border-t border-border/70 pt-5 text-center text-sm">
          <a href="#/login" className="font-bold text-primary-strong underline underline-offset-4 hover:opacity-85">
            {ar ? 'عندك حساب بالفعل؟ سجّل دخولك' : 'Already have an account? Sign in'}
          </a>
        </p>
      </Card>
    </Container>
  );
}
