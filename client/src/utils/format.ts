export function formatNumber(value: number, ar: boolean): string {
  return new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB').format(value);
}

export function formatMoney(piastres: number, ar: boolean): string {
  const formatted = new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(piastres / 100);
  return ar ? `${formatted} ج.م` : `${formatted} EGP`;
}

export function formatDate(iso: string, ar: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB');
}

export function formatDateTime(iso: string, ar: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Arabic grammatical pluralization helper (0/1/2/3-10/11+). */
export function pluralAr(
  count: number,
  singular: string,
  dual: string,
  plural3to10: string,
  singularAccusative: string,
): string {
  if (count === 1) return singular;
  if (count === 2) return dual;
  const mod = count % 100;
  if (mod >= 3 && mod <= 10) return `${count} ${plural3to10}`;
  if (mod >= 11) return `${count} ${singularAccusative}`;
  return `${count} ${plural3to10}`;
}
