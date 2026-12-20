const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Convert Arabic-Indic (٠-٩), Eastern Arabic/Persian (۰-۹), and Arabic decimal
 * separator (٫) to ASCII equivalents so numeric and phone fields work cleanly
 * on Arabic mobile keyboards.
 */
export function normalizeArabicDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/٫/g, '.');
}

export function parseEgpToPiastres(raw: string): number | null {
  const normalized = normalizeArabicDigits(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [pounds, frac = ''] = normalized.split('.');
  return Number(pounds) * 100 + Number((frac + '00').slice(0, 2));
}

export function normalizeSenderPhone(raw: string): string {
  return normalizeArabicDigits(raw).trim();
}

/**
 * Matches server assertSenderPhone (`server/src/modules/wallet/recharge/service.ts`):
 * length 6..24, `/^[+0-9][0-9 ()-]*$/`, and rejects separator-only input by
 * requiring at least 6 ASCII digits.
 */
export function isValidSenderPhone(raw: string): boolean {
  const trimmed = normalizeSenderPhone(raw);
  if (trimmed.length < 6 || trimmed.length > 24) return false;
  if (!/^[+0-9][0-9 ()-]*$/.test(trimmed)) return false;
  const digitCount = trimmed.replace(/\D/g, '').length;
  return digitCount >= 6;
}
