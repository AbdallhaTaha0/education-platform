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
const ISO_MONTH_NAMES: ReadonlyArray<readonly [string, string]> = [
  ['يناير', 'January'],
  ['فبراير', 'February'],
  ['مارس', 'March'],
  ['أبريل', 'April'],
  ['مايو', 'May'],
  ['يونيو', 'June'],
  ['يوليو', 'July'],
  ['أغسطس', 'August'],
  ['سبتمبر', 'September'],
  ['أكتوبر', 'October'],
  ['نوفمبر', 'November'],
  ['ديسمبر', 'December'],
];
export function isValidTeachingMonth(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const monthNum = Number(match[2]);
  return monthNum >= 1 && monthNum <= 12;
}
export function isValidAcademicYear(value: string): boolean {
  const match = /^(\d{4})\/(\d{4})$/.exec(value.trim());
  if (!match) return false;
  return Number(match[2]) === Number(match[1]) + 1;
}
export function localizeTeachingMonth(month: string | null | undefined, lang: string): string | null {
  if (!month) return null;
  const trimmed = month.trim();
  if (!trimmed) return null;
  const iso = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (iso) {
    const idx = Number(iso[2]) - 1;
    const pair = ISO_MONTH_NAMES[idx];
    if (pair) return `${lang === 'ar' ? pair[0] : pair[1]} ${iso[1]}`;
  }
  const lower = trimmed.toLowerCase();
  for (const [arName, enName] of MONTH_PAIRS) {
    if (trimmed === arName || lower === enName.toLowerCase()) {
      return lang === 'ar' ? arName : enName;
    }
  }
  return trimmed;
}
export type CanonicalGrade = 'FIRST_SECONDARY' | 'SECOND_SECONDARY';

export function normalizeGrade(raw: string | null | undefined): CanonicalGrade | null {
  if (raw === 'FIRST_SECONDARY' || raw === 'SECONDARY_1') return 'FIRST_SECONDARY';
  if (raw === 'SECOND_SECONDARY' || raw === 'SECONDARY_2') return 'SECOND_SECONDARY';
  return null;
}

export function gradeMismatchInfo(
  studentSchoolYear: string | null | undefined,
  targetGrade: string | null | undefined,
): { studentGrade: CanonicalGrade; targetGrade: CanonicalGrade } | null {
  const studentGrade = normalizeGrade(studentSchoolYear);
  const normalizedTarget = normalizeGrade(targetGrade);
  if (!studentGrade || !normalizedTarget || studentGrade === normalizedTarget) return null;
  return { studentGrade, targetGrade: normalizedTarget };
}

export function gradeFullLabel(grade: string | null | undefined, lang: string): string {
  const normalized = normalizeGrade(grade);
  if (normalized === 'FIRST_SECONDARY') {
    return lang === 'ar' ? 'الصف الأول الثانوي' : '1st Secondary';
  }
  if (normalized === 'SECOND_SECONDARY') {
    return lang === 'ar' ? 'الصف الثاني الثانوي' : '2nd Secondary';
  }
  return lang === 'ar' ? 'كورسات أخرى' : 'Other courses';
}

export function gradeLabel(grade: string | null | undefined, lang: string): string {
  const normalized = normalizeGrade(grade);
  if (normalized === 'FIRST_SECONDARY') return lang === 'ar' ? 'أولى ثانوي' : 'First secondary';
  if (normalized === 'SECOND_SECONDARY') return lang === 'ar' ? 'تانية ثانوي' : 'Second secondary';
  return lang === 'ar' ? 'كورسات أخرى' : 'Other courses';
}
export function termLabel(term: number | null | undefined, lang: string): string {
  if (term === 1) return lang === 'ar' ? 'الترم الأول' : 'Term 1';
  if (term === 2) return lang === 'ar' ? 'الترم الثاني' : 'Term 2';
  return '';
}

export interface PackageSlotFormItem {
  teachingMonth: string;
  overrideCourseId: string;
}

export interface PackageFormState {
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: string;
  deadline: string;
  status: 'DRAFT' | 'PUBLISHED';
  grade: string;
  subjectId: string;
  teacherId: string;
  academicYear: string;
  term: number;
  slots: PackageSlotFormItem[];
}

export interface PreviousPackageSlotBinding {
  teachingMonth: string;
  bindingMode: 'AUTO' | 'MANUAL';
  courseId: string | null;
}

export interface PackageScopeSnapshot {
  grade: string;
  subjectId: string;
  teacherId: string;
  academicYear: string;
  term: number;
}

export function buildPackagePayload(
  form: PackageFormState,
  editing: {
    version: number;
    scope: PackageScopeSnapshot;
    slots: PreviousPackageSlotBinding[];
  } | null,
): Record<string, unknown> {
  const scopeUnchanged =
    editing !== null &&
    editing.scope.grade === form.grade &&
    editing.scope.subjectId === form.subjectId &&
    editing.scope.teacherId === form.teacherId &&
    editing.scope.academicYear === form.academicYear.trim() &&
    editing.scope.term === form.term;

  const prevByMonth = new Map<string, PreviousPackageSlotBinding>(
    (editing?.slots ?? []).map((s) => [s.teachingMonth, s]),
  );

  const sortedSlots = [...form.slots]
    .map((s) => ({
      teachingMonth: s.teachingMonth.trim(),
      overrideCourseId: s.overrideCourseId.trim(),
    }))
    .sort((a, b) => a.teachingMonth.localeCompare(b.teachingMonth))
    .map((s) => {
      const prev = scopeUnchanged ? prevByMonth.get(s.teachingMonth) : undefined;
      if (s.overrideCourseId) {
        return { teachingMonth: s.teachingMonth, overrideCourseId: s.overrideCourseId };
      }
      if (prev?.bindingMode === 'MANUAL') {
        // Explicit null clears a prior manual pin back to automatic binding.
        return { teachingMonth: s.teachingMonth, overrideCourseId: null };
      }
      return { teachingMonth: s.teachingMonth };
    });

  return {
    titleAr: form.titleAr.trim(),
    titleEn: form.titleEn.trim(),
    descriptionAr: form.descriptionAr.trim(),
    descriptionEn: form.descriptionEn.trim(),
    pricePiastres: moneyInput(form.price.trim()),
    endsAt: cairoDeadlineInput(form.deadline),
    status: form.status,
    grade: form.grade,
    subjectId: form.subjectId,
    teacherId: form.teacherId,
    academicYear: form.academicYear.trim(),
    term: form.term,
    slots: sortedSlots,
    ...(editing ? { expectedVersion: editing.version } : {}),
  };
}

export function resolvePublicSlots(pkg: {
  slots?: Array<{
    position: number;
    teachingMonth: string;
    state: 'AVAILABLE' | 'COMING_SOON';
    course?: {
      id: string;
      slug: string;
      titleAr: string;
      titleEn: string;
      coverUrl?: string | null;
    } | null;
  }>;
  courses?: Array<{
    id: string;
    slug: string;
    titleAr: string;
    titleEn: string;
    position: number;
    published: boolean;
    teachingMonth: string | null;
  }>;
}): Array<{
  position: number;
  teachingMonth: string;
  state: 'AVAILABLE' | 'COMING_SOON';
  course?: {
    id: string;
    slug: string;
    titleAr: string;
    titleEn: string;
    coverUrl?: string | null;
  } | null;
}> {
  if (pkg.slots && pkg.slots.length > 0) {
    return [...pkg.slots].sort((a, b) => a.position - b.position);
  }
  return [...(pkg.courses ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((c) => ({
      position: c.position,
      teachingMonth: c.teachingMonth ?? '',
      state: c.published ? ('AVAILABLE' as const) : ('COMING_SOON' as const),
      ...(c.published
        ? {
            course: {
              id: c.id,
              slug: c.slug,
              titleAr: c.titleAr,
              titleEn: c.titleEn,
            },
          }
        : {}),
    }));
}

export function deriveReceiptItemState(
  item: {
    courseId: string | null;
    fulfilledAt?: string | null;
    state?: 'FULFILLED' | 'PENDING' | 'EXPIRED';
  },
  endsAt: string,
  nowMs = Date.now(),
): 'FULFILLED' | 'PENDING' | 'EXPIRED' {
  if (item.state) return item.state;
  if (item.courseId && (item.fulfilledAt || item.fulfilledAt === undefined)) {
    return 'FULFILLED';
  }
  return new Date(endsAt).getTime() > nowMs ? 'PENDING' : 'EXPIRED';
}
