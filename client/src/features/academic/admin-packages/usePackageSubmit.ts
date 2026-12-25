import { type FormEvent, type MutableRefObject } from 'react';
import { ApiError } from '../../../auth';
import { saveSchoolPackage, type AdminPackage } from '../api';
import {
  buildPackagePayload,
  isValidAcademicYear,
  isValidTeachingMonth,
  moneyInput,
  type PackageFormState,
  type PreviousPackageSlotBinding,
} from '../model';
import { createBlankForm, overrideReasonText } from './helpers';

export type PackageFormFieldError =
  | 'titleAr'
  | 'titleEn'
  | 'descriptionAr'
  | 'descriptionEn'
  | 'price'
  | 'deadline'
  | 'grade'
  | 'subjectId'
  | 'teacherId'
  | 'academicYear'
  | 'term'
  | 'slots'
  | 'slot-0'
  | 'slot-1'
  | 'slot-2'
  | null;

interface UsePackageSubmitParams {
  ar: boolean;
  busy: boolean;
  form: PackageFormState;
  editing: AdminPackage | null;
  coverPhoto: { mime: string; base64: string } | null;
  removeCover: boolean;
  baseline: MutableRefObject<PackageFormState>;
  setBusy: (val: boolean) => void;
  setError: (val: string) => void;
  setErrorDetail: (val: string) => void;
  setFieldError: (val: PackageFormFieldError) => void;
  setEditing: (val: AdminPackage | null) => void;
  setCoverPhoto: (val: null) => void;
  setRemoveCover: (val: boolean) => void;
  setPhotoError: (val: string) => void;
  setForm: (val: PackageFormState) => void;
  setShowForm: (val: boolean) => void;
  showSuccess: (msg: string) => void;
  load: () => Promise<void>;
}

export function usePackageSubmit(params: UsePackageSubmitParams) {
  const {
    ar,
    busy,
    form,
    editing,
    coverPhoto,
    removeCover,
    baseline,
    setBusy,
    setError,
    setErrorDetail,
    setFieldError,
    setEditing,
    setCoverPhoto,
    setRemoveCover,
    setPhotoError,
    setForm,
    setShowForm,
    showSuccess,
    load,
  } = params;

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setError('');
    setErrorDetail('');
    setFieldError(null);

    if (!form.subjectId) {
      setFieldError('subjectId');
      document.getElementById('pkg-subjectId')?.focus();
      return;
    }
    if (!form.teacherId) {
      setFieldError('teacherId');
      document.getElementById('pkg-teacherId')?.focus();
      return;
    }
    if (!isValidAcademicYear(form.academicYear)) {
      setFieldError('academicYear');
      document.getElementById('pkg-academicYear')?.focus();
      return;
    }
    const months = form.slots.map((s) => s.teachingMonth.trim());
    if (months.some((m) => !isValidTeachingMonth(m)) || new Set(months).size !== 3) {
      setFieldError('slots');
      document.getElementById('pkg-slot-month-0')?.focus();
      return;
    }

    let body: Record<string, unknown>;
    try {
      const previousBindings: PreviousPackageSlotBinding[] = (editing?.slots ?? []).map((s) => ({
        teachingMonth: s.teachingMonth,
        bindingMode: s.bindingMode,
        courseId: s.course?.id ?? null,
      }));
      body = buildPackagePayload(
        form,
        editing
          ? {
              version: editing.version,
              scope: {
                grade: editing.grade ?? '',
                subjectId: editing.subjectId ?? '',
                teacherId: editing.teacherId ?? '',
                academicYear: editing.academicYear ?? '',
                term: editing.term ?? 1,
              },
              slots: previousBindings,
            }
          : null,
      );
    } catch {
      try {
        moneyInput(form.price.trim());
      } catch {
        setFieldError('price');
        document.getElementById('pkg-price')?.focus();
        return;
      }
      setFieldError('deadline');
      document.getElementById('pkg-deadline')?.focus();
      return;
    }

    if (coverPhoto) {
      body.coverImage = coverPhoto;
    } else if (removeCover && editing?.coverUrl) {
      body.coverImage = null;
    }

    setBusy(true);
    try {
      const wasEditing = editing !== null;
      await saveSchoolPackage(editing?.id ?? null, body);
      setEditing(null);
      setCoverPhoto(null);
      setRemoveCover(false);
      setPhotoError('');
      const next = createBlankForm();
      setForm(next);
      baseline.current = next;
      setShowForm(false);
      showSuccess(
        wasEditing
          ? ar
            ? 'تم حفظ تعديلات الباقة.'
            : 'Package changes saved.'
          : ar
            ? 'تم إنشاء الباقة.'
            : 'Package created.',
      );
      await load();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'VALIDATION_ERROR';
      const details = err instanceof ApiError ? err.details : undefined;
      const apiField = typeof details?.['field'] === 'string' ? details['field'] : null;
      const apiReason = typeof details?.['reason'] === 'string' ? details['reason'] : undefined;
      setError(code);
      if (code === 'PACKAGE_SLOT_OVERRIDE_INVALID') {
        setErrorDetail(overrideReasonText(apiReason, ar));
        const slotMatch = apiField ? /^slots\[(\d)\]/.exec(apiField) : null;
        if (slotMatch) {
          const idx = Number(slotMatch[1]);
          const target = idx === 0 ? 'slot-0' : idx === 1 ? 'slot-1' : 'slot-2';
          setFieldError(target);
          document.getElementById(`pkg-slot-override-${idx}`)?.focus();
          return;
        }
        setFieldError('slots');
        document.getElementById('pkg-slot-override-0')?.focus();
        return;
      }
      const target =
        code === 'OFFER_EXPIRED'
          ? 'deadline'
          : apiField === 'pricePiastres'
            ? 'price'
            : apiField === 'endsAt'
              ? 'deadline'
              : apiField === 'titleAr' ||
                  apiField === 'titleEn' ||
                  apiField === 'descriptionAr' ||
                  apiField === 'descriptionEn' ||
                  apiField === 'grade' ||
                  apiField === 'subjectId' ||
                  apiField === 'teacherId' ||
                  apiField === 'academicYear' ||
                  apiField === 'term' ||
                  apiField === 'slots'
                ? apiField
                : null;
      setFieldError(target);
      if (target) {
        const domId = target === 'slots' ? 'pkg-slot-month-0' : `pkg-${target}`;
        document.getElementById(domId)?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  return submit;
}

export function getPackageErrorBannerText(
  error: string,
  errorDetail: string,
  ar: boolean,
  t: { err_PACKAGE_SLOT_OVERRIDE_INVALID: string; err_PACKAGE_UNAVAILABLE: string; err_RATE_LIMITED: string },
): string {
  switch (error) {
    case 'OFFER_CHANGED':
      return ar
        ? 'الباقة اتحدّثت من مكان تاني. حدّث القائمة واختارها من تاني.'
        : 'The package changed. Reload and select it again.';
    case 'PACKAGE_HAS_PURCHASES':
      return ar
        ? 'لا يمكن حذف باقة تم شراؤها من قبل. استخدم «أرشفة» لإخفائها من البيع مع حفظ حقوق الطلاب.'
        : 'Cannot delete a package that has purchases. Archive it instead to preserve student records.';
    case 'PACKAGE_SLOT_OVERRIDE_INVALID':
      return errorDetail || t.err_PACKAGE_SLOT_OVERRIDE_INVALID;
    case 'PACKAGE_UNAVAILABLE':
      return t.err_PACKAGE_UNAVAILABLE;
    case 'OFFER_EXPIRED':
      return ar
        ? 'موعد انتهاء الباقة ده قديم. اختار تاريخ ووقت في المستقبل.'
        : 'The package deadline has passed. Choose a later time.';
    case 'RATE_LIMITED':
      return t.err_RATE_LIMITED;
    case 'LOCK_UNAVAILABLE':
      return ar
        ? 'النظام مشغول مؤقتًا. أعد المحاولة بعد لحظة.'
        : 'The system is briefly busy. Please retry.';
    default:
      return ar
        ? 'ما قدرناش نحفظ أو نحمّل الباقات. راجع البيانات وجرّب تاني.'
        : 'Could not save or load packages. Check the fields and retry.';
  }
}
