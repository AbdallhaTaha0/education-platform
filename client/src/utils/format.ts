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
