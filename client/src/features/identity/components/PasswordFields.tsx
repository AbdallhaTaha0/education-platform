import { useEffect, useRef, useState, type RefObject } from 'react';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconEye, IconEyeOff } from '../../../components/ui/Icons';
import {
  confirmPasswordErrorMessage,
  evaluatePassword,
  passwordErrorMessage,
  strengthAnnouncement,
  strengthLabel,
  type PasswordStrength,
} from './passwordValidation';

interface PasswordFieldsProps {
  idPrefix: string;
  password: string;
  confirm: string;
  onPasswordChange: (value: string) => void;
  onConfirmChange: (value: string) => void;
  passwordLabel: string;
  confirmLabel: string;
  ar: boolean;
  submitted: boolean;
  serverPasswordError?: string;
  passwordInputRef?: RefObject<HTMLInputElement>;
  confirmInputRef?: RefObject<HTMLInputElement>;
  disabled?: boolean;
}

export function PasswordFields({
  idPrefix,
  password,
  confirm,
  onPasswordChange,
  onConfirmChange,
  passwordLabel,
  confirmLabel,
  ar,
  submitted,
  serverPasswordError,
  passwordInputRef,
  confirmInputRef,
  disabled = false,
}: PasswordFieldsProps): JSX.Element {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [announcedStrength, setAnnouncedStrength] = useState<string>('');
  const lastStrength = useRef<PasswordStrength | null>(null);

  const evaluation = evaluatePassword(password);
  const { checks, strength } = evaluation;

  // Announce strength changes politely only when the tier changes, never on every keystroke.
  useEffect(() => {
    if (strength !== lastStrength.current) {
      lastStrength.current = strength;
      setAnnouncedStrength(strength ? strengthAnnouncement(strength, ar) : '');
    }
  }, [strength, ar]);

  const showPasswordError = submitted || passwordTouched;
  const showConfirmError =
    submitted || confirmTouched || (confirm.length >= password.length && confirm.length > 0 && password !== confirm);

  const clientPasswordError = showPasswordError ? passwordErrorMessage(password, ar) : undefined;
  const passwordError = clientPasswordError ?? serverPasswordError;
  const confirmError = showConfirmError
    ? confirmPasswordErrorMessage(password, confirm, ar, submitted)
    : undefined;

  const passwordId = `${idPrefix}-password`;
  const confirmId = `${idPrefix}-password-confirm`;
  const checklistId = `${passwordId}-checklist`;
  const strengthId = `${passwordId}-strength`;

  const passwordDescribedBy = [
    checklistId,
    strength ? strengthId : null,
    passwordError ? `${passwordId}-error` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const confirmDescribedBy = confirmError ? `${confirmId}-error` : undefined;

  const toggleClass =
    'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus';

  const checklistItems: Array<{ key: keyof typeof checks; met: boolean; label: string }> = [
    {
      key: 'minLength',
      met: checks.minLength,
      label: ar ? '8 أحرف على الأقل' : 'At least 8 characters',
    },
    {
      key: 'upperAndLower',
      met: checks.upperAndLower,
      label: ar
        ? 'حرف إنجليزي كبير وحرف صغير'
        : 'Uppercase and lowercase letters (A–Z, a–z)',
    },
    {
      key: 'number',
      met: checks.number,
      label: ar ? 'رقم واحد على الأقل' : 'At least one number (0–9)',
    },
    {
      key: 'special',
      met: checks.special,
      label: ar
        ? 'رمز خاص واحد على الأقل (مثل علامة التعجّب أو الشباك)'
        : 'At least one special character (e.g. ! @ # $)',
    },
  ];

  const barCount = strength === 'strong' ? 3 : strength === 'medium' ? 2 : strength === 'weak' ? 1 : 0;
  const barTone =
    strength === 'strong'
      ? 'bg-success-fg'
      : strength === 'medium'
        ? 'bg-pending-fg'
        : 'bg-error-fg';
  const strengthTextTone =
    strength === 'strong'
      ? 'text-success-fg'
      : strength === 'medium'
        ? 'text-pending-fg'
        : 'text-error-fg';

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 gap-x-4 gap-y-1 sm:grid-cols-2">
        <Field
          id={passwordId}
          label={passwordLabel}
          error={passwordError}
          endAdornment={
            <button
              type="button"
              disabled={disabled}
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
              className={toggleClass}
            >
              <span key={showPassword ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
            </button>
          }
        >
          <input
            ref={passwordInputRef}
            id={passwordId}
            name="new-password"
            dir="ltr"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={256}
            disabled={disabled}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            onBlur={() => setPasswordTouched(true)}
            aria-describedby={passwordDescribedBy}
            aria-invalid={passwordError ? true : undefined}
            className={adornedInputClassName()}
          />
        </Field>

        <Field
          id={confirmId}
          label={confirmLabel}
          error={confirmError}
          endAdornment={
            <button
              type="button"
              disabled={disabled}
              aria-pressed={showConfirm}
              aria-label={
                ar
                  ? showConfirm
                    ? 'إخفاء تأكيد كلمة المرور'
                    : 'إظهار تأكيد كلمة المرور'
                  : showConfirm
                    ? 'Hide confirm password'
                    : 'Show confirm password'
              }
              onClick={() => setShowConfirm((v) => !v)}
              className={toggleClass}
            >
              <span key={showConfirm ? 'hide' : 'show'} className="fayq-icon-swap" aria-hidden="true">{showConfirm ? <IconEyeOff size={18} /> : <IconEye size={18} />}</span>
            </button>
          }
        >
          <input
            ref={confirmInputRef}
            id={confirmId}
            name="confirm-password"
            dir="ltr"
            type={showConfirm ? 'text' : 'password'}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={256}
            disabled={disabled}
            value={confirm}
            onChange={(e) => onConfirmChange(e.target.value)}
            onBlur={() => setConfirmTouched(true)}
            aria-describedby={confirmDescribedBy}
            aria-invalid={confirmError ? true : undefined}
            className={adornedInputClassName()}
          />
        </Field>
      </div>

      {/* Compact accessible strength + checklist panel */}
      <div className="rounded-control border border-border bg-field/60 p-3.5 text-start">
        {strength ? (
          <div id={strengthId} className="mb-3">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-bold">
              <span className="text-muted">
                {ar ? 'قوة كلمة المرور' : 'Password strength'}
              </span>
              <span className={strengthTextTone} data-testid={`${idPrefix}-strength-label`}>
                {strengthLabel(strength, ar)}
              </span>
            </div>
            <div aria-hidden="true" className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((step) => (
                <span
                  key={step}
                  className={`h-1.5 rounded-full transition-colors ${
                    step <= barCount ? barTone : 'bg-border'
                  }`}
                />
              ))}
            </div>
          </div>
        ) : null}

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcedStrength}
        </div>

        <ul
          id={checklistId}
          aria-label={ar ? 'متطلبات كلمة المرور' : 'Password requirements'}
          className="space-y-2 text-sm"
        >
          {checklistItems.map((item) => (
            <li
              key={item.key}
              className={`flex items-center gap-2 ${
                item.met ? 'font-semibold text-success-fg' : 'text-ink/80'
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  item.met
                    ? 'border-success-fg bg-success-bg text-success-fg'
                    : 'border-border-strong bg-surface text-muted'
                }`}
              >
                {item.met ? (
                  <IconCheck size={11} />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" />
                )}
              </span>
              <span>{item.label}</span>
              <span className="sr-only">
                {' — '}
                {item.met
                  ? ar
                    ? 'مكتمل'
                    : 'Met'
                  : ar
                    ? 'غير مكتمل'
                    : 'Not met'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
