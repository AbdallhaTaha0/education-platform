import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/modules/identity/errors.js';
import {
  normalizeDisplayName,
  normalizeEmail,
  normalizePhone,
  rejectPrivilegeFields,
  resolveRegistrationDisplayName,
  validatePassword,
  PASSWORD_MIN_LENGTH,
} from '../../src/modules/identity/validation.js';

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return (err as ApiError).code;
  }
  throw new Error('expected ApiError');
}

describe('email normalization', () => {
  it('trims and lowercases before uniqueness checks', () => {
    expect(normalizeEmail('  Student@Example.COM  ')).toBe('student@example.com');
  });

  it('rejects invalid values', () => {
    for (const bad of ['', '   ', 'no-at-sign', 'a@', '@b.com', 'a@b', 'a b@c.com', 42, null]) {
      expect(codeOf(() => normalizeEmail(bad))).toBe('VALIDATION_ERROR');
    }
  });
});

describe('phone normalization (Egypt default region, E.164 canonical)', () => {
  it('accepts Egyptian local mobile input', () => {
    expect(normalizePhone('01512345678')).toBe('+201512345678');
    expect(normalizePhone('010 1234 5678')).toBe('+201012345678');
    expect(normalizePhone('011-1234-5678')).toBe('+201112345678');
  });

  it('accepts Arabic-Indic digits', () => {
    expect(normalizePhone('٠١٥١٢٣٤٥٦٧٨')).toBe('+201512345678');
  });

  it('keeps explicit valid international numbers (no Egypt-only rule)', () => {
    expect(normalizePhone('+14155552671')).toBe('+14155552671');
    expect(normalizePhone('+442071234567')).toBe('+442071234567');
  });

  it('rejects invalid values', () => {
    for (const bad of ['', '   ', 'abc', '123', '01512345', '+999', 42, null]) {
      expect(codeOf(() => normalizePhone(bad))).toBe('VALIDATION_ERROR');
    }
  });
});

describe('display name and password policy', () => {
  it('trims and bounds display names and combines first/last name on registration', () => {
    expect(normalizeDisplayName('  Layla  Hassan ')).toBe('Layla Hassan');
    expect(codeOf(() => normalizeDisplayName('x'))).toBe('VALIDATION_ERROR');
    expect(resolveRegistrationDisplayName({ firstName: '  Ahmed ', lastName: '  Ali ' })).toBe('Ahmed Ali');
    expect(codeOf(() => resolveRegistrationDisplayName({ firstName: '   ', lastName: 'Ali' }))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => resolveRegistrationDisplayName({ firstName: 'Ahmed', lastName: '' }))).toBe('VALIDATION_ERROR');
    expect(resolveRegistrationDisplayName({ displayName: 'Legacy User' })).toBe('Legacy User');
  });

  it('requires 8+ characters, allows 128+, no composition rules', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(codeOf(() => validatePassword('short1!'))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => validatePassword('12345678'))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => validatePassword('lowercase1!'))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => validatePassword('UPPERCASE1!'))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => validatePassword('NoNumbers!'))).toBe('VALIDATION_ERROR');
    expect(codeOf(() => validatePassword('NoSpecial1'))).toBe('VALIDATION_ERROR');
    expect(validatePassword('StrongPass1!')).toBe('StrongPass1!');
    expect(validatePassword(`Aa1!${'x'.repeat(124)}`).length).toBe(128);
    expect(codeOf(() => validatePassword(`Aa1!${'x'.repeat(253)}`))).toBe('VALIDATION_ERROR');
  });
});

describe('mass-assignment protection', () => {
  it('rejects privilege-related fields without trusting the rest', () => {
    for (const field of ['role', 'Role', 'isAdmin', 'is_admin', 'ADMIN', 'privileges']) {
      expect(codeOf(() => rejectPrivilegeFields({ [field]: 'ADMIN' }))).toBe('INVALID_FIELD');
    }
    expect(() => rejectPrivilegeFields({ displayName: 'Layla', nickname: 'x' })).not.toThrow();
  });
});
