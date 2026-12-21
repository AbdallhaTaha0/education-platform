import { describe, expect, it } from 'vitest';
import {
  buildPackagePayload,
  cairoDeadlineInput,
  cairoWallTime,
  deriveReceiptItemState,
  gradeFullLabel,
  gradeMismatchInfo,
  isValidAcademicYear,
  isValidTeachingMonth,
  localizeTeachingMonth,
  moneyInput,
  normalizeGrade,
  resolvePublicSlots,
} from './model';
describe('academic checkout inputs', () => {
  it('converts Cairo wall time with the seasonal offset regardless of browser timezone', () => {
    expect(cairoDeadlineInput('2027-01-15T18:00')).toBe('2027-01-15T18:00:00+02:00');
    expect(cairoDeadlineInput('2027-07-15T18:00')).toBe('2027-07-15T18:00:00+03:00');
    expect(cairoWallTime('2027-07-15T15:00:00Z')).toBe('2027-07-15T18:00:00');
  });
  it.each(['2027-02-30T12:00', '2027-04-30T00:30', '2027-01-15', '2027-01-15T99:00'])(
    'rejects invalid dates or nonexistent Cairo times: %s',
    (value) => expect(() => cairoDeadlineInput(value)).toThrow(),
  );
  it('converts prices exactly without rounding or accepting exponent syntax', () => {
    expect(moneyInput('0', true)).toBe(0);
    expect(moneyInput('0.00', true)).toBe(0);
    expect(() => moneyInput('-1', true)).toThrow();
    expect(moneyInput('900.01')).toBe(90001);
    expect(moneyInput('0.01')).toBe(1);
    for (const value of ['0', '-1', '1.001', '1e3', 'NaN', '20000000.01'])
      expect(() => moneyInput(value)).toThrow();
  });
});

describe('auto-linked package helpers', () => {
  it('localizes YYYY-MM teaching months in Arabic and English', () => {
    expect(localizeTeachingMonth('2026-10', 'ar')).toBe('أكتوبر 2026');
    expect(localizeTeachingMonth('2026-10', 'en')).toBe('October 2026');
    expect(localizeTeachingMonth('2027-01', 'ar')).toBe('يناير 2027');
    expect(localizeTeachingMonth('أكتوبر', 'en')).toBe('October');
    expect(localizeTeachingMonth(null, 'ar')).toBeNull();
  });

  it('validates academicYear and teachingMonth formats strictly', () => {
    expect(isValidAcademicYear('2026/2027')).toBe(true);
    expect(isValidAcademicYear('2026/2028')).toBe(false);
    expect(isValidAcademicYear('2026-2027')).toBe(false);
    expect(isValidTeachingMonth('2026-01')).toBe(true);
    expect(isValidTeachingMonth('2026-12')).toBe(true);
    expect(isValidTeachingMonth('2026-13')).toBe(false);
    expect(isValidTeachingMonth('2026-00')).toBe(false);
  });

  it('builds create payload with sorted months and zero existing courses', () => {
    const payload = buildPackagePayload(
      {
        titleAr: 'باقة الفيزياء',
        titleEn: 'Physics Bundle',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        price: '450',
        deadline: '2027-01-31T23:59:59',
        status: 'PUBLISHED',
        grade: 'FIRST_SECONDARY',
        subjectId: 'sub-1',
        teacherId: 'tch-1',
        academicYear: '2026/2027',
        term: 1,
        slots: [
          { teachingMonth: '2026-12', overrideCourseId: '' },
          { teachingMonth: '2026-10', overrideCourseId: 'course-oct' },
          { teachingMonth: '2026-11', overrideCourseId: '' },
        ],
      },
      null,
    );

    expect(payload['pricePiastres']).toBe(45000);
    expect(payload['endsAt']).toBe('2027-01-31T23:59:59+02:00');
    expect(payload['expectedVersion']).toBeUndefined();
    expect(payload['slots']).toEqual([
      { teachingMonth: '2026-10', overrideCourseId: 'course-oct' },
      { teachingMonth: '2026-11' },
      { teachingMonth: '2026-12' },
    ]);
  });

  it('emits explicit null when clearing a prior MANUAL pin on edit with unchanged scope', () => {
    const payload = buildPackagePayload(
      {
        titleAr: 'باقة',
        titleEn: 'Bundle',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        price: '300',
        deadline: '2027-01-31T23:59:59',
        status: 'PUBLISHED',
        grade: 'FIRST_SECONDARY',
        subjectId: 'sub-1',
        teacherId: 'tch-1',
        academicYear: '2026/2027',
        term: 1,
        slots: [
          { teachingMonth: '2026-10', overrideCourseId: '' },
          { teachingMonth: '2026-11', overrideCourseId: '' },
          { teachingMonth: '2026-12', overrideCourseId: '' },
        ],
      },
      {
        version: 4,
        scope: {
          grade: 'FIRST_SECONDARY',
          subjectId: 'sub-1',
          teacherId: 'tch-1',
          academicYear: '2026/2027',
          term: 1,
        },
        slots: [
          { teachingMonth: '2026-10', bindingMode: 'MANUAL', courseId: 'c-oct' },
          { teachingMonth: '2026-11', bindingMode: 'AUTO', courseId: null },
          { teachingMonth: '2026-12', bindingMode: 'AUTO', courseId: 'c-dec' },
        ],
      },
    );

    expect(payload['expectedVersion']).toBe(4);
    expect(payload['slots']).toEqual([
      { teachingMonth: '2026-10', overrideCourseId: null },
      { teachingMonth: '2026-11' },
      { teachingMonth: '2026-12' },
    ]);
  });

  it('falls back to legacy courses when slots are absent and never exposes unpublished course details', () => {
    const legacy = resolvePublicSlots({
      courses: [
        {
          id: 'c2',
          slug: 'nov-secret',
          titleAr: 'نوفمبر غير منشور',
          titleEn: 'Unpublished Nov',
          position: 2,
          published: false,
          teachingMonth: '2026-11',
        },
        {
          id: 'c1',
          slug: 'oct-pub',
          titleAr: 'أكتوبر منشور',
          titleEn: 'Published Oct',
          position: 1,
          published: true,
          teachingMonth: '2026-10',
        },
      ],
    });
    expect(legacy).toHaveLength(2);
    expect(legacy[0]?.state).toBe('AVAILABLE');
    expect(legacy[0]?.course?.slug).toBe('oct-pub');
    expect(legacy[1]?.state).toBe('COMING_SOON');
    expect(legacy[1]?.course).toBeUndefined();
  });

  it('derives receipt item states accurately for fulfilled, pending, and expired slots', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(deriveReceiptItemState({ courseId: 'c1', fulfilledAt: past }, past)).toBe('FULFILLED');
    expect(deriveReceiptItemState({ courseId: null, fulfilledAt: null }, future)).toBe('PENDING');
    expect(deriveReceiptItemState({ courseId: null, fulfilledAt: null }, past)).toBe('EXPIRED');
    expect(deriveReceiptItemState({ courseId: null, fulfilledAt: null, state: 'EXPIRED' }, future)).toBe('EXPIRED');
  });

  it('normalizes grade values and detects cross-grade mismatch accurately', () => {
    expect(normalizeGrade('SECONDARY_1')).toBe('FIRST_SECONDARY');
    expect(normalizeGrade('SECONDARY_2')).toBe('SECOND_SECONDARY');
    expect(normalizeGrade('FIRST_SECONDARY')).toBe('FIRST_SECONDARY');
    expect(normalizeGrade('SECOND_SECONDARY')).toBe('SECOND_SECONDARY');
    expect(normalizeGrade(null)).toBeNull();
    expect(gradeFullLabel('SECONDARY_1', 'ar')).toBe('الصف الأول الثانوي');
    expect(gradeFullLabel('SECOND_SECONDARY', 'ar')).toBe('الصف الثاني الثانوي');
    expect(gradeFullLabel('FIRST_SECONDARY', 'en')).toBe('1st Secondary');
    expect(gradeFullLabel('SECOND_SECONDARY', 'en')).toBe('2nd Secondary');
    expect(gradeMismatchInfo('SECONDARY_1', 'SECOND_SECONDARY')).toEqual({
      studentGrade: 'FIRST_SECONDARY',
      targetGrade: 'SECOND_SECONDARY',
    });
    expect(gradeMismatchInfo('SECONDARY_2', 'FIRST_SECONDARY')).toEqual({
      studentGrade: 'SECOND_SECONDARY',
      targetGrade: 'FIRST_SECONDARY',
    });
    expect(gradeMismatchInfo('SECONDARY_1', 'FIRST_SECONDARY')).toBeNull();
    expect(gradeMismatchInfo(null, 'FIRST_SECONDARY')).toBeNull();
  });
});
