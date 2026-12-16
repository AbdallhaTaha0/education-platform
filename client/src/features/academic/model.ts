export type AccessMode = 'DURATION' | 'TERM_END' | 'YEAR_END' | 'UNTIL_REMOVAL';
export interface Academic {
  grade: string | null;
  academicYear: string | null;
  term: number | null;
  courseKind: string | null;
  teachingMonth: string | null;
}
export const emptyAcademic: Academic = {
  grade: null,
  academicYear: null,
  term: null,
  courseKind: null,
  teachingMonth: null,
};
export function cairoWallTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid deadline');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}
export function cairoDeadlineInput(wall: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(wall)) throw new Error('Invalid deadline');
  const input = wall.length === 16 ? `${wall}:00` : wall;
  const matches = ['+02:00', '+03:00']
    .map((offset) => input + offset)
    .filter((value) => {
      const date = new Date(value);
      return Number.isFinite(date.getTime()) && cairoWallTime(value) === input;
    });
  if (matches.length !== 1) throw new Error('Invalid or ambiguous Cairo time');
  return matches[0];
}
export function moneyInput(value: string, allowFree = false): number {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) throw new Error('Invalid price');
  const [whole, fraction = ''] = value.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (amount < (allowFree ? 0 : 1) || amount > 2000000000) throw new Error('Invalid price');
  return amount;
}
export function displayDeadline(iso: string, lang: string): string {
  const date = new Date(iso);
  if (lang === 'ar') {
    const datePart = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      timeZone: 'Africa/Cairo',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    const timePart = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      timeZone: 'Africa/Cairo',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    return `${datePart}، ${timePart}`;
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
const MONTH_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['يناير', 'January'],
  ['فبراير', 'February'],
  ['مارس', 'March'],
  ['أبريل', 'April'],
  ['ابريل', 'April'],
  ['مايو', 'May'],
  ['يونيو', 'June'],
  ['يوليو', 'July'],
  ['أغسطس', 'August'],
  ['اغسطس', 'August'],
  ['سبتمبر', 'September'],
  ['أكتوبر', 'October'],
  ['اكتوبر', 'October'],
  ['نوفمبر', 'November'],
  ['ديسمبر', 'December'],
];
export function localizeTeachingMonth(month: string | null | undefined, lang: string): string | null {
  if (!month) return null;
  const trimmed = month.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  for (const [arName, enName] of MONTH_PAIRS) {
    if (trimmed === arName || lower === enName.toLowerCase()) {
      return lang === 'ar' ? arName : enName;
    }
  }
  return trimmed;
}
export function gradeLabel(grade: string | null | undefined, lang: string): string {
  if (grade === 'FIRST_SECONDARY') return lang === 'ar' ? 'أولى ثانوي' : 'First secondary';
  if (grade === 'SECOND_SECONDARY') return lang === 'ar' ? 'تانية ثانوي' : 'Second secondary';
  return lang === 'ar' ? 'كورسات أخرى' : 'Other courses';
}
