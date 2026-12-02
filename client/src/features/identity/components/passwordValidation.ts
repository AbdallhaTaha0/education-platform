export type PasswordStrength = 'weak' | 'medium' | 'strong';

export interface PasswordChecks {
  minLength: boolean;
  upperAndLower: boolean;
  number: boolean;
  special: boolean;
}

export interface PasswordEvaluation {
  checks: PasswordChecks;
  metCount: number;
  strength: PasswordStrength | null;
  isValid: boolean;
}

export function evaluatePassword(password: string): PasswordEvaluation {
  const checks: PasswordChecks = {
    minLength: password.length >= 8,
    upperAndLower: /[A-Z]/.test(password) && /[a-z]/.test(password),
    number: /\d/.test(password),
    special: /[^A-Za-z0-9\s]/.test(password),
  };
  const metCount =
    Number(checks.minLength) +
    Number(checks.upperAndLower) +
    Number(checks.number) +
    Number(checks.special);

  let strength: PasswordStrength | null = null;
  if (password.length > 0) {
    if (!checks.minLength || metCount <= 2) strength = 'weak';
    else if (metCount === 3) strength = 'medium';
    else strength = 'strong';
  }

  return {
    checks,
    metCount,
    strength,
    isValid: checks.minLength && checks.upperAndLower && checks.number && checks.special,
  };
}

export function passwordErrorMessage(
  password: string,
  ar: boolean,
): string | undefined {
  if (password.length === 0) {
    return ar ? 'يرجى إدخال كلمة المرور.' : 'Please enter a password.';
  }
  const { checks, isValid } = evaluatePassword(password);
  if (!checks.minLength) {
    return ar
      ? 'كلمة المرور يجب أن تحتوي على 8 أحرف على الأقل.'
      : 'Password must be at least 8 characters.';
  }
  if (!isValid) {
    return ar
      ? 'كلمة المرور ضعيفة، يُرجى اختيار كلمة مرور أقوى.'
      : 'Password is weak. Please choose a stronger password.';
  }
  return undefined;
}

export function confirmPasswordErrorMessage(
  password: string,
  confirm: string,
  ar: boolean,
  requireNonEmpty = false,
): string | undefined {
  if (confirm.length === 0) {
    return requireNonEmpty
      ? ar
        ? 'يرجى تأكيد كلمة المرور.'
        : 'Please confirm your password.'
      : undefined;
  }
  if (password !== confirm) {
    return ar ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.';
  }
  return undefined;
}

export function strengthLabel(strength: PasswordStrength, ar: boolean): string {
  if (strength === 'weak') return ar ? 'ضعيفة' : 'Weak';
  if (strength === 'medium') return ar ? 'متوسطة' : 'Medium';
  return ar ? 'قوية' : 'Strong';
}

export function strengthAnnouncement(strength: PasswordStrength, ar: boolean): string {
  const label = strengthLabel(strength, ar);
  return ar ? `قوة كلمة المرور: ${label}` : `Password strength: ${label}`;
}
