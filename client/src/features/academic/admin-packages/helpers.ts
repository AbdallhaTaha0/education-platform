import type { PackageFormState } from '../model';

export type PackageFieldError =
  | 'titleAr'
  | 'titleEn'
  | 'descriptionAr'
  | 'descriptionEn'
  | 'price'
  | 'deadline'
  | 'subjectId'
  | 'teacherId'
  | 'academicYear'
  | 'slots'
  | '';

export function createBlankForm(): PackageFormState {
  return {
    titleAr: '',
    titleEn: '',
    descriptionAr: '',
    descriptionEn: '',
    price: '',
    deadline: '',
    status: 'DRAFT',
    grade: 'FIRST_SECONDARY',
    subjectId: '',
    teacherId: '',
    academicYear: '',
    term: 1,
    slots: [
      { teachingMonth: '', overrideCourseId: '' },
      { teachingMonth: '', overrideCourseId: '' },
      { teachingMonth: '', overrideCourseId: '' },
    ],
  };
}

export function overrideReasonText(reason: string | undefined, ar: boolean): string {
  switch (reason) {
    case 'NOT_FOUND':
      return ar ? 'الكورس المختار غير موجود.' : 'Selected course was not found.';
    case 'NOT_PUBLISHED':
      return ar ? 'يجب أن يكون الكورس منشورًا.' : 'Selected course must be published.';
    case 'NOT_MONTHLY':
      return ar ? 'يجب أن يكون كورس شرح شهري.' : 'Selected course must be a monthly explanation course.';
    case 'HISTORICAL_OR_WORKING_COPY':
      return ar ? 'لا يمكن اختيار نسخة تاريخية أو نسخة عمل.' : 'Historical or working-copy courses are not eligible.';
    case 'DELETION_REQUESTED':
      return ar ? 'الكورس قيد الحذف النهائي.' : 'Selected course has a pending deletion request.';
    case 'TUPLE_MISMATCH':
      return ar ? 'الكورس لا يطابق الصف والمادة والمدرس والسنة والترم والشهر.' : 'Selected course does not match this slot scope and month.';
    case 'DUPLICATE_IN_PACKAGE':
      return ar ? 'لا يمكن تكرار نفس الكورس في أكثر من شهر.' : 'The same course cannot be used in multiple slots.';
    default:
      return ar ? 'الكورس اليدوي المختار غير مؤهل لهذا الشهر.' : 'The selected manual course override is not eligible.';
  }
}
