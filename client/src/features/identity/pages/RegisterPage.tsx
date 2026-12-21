import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconInfo, IconLock, IconUser } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { normalizeArabicDigits } from '../../../utils/digits';
import { fieldError, localize, useTitleFocus } from '../components/IdentityForm';
import { PasswordFields } from '../components/PasswordFields';
import {
  confirmPasswordErrorMessage,
  passwordErrorMessage,
} from '../components/passwordValidation';
import {
  StudentDetailsFields,
  emptyStudentDetails,
  studentDataError,
} from '../components/StudentDetailsFields';

function readInitialGoogleError(): string | null {
  if (typeof window === 'undefined') return null;
  const googleParam = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('google');
  if (googleParam === 'exists') return 'GOOGLE_ACCOUNT_EXISTS';
  if (googleParam === 'error') return 'GOOGLE_AUTH_FAILED';
  return null;
}

export function RegisterScreen({
  onDone,
  initialGoogleState,
  initialErrorCode,
}: {
  onDone: () => void;
  initialGoogleState?: { enabled: boolean; verifiedEmail: string | null };
  initialErrorCode?: string | null;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { reload } = useAuth();
  const titleRef = useTitleFocus();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(initialGoogleState?.verifiedEmail ?? '');
  const [phone, setPhone] = useState('');
  const [details, setDetails] = useState({ ...emptyStudentDetails });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(
    () => initialErrorCode ?? readInitialGoogleError(),
  );
  const [errorField, setErrorField] = useState<string | undefined>(undefined);
  const [localFieldError, setLocalFieldError] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(initialGoogleState?.enabled ?? false);
  const [googleVerifiedEmail, setGoogleVerifiedEmail] = useState<string | null>(
    initialGoogleState?.verifiedEmail ?? null,
  );
  const [googleStatusLoaded, setGoogleStatusLoaded] = useState(initialGoogleState !== undefined);
  const nextParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('next')
      : null;
  const googleStartHref = nextParam
    ? `/api/auth/google/start?next=${encodeURIComponent(nextParam)}`
    : '/api/auth/google/start';
  const formRef = useRef<HTMLFormElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const googleError = readInitialGoogleError();
    if (googleError) {
      setErrorCode(googleError);
    }
    void apiFetch<{ data: { enabled: boolean; verifiedEmail: string | null } }>('/auth/google/status')
      .then((res) => {
        if (!active) return;
        setGoogleEnabled(res.data.enabled);
        setGoogleVerifiedEmail(res.data.verifiedEmail);
        if (res.data.verifiedEmail) {
          setEmail(res.data.verifiedEmail);
        }
        setGoogleStatusLoaded(true);
      })
      .catch(() => {
        if (active) setGoogleStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function normalizePhoneDigits(raw: string): string {
    const ascii = normalizeArabicDigits(raw).replace(/[^\d+]/g, '');
    if (ascii.startsWith('+20')) return ascii.slice(3);
    if (ascii.startsWith('20') && ascii.length === 12) return ascii.slice(2);
    if (ascii.startsWith('0') && ascii.length === 11) return ascii.slice(1);
    return ascii;
  }

  function clearServerError(): void {
    if (errorCode !== null) setErrorCode(null);
    if (errorField !== undefined) setErrorField(undefined);
    if (localFieldError !== null) setLocalFieldError(null);
  }

  function focusFirstInvalid(): void {
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  function failField(field: string, message: string): void {
    setErrorCode('VALIDATION_ERROR');
    setErrorField(field);
    setLocalFieldError(message);
    focusFirstInvalid();
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setLocalFieldError(null);
    if (!firstName.trim()) {
      failField('firstName', ar ? 'أدخل الاسم الأول.' : 'Enter your first name.');
      return;
    }
    if (!lastName.trim()) {
      failField('lastName', ar ? 'أدخل الاسم الأخير.' : 'Enter your last name.');
      return;
    }
    if (googleEnabled && !googleVerifiedEmail) {
      setErrorCode('GOOGLE_EMAIL_REQUIRED');
      setErrorField('email');
      focusFirstInvalid();
      return;
    }
    if (!googleEnabled) {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        failField(
          'email',
          ar
            ? 'أدخل بريدًا إلكترونيًا صحيحًا (مثال: student@example.com).'
            : 'Enter a valid email address (e.g. student@example.com).',
        );
        return;
      }
    }
    const cleanPhone = normalizePhoneDigits(phone);
    if (!cleanPhone || cleanPhone.length < 10) {
      failField(
        'phone',
        ar
          ? 'أدخل رقم هاتف مصري صحيح (مثال: 01012345678 أو +20 1012345678).'
          : 'Enter a valid mobile number (e.g. 01012345678 or +20 1012345678).',
      );
      return;
    }
    const cleanParent = normalizePhoneDigits(details.parentPhone);
    if (!cleanParent || cleanParent.length < 10) {
      failField(
        'parentPhone',
        ar
          ? 'أدخل رقم هاتف ولي أمر صحيح (مثال: 01012345678 أو +20 1012345678).'
          : 'Enter a valid parent/guardian phone number (e.g. 01012345678 or +20 1012345678).',
      );
      return;
    }
    if (cleanPhone && cleanParent && cleanPhone === cleanParent) {
      setErrorCode('PARENT_PHONE_SAME_AS_STUDENT');
      setErrorField('parentPhone');
      focusFirstInvalid();
      return;
    }
    if (!details.schoolYear) {
      failField('schoolYear', ar ? 'يرجى اختيار الصف الدراسي.' : 'Please select your grade level.');
      return;
    }
    if (!details.governorate) {
      failField('governorate', ar ? 'يرجى اختيار المحافظة.' : 'Please select your governorate.');
      return;
    }
    const pwdErr = passwordErrorMessage(password, ar);
    if (pwdErr) {
      setErrorCode(null);
      setErrorField(undefined);
      passwordInputRef.current?.focus();
      return;
    }
    const confirmErr = confirmPasswordErrorMessage(password, confirm, ar, true);
    if (confirmErr) {
      setErrorCode(null);
      setErrorField(undefined);
      confirmInputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErrorCode(null);
    setErrorField(undefined);
    setLocalFieldError(null);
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
      focusFirstInvalid();
    } finally {
      setBusy(false);
    }
  }

  const emailInvalid =
    errorField === 'email' ||
    errorCode === 'EMAIL_TAKEN' ||
    errorCode === 'GOOGLE_EMAIL_REQUIRED' ||
    errorCode === 'GOOGLE_EMAIL_MISMATCH';
  const needsGoogleVerification = googleEnabled && !googleVerifiedEmail;
  const phoneInvalid = errorField === 'phone' || errorCode === 'PHONE_TAKEN';
  const firstNameInvalid = errorField === 'firstName' || errorField === 'displayName';
  const lastNameInvalid = errorField === 'lastName' || errorField === 'displayName';
  const passwordInvalid = errorField === 'password';

  return (
    <Container>
      <Card
        elevated
        className="form-card mx-auto my-6 w-full max-w-2xl rounded-2xl !p-6 text-start sm:my-10 sm:!p-8"
      >
        <div className="auth-form-header mb-6">
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
            {t.registerTitle}
          </h1>
          {!googleStatusLoaded ? (
            <div className="fayq-skeleton mt-2 h-5 w-56 rounded" aria-hidden="true" />
          ) : (
            <p className="mt-1.5 text-sm font-medium text-ink/80">
              {needsGoogleVerification
                ? ar
                  ? 'الخطوة ١ من ٢: أكّد حساب جوجل الخاص بك للمتابعة.'
                  : 'Step 1 of 2: Verify your Google account to continue.'
                : googleEnabled && googleVerifiedEmail
                  ? ar
                    ? 'الخطوة ٢ من ٢: أكمل بياناتك لإنشاء الحساب. الحقول المعلّمة بـ * مطلوبة.'
                    : 'Step 2 of 2: Complete your details to create your account. Fields marked with * are required.'
                  : ar
                    ? 'الحقول المعلّمة بـ * مطلوبة لإنشاء الحساب.'
                    : 'Fields marked with * are required.'}
            </p>
          )}
        </div>

        {errorCode === 'GOOGLE_ACCOUNT_EXISTS' ? (
          <Notice kind="pending" inline icon={<IconInfo size={14} />}>
            {ar
              ? 'هذا الحساب مسجّل بالفعل في المنصة. سجّل الدخول بحسابك أو اختر حساب جوجل آخر.'
              : 'This Google account is already registered. Sign in to your account or choose a different Google account.'}
            <a href="#/login" className="ms-1.5 font-extrabold underline underline-offset-4">
              {ar ? 'تسجيل الدخول' : 'Sign in'}
            </a>
          </Notice>
        ) : (
          <Notice kind="error">
            {localFieldError
              ? localFieldError
              : errorCode === 'MISMATCH'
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
                      ? 'تعذّر تأكيد حساب جوجل. يرجى المحاولة مرة أخرى.'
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
        )}

        {!googleStatusLoaded ? (
          <div className="space-y-4 py-4" aria-busy="true" role="status">
            <span className="sr-only">{t.loading}</span>
            <div className="fayq-skeleton h-12 w-full rounded-xl" />
            <div className="fayq-skeleton h-12 w-2/3 rounded-xl" />
          </div>
        ) : needsGoogleVerification ? (
          <div className="rounded-xl border border-border bg-field/60 px-5 py-8 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4">
              <p className="text-sm font-medium leading-relaxed text-ink/80">
                {ar
                  ? 'نستخدم حساب جوجل لتأكيد بريدك الإلكتروني تلقائيًا قبل إدخال باقي البيانات حتى لا تفقد ما تكتبه.'
                  : 'We use your Google account to verify your email automatically before you fill in the form, so you never lose your progress.'}
              </p>
              <a
                href={googleStartHref}
                data-testid="register-google-verify"
                className="inline-flex min-h-[48px] w-full max-w-xs items-center justify-center gap-2.5 rounded-control border border-border-strong bg-surface px-5 py-2.5 text-sm font-extrabold text-ink no-underline shadow-rest transition-colors hover:border-primary-strong/55 hover:bg-interactive"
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
          </div>
        ) : (
          <>
            {googleEnabled && googleVerifiedEmail ? (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-fg/35 bg-success-bg px-4 py-3">
                <div className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold text-success-fg">
                  <IconCheck size={16} className="shrink-0" />
                  <span>{ar ? 'تم تأكيد البريد:' : 'Verified:'}</span>
                  <span dir="ltr" className="break-all font-mono text-xs sm:text-sm">
                    {googleVerifiedEmail}
                  </span>
                </div>
                <a
                  href={googleStartHref}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-surface px-3.5 text-xs font-bold text-ink no-underline transition-colors hover:bg-interactive"
                >
                  {ar ? 'تغيير الحساب' : 'Change'}
                </a>
              </div>
            ) : null}

            <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
              <fieldset disabled={busy} className="space-y-6 disabled:opacity-60">
                <div>
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-ink">
                    <IconUser size={16} className="text-primary-strong" />
                    <span>{ar ? 'بيانات الحساب' : 'Account details'}</span>
                  </h2>
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                    <Field
                      id="reg-first-name"
                      label={ar ? 'الاسم الأول *' : 'First name *'}
                      error={
                        firstNameInvalid
                          ? (errorField === 'firstName' && localFieldError
                              ? localFieldError
                              : fieldError(t, errorCode ?? undefined, errorField))
                          : undefined
                      }
                    >
                      <input
                        id="reg-first-name"
                        name="firstName"
                        autoComplete="given-name"
                        required
                        minLength={1}
                        maxLength={50}
                        value={firstName}
                        onChange={(e) => {
                          setFirstName(e.target.value);
                          clearServerError();
                        }}
                        aria-invalid={firstNameInvalid}
                        aria-describedby={firstNameInvalid ? 'reg-first-name-error' : undefined}
                        className={textInputClassName(firstNameInvalid)}
                      />
                    </Field>

                    <Field
                      id="reg-last-name"
                      label={ar ? 'الاسم الأخير *' : 'Last name *'}
                      error={
                        lastNameInvalid
                          ? (errorField === 'lastName' && localFieldError
                              ? localFieldError
                              : fieldError(t, errorCode ?? undefined, errorField))
                          : undefined
                      }
                    >
                      <input
                        id="reg-last-name"
                        name="lastName"
                        autoComplete="family-name"
                        required
                        minLength={1}
                        maxLength={50}
                        value={lastName}
                        onChange={(e) => {
                          setLastName(e.target.value);
                          clearServerError();
                        }}
                        aria-invalid={lastNameInvalid}
                        aria-describedby={lastNameInvalid ? 'reg-last-name-error' : undefined}
                        className={textInputClassName(lastNameInvalid)}
                      />
                    </Field>

                    {!googleEnabled ? (
                      <Field
                        id="reg-email"
                        label={`${t.fieldEmail} *`}
                        error={
                          emailInvalid
                            ? (errorField === 'email' && localFieldError
                                ? localFieldError
                                : fieldError(t, errorCode ?? undefined, 'email'))
                            : undefined
                        }
                      >
                        <input
                          id="reg-email"
                          name="email"
                          dir="ltr"
                          type="email"
                          placeholder="student@example.com"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            clearServerError();
                          }}
                          aria-invalid={emailInvalid}
                          aria-describedby={emailInvalid ? 'reg-email-error' : undefined}
                          className={textInputClassName(emailInvalid)}
                        />
                      </Field>
                    ) : null}

                    <Field
                      id="reg-phone"
                      label={`${ar ? 'رقم الهاتف' : t.fieldPhone} *`}
                      error={
                        phoneInvalid
                          ? (errorField === 'phone' && localFieldError
                              ? localFieldError
                              : fieldError(t, errorCode ?? undefined, 'phone'))
                          : undefined
                      }
                    >
                      <input
                        id="reg-phone"
                        name="phone"
                        dir="ltr"
                        type="tel"
                        placeholder="+20 1xxxxxxxxx"
                        inputMode="tel"
                        autoComplete="tel"
                        required
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          clearServerError();
                        }}
                        aria-invalid={phoneInvalid}
                        aria-describedby={phoneInvalid ? 'reg-phone-error' : undefined}
                        className={textInputClassName(phoneInvalid)}
                      />
                    </Field>
                  </div>
                </div>

                <div className="border-t border-border/70 pt-5">
                  <StudentDetailsFields
                    prefix="reg"
                    value={details}
                    onChange={(next) => {
                      setDetails(next);
                      clearServerError();
                    }}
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
                  <PasswordFields
                    idPrefix="reg"
                    password={password}
                    confirm={confirm}
                    onPasswordChange={(next) => {
                      setPassword(next);
                      clearServerError();
                    }}
                    onConfirmChange={(next) => {
                      setConfirm(next);
                      clearServerError();
                    }}
                    passwordLabel={`${t.fieldPassword} *`}
                    confirmLabel={`${t.fieldPasswordConfirm} *`}
                    ar={ar}
                    submitted={submitted}
                    serverPasswordError={
                      passwordInvalid ? fieldError(t, errorCode ?? undefined, 'password') : undefined
                    }
                    passwordInputRef={passwordInputRef}
                    confirmInputRef={confirmInputRef}
                    disabled={busy}
                  />
                </div>

                <FormActions>
                  <Button type="submit" disabled={busy} className="w-full sm:w-auto sm:min-w-[220px]">
                    {busy ? t.loading : t.submitRegister}
                  </Button>
                </FormActions>
              </fieldset>
            </form>
          </>
        )}

        <p className="mt-6 border-t border-border/70 pt-5 text-center text-sm">
          <a href="#/login" className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85">
            {ar ? 'لديك حساب بالفعل؟ سجّل الدخول' : 'Already have an account? Sign in'}
          </a>
        </p>
      </Card>
    </Container>
  );
}
