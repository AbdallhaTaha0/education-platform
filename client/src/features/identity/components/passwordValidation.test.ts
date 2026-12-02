import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  confirmPasswordErrorMessage,
  evaluatePassword,
  passwordErrorMessage,
  strengthAnnouncement,
  strengthLabel,
} from './passwordValidation';
import { PasswordFields } from './PasswordFields';

describe('password validation rules and strength', () => {
  it('evaluates all four requirements and strength levels accurately', () => {
    expect(evaluatePassword('')).toEqual({
      checks: { minLength: false, upperAndLower: false, number: false, special: false },
      metCount: 0,
      strength: null,
      isValid: false,
    });

    expect(evaluatePassword('abc123')).toMatchObject({
      strength: 'weak',
      isValid: false,
    });

    expect(evaluatePassword('Abcdef12')).toMatchObject({
      checks: { minLength: true, upperAndLower: true, number: true, special: false },
      metCount: 3,
      strength: 'medium',
      isValid: false,
    });

    expect(evaluatePassword('Abcdef12!')).toMatchObject({
      checks: { minLength: true, upperAndLower: true, number: true, special: true },
      metCount: 4,
      strength: 'strong',
      isValid: true,
    });
  });

  it('returns clear Arabic and English error messages', () => {
    expect(passwordErrorMessage('', true)).toBe('يرجى إدخال كلمة المرور.');
    expect(passwordErrorMessage('Ab1!', true)).toBe(
      'كلمة المرور يجب أن تحتوي على 8 أحرف على الأقل.',
    );
    expect(passwordErrorMessage('abcdefgh', true)).toBe(
      'كلمة المرور ضعيفة، يُرجى اختيار كلمة مرور أقوى.',
    );
    expect(passwordErrorMessage('Abcdef12!', true)).toBeUndefined();

    expect(confirmPasswordErrorMessage('Abcdef12!', 'Abcdef12?', true)).toBe(
      'كلمتا المرور غير متطابقتين.',
    );
    expect(confirmPasswordErrorMessage('Abcdef12!', 'Abcdef12!', true)).toBeUndefined();
    expect(confirmPasswordErrorMessage('Abcdef12!', '', true, false)).toBeUndefined();
    expect(confirmPasswordErrorMessage('Abcdef12!', '', true, true)).toBe(
      'يرجى تأكيد كلمة المرور.',
    );
  });

  it('produces meaningful strength labels and announcements', () => {
    expect(strengthLabel('weak', true)).toBe('ضعيفة');
    expect(strengthLabel('medium', true)).toBe('متوسطة');
    expect(strengthLabel('strong', true)).toBe('قوية');
    expect(strengthAnnouncement('strong', false)).toBe('Password strength: Strong');
  });
});

describe('PasswordFields WCAG 2.2 AA markup', () => {
  it('omits errors and aria-invalid before interaction and includes accessible labels and live region', () => {
    const html = renderToStaticMarkup(
      createElement(PasswordFields, {
        idPrefix: 'reg',
        password: '',
        confirm: '',
        onPasswordChange: () => {},
        onConfirmChange: () => {},
        passwordLabel: 'كلمة المرور',
        confirmLabel: 'تأكيد كلمة المرور',
        ar: true,
        submitted: false,
      }),
    );
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('aria-describedby="reg-password-checklist"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="إظهار كلمة المرور"');
    expect(html).toContain('aria-label="إظهار تأكيد كلمة المرور"');
    expect(html).toContain('غير مكتمل');
  });

  it('sets aria-invalid="true" and associates errors via aria-describedby on failed submit', () => {
    const html = renderToStaticMarkup(
      createElement(PasswordFields, {
        idPrefix: 'reg',
        password: 'weak',
        confirm: 'different',
        onPasswordChange: () => {},
        onConfirmChange: () => {},
        passwordLabel: 'كلمة المرور',
        confirmLabel: 'تأكيد كلمة المرور',
        ar: true,
        submitted: true,
      }),
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="reg-password-checklist reg-password-strength reg-password-error"');
    expect(html).toContain('aria-describedby="reg-password-confirm-error"');
    expect(html).toContain('كلمة المرور يجب أن تحتوي على 8 أحرف على الأقل.');
    expect(html).toContain('كلمتا المرور غير متطابقتين.');
    expect(html).toContain('ضعيفة');
  });
});
