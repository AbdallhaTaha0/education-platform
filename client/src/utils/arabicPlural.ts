const arabicPluralRules = new Intl.PluralRules('ar');

export type ArabicCaseForm = 'nominative' | 'genitive';

/**
 * Formats a day or streak count in Modern Standard Arabic (الفصحى) using
 * `Intl.PluralRules('ar')` to cover all six CLDR categories:
 * - zero (0): `0 يوم`
 * - one (1): `يوم واحد`
 * - two (2): `يومان` (nominative) / `يومين` (genitive, e.g. after `خلال`)
 * - few (3–10): `{n} أيام`
 * - many (11–99): `{n} يومًا`
 * - other (100+): `{n} يوم`
 */
export function formatArabicDays(count: number, caseForm: ArabicCaseForm = 'nominative'): string {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  switch (arabicPluralRules.select(n)) {
    case 'zero':
      return `${n} يوم`;
    case 'one':
      return 'يوم واحد';
    case 'two':
      return caseForm === 'genitive' ? 'يومين' : 'يومان';
    case 'few':
      return `${n} أيام`;
    case 'many':
      return `${n} يومًا`;
    default:
      return `${n} يوم`;
  }
}
