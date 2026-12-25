import { invalid } from '../academic.js';
import type { PackageScope } from '../packages-eligibility.js';
import { assertUuid, rejectUnknownFields } from '../validation.js';

export const PACKAGE_FIELDS = new Set([
  'titleAr',
  'titleEn',
  'descriptionAr',
  'descriptionEn',
  'coverImage',
  'pricePiastres',
  'endsAt',
  'status',
  'expectedVersion',
  'grade',
  'subjectId',
  'teacherId',
  'academicYear',
  'term',
  'slots',
]);

const SLOT_FIELDS = new Set(['teachingMonth', 'overrideCourseId']);
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_PATTERN = /^\d{4}\/\d{4}$/;

export interface ParsedSlotInput {
  inputIndex: number;
  teachingMonth: string;
  overrideSpecified: boolean;
  overrideCourseId: string | null;
}

export function parseSlotsInput(raw: unknown): ParsedSlotInput[] {
  if (!Array.isArray(raw) || raw.length !== 3) invalid('slots');
  const parsed: ParsedSlotInput[] = [];
  const seenMonths = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    rejectUnknownFields(entry, SLOT_FIELDS);
    const b = entry as Record<string, unknown>;
    const teachingMonth = b.teachingMonth;
    if (typeof teachingMonth !== 'string' || !MONTH_PATTERN.test(teachingMonth)) {
      invalid(`slots[${i}].teachingMonth`);
    }
    if (seenMonths.has(teachingMonth)) {
      invalid('slots');
    }
    seenMonths.add(teachingMonth);
    const overrideSpecified = 'overrideCourseId' in b && b.overrideCourseId !== undefined;
    let overrideCourseId: string | null = null;
    if (overrideSpecified && b.overrideCourseId !== null) {
      overrideCourseId = assertUuid(b.overrideCourseId, `slots[${i}].overrideCourseId`);
    }
    parsed.push({ inputIndex: i, teachingMonth, overrideSpecified, overrideCourseId });
  }
  return parsed.sort((a, b) => (a.teachingMonth < b.teachingMonth ? -1 : a.teachingMonth > b.teachingMonth ? 1 : 0));
}

export function validateGrade(value: unknown): string {
  if (typeof value !== 'string' || !['FIRST_SECONDARY', 'SECOND_SECONDARY'].includes(value)) {
    invalid('grade');
  }
  return value;
}

export function validateAcademicYear(value: unknown): string {
  if (typeof value !== 'string' || !YEAR_PATTERN.test(value)) invalid('academicYear');
  const [first, second] = value.split('/').map(Number);
  if (first! < 2000 || second! !== first! + 1 || second! > 2200) invalid('academicYear');
  return value;
}

export function validateTerm(value: unknown): number {
  if (value !== 1 && value !== 2) invalid('term');
  return value;
}

export function scopeSummary(scope: PackageScope): Record<string, unknown> {
  return {
    grade: scope.grade,
    subjectId: scope.subjectId,
    teacherId: scope.teacherId,
    academicYear: scope.academicYear,
    term: scope.term,
  };
}
