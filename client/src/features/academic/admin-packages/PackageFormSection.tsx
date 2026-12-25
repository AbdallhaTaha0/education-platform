import type { FormEvent, RefObject } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { Notice } from '../../../components/ui/Notice';
import { StatusBadge } from '../../../components/ui/Dialog';
import { useLang } from '../../../i18n';
import type { AdminSubject, AdminTeacher } from '../../catalog/types/models';
import { prepareCoursePhoto, type CoursePhoto } from '../../catalog/api/coursePhoto';
import { CourseCover } from '../../catalog/components/CourseCover';
import type { AdminPackage } from '../api';
import { gradeLabel, termLabel, type PackageFormState } from '../model';
import { PackageSlotsEditor } from './PackageSlotsEditor';
import type { PackageFormFieldError } from './usePackageSubmit';

interface PackageFormSectionProps {
  formCardRef: RefObject<HTMLDivElement>;
  editing: AdminPackage | null;
  form: PackageFormState;
  setForm: (next: PackageFormState) => void;
  busy: boolean;
  scopeReady: boolean;
  fieldError: PackageFormFieldError;
  errorDetail: string;
  coverPhoto: CoursePhoto | null;
  setCoverPhoto: (photo: CoursePhoto | null) => void;
  removeCover: boolean;
  setRemoveCover: (val: boolean) => void;
  photoError: string;
  setPhotoError: (val: string) => void;
  selectableSubjects: AdminSubject[];
  selectableTeachers: AdminTeacher[];
  slotOverrideOptions: (index: number) => Array<{ value: string; label: string }>;
  onUpdateSlot: (index: number, patch: Partial<{ teachingMonth: string; overrideCourseId: string }>) => void;
  onSubmit: (e: FormEvent) => Promise<void>;
  onCancel: () => void;
}

export function PackageFormSection(props: PackageFormSectionProps): JSX.Element {
  const {
    formCardRef,
    editing,
    form,
    setForm,
    busy,
    scopeReady,
    fieldError,
    errorDetail,
    coverPhoto,
    setCoverPhoto,
    removeCover,
    setRemoveCover,
    photoError,
    setPhotoError,
    selectableSubjects,
    selectableTeachers,
    slotOverrideOptions,
    onUpdateSlot,
    onSubmit,
    onCancel,
  } = props;
  const { lang, t } = useLang();
  const ar = lang === 'ar';

  return (
    <div ref={formCardRef} className="mt-6 scroll-mt-6">
      <Card tone="admin" className="rounded-2xl !p-5 sm:!p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin-border/70 pb-4">
          <h2 className="text-xl font-extrabold text-ink">
            {editing ? (ar ? 'تعديل الباقة' : 'Edit package') : ar ? 'باقة جديدة' : 'New package'}
          </h2>
          <StatusBadge
            tone={scopeReady ? 'success' : 'pending'}
            text={
              scopeReady
                ? ar ? 'النطاق والأشهر جاهزة' : 'Scope & 3 months ready'
                : ar ? 'أكمل النطاق و٣ أشهر مختلفة' : 'Complete scope & 3 distinct months'
            }
          />
        </div>
        {editing && (editing.existingPurchaseCount ?? 0) > 0 ? (
          <div className="mt-4">
            <Notice kind="info">
              {ar
                ? `تم بيع هذه الباقة ${editing.existingPurchaseCount} مرة من قبل. أي تعديل هنا يطبّق على المشتريات الجديدة فقط ولا يغيّر التزامات الطلاب السابقين.`
                : `This package already has ${editing.existingPurchaseCount} completed purchase(s). Changes apply to future purchases only; existing student snapshots remain immutable.`}
            </Notice>
          </div>
        ) : null}
        <form onSubmit={(e) => void onSubmit(e)} className="mt-5 space-y-5">
          <fieldset disabled={busy} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {(['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn'] as const).map((k) => (
                <Field
                  key={k}
                  id={`pkg-${k}`}
                  label={
                    k === 'titleAr'
                      ? 'اسم الباقة بالعربية'
                      : k === 'titleEn'
                        ? ar ? 'اسم الباقة بالإنجليزية' : 'Package name in English'
                        : k === 'descriptionAr'
                          ? 'الوصف بالعربية'
                          : ar ? 'الوصف بالإنجليزية' : 'Description in English'
                  }
                >
                  <input
                    id={`pkg-${k}`}
                    aria-invalid={fieldError === k || undefined}
                    aria-describedby={fieldError === k ? `pkg-${k}-error` : undefined}
                    required
                    maxLength={k.startsWith('title') ? 300 : 5000}
                    dir={k.endsWith('Ar') ? 'rtl' : 'ltr'}
                    className={textInputClassName(fieldError === k)}
                    value={form[k]}
                    onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  />
                  {fieldError === k ? (
                    <p id={`pkg-${k}-error`} className="mt-1.5 text-sm font-semibold text-error-fg">
                      {ar ? 'راجع الحقل ده وجرّب تاني.' : 'Check this field and try again.'}
                    </p>
                  ) : null}
                </Field>
              ))}
            </div>

            <div className="rounded-xl border border-border bg-field/60 p-4">
              <p className="mb-3 text-sm font-bold text-ink">
                {ar ? 'صورة غلاف الباقة (اختياري)' : 'Package cover photo (optional)'}
              </p>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="w-full max-w-[260px] shrink-0 overflow-hidden rounded-xl">
                  {coverPhoto ? (
                    <img
                      src={`data:${coverPhoto.mime};base64,${coverPhoto.base64}`}
                      alt={ar ? form.titleAr || 'معاينة غلاف الباقة' : form.titleEn || 'Package cover preview'}
                      className="aspect-video w-full rounded-xl border border-border object-cover"
                    />
                  ) : (
                    <CourseCover
                      path={removeCover ? null : editing?.coverUrl}
                      title={ar ? form.titleAr || 'باقة' : form.titleEn || 'Package'}
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2.5">
                  <input
                    id="pkg-cover-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="block w-full text-xs text-muted file:me-3 file:cursor-pointer file:rounded-control file:border file:border-border-strong file:bg-surface file:px-3 file:py-2 file:text-xs file:font-bold file:text-ink hover:file:bg-elevated"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setPhotoError('');
                      try {
                        const prepared = await prepareCoursePhoto(file);
                        setCoverPhoto(prepared);
                        setRemoveCover(false);
                      } catch {
                        setPhotoError(
                          ar
                            ? 'اختر صورة صالحة (JPEG / PNG / WebP) بحجم معقول.'
                            : 'Choose a valid image (JPEG / PNG / WebP).',
                        );
                      }
                    }}
                  />
                  <p className="text-xs text-muted">
                    {ar
                      ? 'لو لم ترفع صورة، سيُعرض تلقائيًا غلاف أول كورس متاح داخل الباقة.'
                      : 'If left empty, the cover of the first available course in this package is used automatically.'}
                  </p>
                  {coverPhoto || (editing?.coverUrl && !removeCover) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverPhoto(null);
                        if (editing?.coverUrl) setRemoveCover(true);
                      }}
                      className="inline-flex min-h-[38px] items-center rounded-control border border-error-fg/45 bg-error-bg px-3 py-1.5 text-xs font-bold text-error-fg transition-colors hover:border-error-fg"
                    >
                      {ar ? 'إزالة الصورة' : 'Remove photo'}
                    </button>
                  ) : null}
                  {photoError ? (
                    <p role="alert" className="text-xs font-bold text-error-fg">{photoError}</p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="pkg-price" label={ar ? 'السعر بالجنيه المصري' : 'Price in EGP'}>
                <input
                  id="pkg-price" dir="ltr" aria-invalid={fieldError === 'price' || undefined}
                  aria-describedby={fieldError === 'price' ? 'pkg-price-error' : undefined}
                  inputMode="decimal" required className={`${textInputClassName(fieldError === 'price')} tabular-nums`}
                  value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
                />
                {fieldError === 'price' ? (
                  <p id="pkg-price-error" className="mt-1.5 text-sm font-semibold text-error-fg">
                    {ar ? 'اكتب سعر صحيح بالجنيه المصري.' : 'Enter a valid price in EGP.'}
                  </p>
                ) : null}
              </Field>
              <Field id="pkg-deadline" label={ar ? 'موعد الانتهاء بتوقيت القاهرة' : 'Deadline — Cairo'}>
                <input
                  id="pkg-deadline" type="datetime-local" aria-invalid={fieldError === 'deadline' || undefined}
                  aria-describedby={fieldError === 'deadline' ? 'pkg-deadline-error' : undefined}
                  step="1" required className={`${textInputClassName(fieldError === 'deadline')} tabular-nums`}
                  value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                />
                {fieldError === 'deadline' ? (
                  <p id="pkg-deadline-error" className="mt-1.5 text-sm font-semibold text-error-fg">
                    {ar ? 'اختار تاريخ ووقت صالح في المستقبل.' : 'Choose a valid future Cairo deadline.'}
                  </p>
                ) : null}
              </Field>
            </div>

            <div className="rounded-xl border border-border bg-field/60 p-4">
              <p className="mb-3 text-sm font-bold text-ink">{ar ? 'النطاق الأكاديمي للباقة' : 'Academic scope'}</p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field id="pkg-grade" label={ar ? 'الصف الدراسي' : 'Grade'} className="!mb-0">
                  <FayqSelect id="pkg-grade" required invalid={fieldError === 'grade'} value={form.grade}
                    onChange={(val) => setForm({ ...form, grade: val })}
                    options={[
                      { value: 'FIRST_SECONDARY', label: gradeLabel('FIRST_SECONDARY', lang) },
                      { value: 'SECOND_SECONDARY', label: gradeLabel('SECOND_SECONDARY', lang) },
                    ]} />
                </Field>
                <Field id="pkg-subjectId" label={t.subject} className="!mb-0">
                  <FayqSelect id="pkg-subjectId" required invalid={fieldError === 'subjectId'} value={form.subjectId}
                    onChange={(val) => setForm({ ...form, subjectId: val })}
                    options={[
                      { value: '', label: ar ? 'اختر المادة…' : 'Choose a subject…' },
                      ...selectableSubjects.map((s) => ({ value: s.id, label: `${ar ? s.nameAr : s.nameEn}${!s.active ? (ar ? ' (غير نشطة)' : ' (inactive)') : ''}` })),
                    ]} />
                  {fieldError === 'subjectId' ? <p className="mt-1 text-xs font-semibold text-error-fg">{t.subjectRequiredReason}</p> : null}
                </Field>
                <Field id="pkg-teacherId" label={t.teacher} className="!mb-0">
                  <FayqSelect id="pkg-teacherId" required invalid={fieldError === 'teacherId'} value={form.teacherId}
                    onChange={(val) => setForm({ ...form, teacherId: val })}
                    options={[
                      { value: '', label: ar ? 'اختر المدرس…' : 'Choose a teacher…' },
                      ...selectableTeachers.map((tc) => ({ value: tc.id, label: `${ar ? tc.nameAr : tc.nameEn}${!tc.active ? (ar ? ' (غير نشط)' : ' (inactive)') : ''}` })),
                    ]} />
                  {fieldError === 'teacherId' ? <p className="mt-1 text-xs font-semibold text-error-fg">{t.teacherRequiredReason}</p> : null}
                </Field>
                <Field id="pkg-academicYear" label={ar ? 'السنة الدراسية (YYYY/YYYY)' : 'Academic year (YYYY/YYYY)'} className="!mb-0">
                  <input id="pkg-academicYear" dir="ltr" required placeholder="2026/2027"
                    aria-invalid={fieldError === 'academicYear' || undefined}
                    className={`${textInputClassName(fieldError === 'academicYear')} tabular-nums`}
                    value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} />
                  {fieldError === 'academicYear' ? (
                    <p className="mt-1 text-xs font-semibold text-error-fg">
                      {ar ? 'اكتب السنة بصيغة 2026/2027 بحيث تكون الثانية تالية للأولى.' : 'Use format YYYY/YYYY where the second year is first + 1.'}
                    </p>
                  ) : null}
                </Field>
                <Field id="pkg-term" label={ar ? 'الترم' : 'Term'} className="!mb-0">
                  <FayqSelect id="pkg-term" required invalid={fieldError === 'term'} value={String(form.term)}
                    onChange={(val) => setForm({ ...form, term: Number(val) === 2 ? 2 : 1 })}
                    options={[{ value: '1', label: termLabel(1, lang) }, { value: '2', label: termLabel(2, lang) }]} />
                </Field>
              </div>
            </div>

            <PackageSlotsEditor form={form} lang={lang} fieldError={fieldError} errorDetail={errorDetail} slotOverrideOptions={slotOverrideOptions} onUpdateSlot={onUpdateSlot} />

            <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
              <Field id="pkg-status" label={ar ? 'حالة الباقة' : 'Package status'} className="!mb-0">
                <FayqSelect id="pkg-status" value={form.status}
                  onChange={(val) => setForm({ ...form, status: val === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT' })}
                  options={[...(editing?.status !== 'PUBLISHED' ? [{ value: 'DRAFT', label: ar ? 'مسودة' : 'Draft' }] : []), { value: 'PUBLISHED', label: ar ? 'منشورة' : 'Published' }]} />
              </Field>
              <p className="rounded-control border border-border bg-field px-3 py-2.5 text-xs font-medium text-muted">
                {ar
                  ? 'يمكنك نشر الباقة فورًا حتى لو لم يُنشر أي كورس من الأشهر الثلاثة بعد؛ ستظهر كحجز مسبق وترتبط تلقائيًا عند النشر.'
                  : 'You can publish immediately even with zero matching courses; unbound slots appear as Coming soon and link automatically on publish.'}
              </p>
            </div>

            <FormActions>
              <Button type="submit" variant="admin" disabled={busy}>{busy ? t.loading : ar ? 'حفظ الباقة' : 'Save package'}</Button>
              <Button type="button" variant="secondary" onClick={onCancel}>{t.cancel}</Button>
            </FormActions>
          </fieldset>
        </form>
      </Card>
    </div>
  );
}
