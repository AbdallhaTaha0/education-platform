import { describe, expect, it } from 'vitest';
import {
  isValidSenderPhone,
  normalizeArabicDigits,
  normalizeSenderPhone,
  parseEgpToPiastres,
} from './digits';

describe('Arabic-Indic digit and recharge input normalization', () => {
  it('converts Arabic-Indic, Persian digits, and Arabic decimal separator to ASCII', () => {
    expect(normalizeArabicDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(normalizeArabicDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(normalizeArabicDigits('٢٥٠٫٥٠')).toBe('250.50');
    expect(normalizeArabicDigits('+٢٠10١٢٣٤٥٦٧٨')).toBe('+201012345678');
  });

  it('parses ASCII and Arabic-Indic EGP amounts identically into integer piastres', () => {
    expect(parseEgpToPiastres('200')).toBe(20000);
    expect(parseEgpToPiastres('٢٠٠')).toBe(20000);
    expect(parseEgpToPiastres('٢٥٠٫٥')).toBe(25050);
    expect(parseEgpToPiastres('250.50')).toBe(25050);
    expect(parseEgpToPiastres('١٠٠.٢٥')).toBe(10025);
    expect(parseEgpToPiastres('0')).toBe(0);
    expect(parseEgpToPiastres('100.123')).toBeNull();
    expect(parseEgpToPiastres('-50')).toBeNull();
    expect(parseEgpToPiastres('abc')).toBeNull();
  });

  it('normalizes and validates senderPhone matching server rules and rejecting separator-only input', () => {
    expect(normalizeSenderPhone(' +٢٠ ١٠١-٢٣٤-٥٦٧٨ ')).toBe('+20 101-234-5678');
    expect(isValidSenderPhone('01012345678')).toBe(true);
    expect(isValidSenderPhone('٠١٠١٢٣٤٥٦٧٨')).toBe(true);
    expect(isValidSenderPhone('+٢٠١٠١٢٣٤٥٦٧٨')).toBe(true);
    expect(isValidSenderPhone('+20 (10) 1234-5678')).toBe(true);
    expect(isValidSenderPhone('--------')).toBe(false);
    expect(isValidSenderPhone('+-----')).toBe(false);
    expect(isValidSenderPhone('12345')).toBe(false);
    expect(isValidSenderPhone('0101234567890123456789012')).toBe(false);
  });
});
