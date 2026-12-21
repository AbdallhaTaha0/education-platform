import { useEffect, useRef, useState, type FormEvent } from 'react';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconCheck, IconClose, IconCourses } from '../../../components/ui/Icons';
import { AcademicFields } from '../../academic/AcademicFields';
import type { Academic } from '../../academic/model';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';
import { prepareCoursePhoto, type CoursePhoto } from '../api/coursePhoto';
import { fetchAdminSubjects, fetchAdminTeachers } from '../api/client';
import type { AdminSubject, AdminTeacher } from '../types/models';
import { CourseCover } from '../components/CourseCover';
import { useSuccessFeedback } from '../../../components/ui/ErrorFeedback';

export interface CourseFormValues {
  coverImage?: CoursePhoto;
  coverPath?: string | null;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  subjectId?: string | null;
  teacherId?: string | null;
  academic?: Academic | null;
}

export function CourseForm({
  busy,
  initial,
  onSubmit,
}: {
  busy: boolean;
  initial?: CourseFormValues;
  onSubmit: (v: CourseFormValues) => void | Promise<boolean>;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const showSuccess = useSuccessFeedback();
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [slugError, setSlugError] = useState(false);
  const slugHint = ar
    ? 'اكتب من 3 لـ 120 حرف إنجليزي أو رقم، مع شرطات بين الكلمات زي aim أو a-i-m. المسافات والنقط مش مسموحة.'
    : 'Use 3-120 English letters or digits, with hyphens between words, e.g. aim or a-i-m. Dots and spaces are not allowed.';
  const [titleAr, setTitleAr] = useState(initial?.titleAr ?? '');
  const [titleEn, setTitleEn] = useState(initial?.titleEn ?? '');
  const [descAr, setDescAr] = useState(initial?.descriptionAr ?? '');
  const [descEn, setDescEn] = useState(initial?.descriptionEn ?? '');
  const [subjectId, setSubjectId] = useState<string>(initial?.subjectId ?? '');
  const [teacherId, setTeacherId] = useState<string>(initial?.teacherId ?? '');

  useEffect(() => {
    setSubjectId(initial?.subjectId ?? '');
    setTeacherId(initial?.teacherId ?? '');
  }, [initial?.subjectId, initial?.teacherId]);

  const [subjects, setSubjects] = useState<AdminSubject[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [academic, setAcademic] = useState<Academic | null>(initial?.academic ?? null);

  useEffect(() => {
    let live = true;
    void Promise.all([fetchAdminSubjects(), fetchAdminTeachers()])
      .then(([s, te]) => {
        if (live) {
          setSubjects(s);
          setTeachers(te);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const selectedSubject = subjects.find((s) => s.id === subjectId) ?? null;
  const selectedTeacher = teachers.find((te) => te.id === teacherId) ?? null;
  const taxonomyReason = !subjectId
    ? { ar: t.subjectRequiredReason, en: 'Select a subject first to continue.' }
    : selectedSubject && !selectedSubject.active
      ? {
          ar: t.subjectInactiveReason,
          en: 'The selected subject is inactive. Select an active subject first.',
        }
      : !teacherId
        ? { ar: t.teacherRequiredReason, en: 'Select a teacher first to continue.' }
        : selectedTeacher && !selectedTeacher.active
          ? {
              ar: t.teacherInactiveReason,
              en: 'The selected teacher is inactive. Select an active teacher first.',
            }
          : undefined;

  const [coverImage, setCoverImage] = useState<CoursePhoto>();
  const [savedPhoto, setSavedPhoto] = useState<CoursePhoto>();
  const photoInput = useRef<HTMLInputElement>(null);
  const hasSavedPhoto = Boolean(savedPhoto || initial?.coverPath);
  const previewPhoto = coverImage ?? savedPhoto;
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  const values: CourseFormValues = {
    slug,
    titleAr,
    titleEn,
    descriptionAr: descAr,
    descriptionEn: descEn,
    subjectId: subjectId || null,
    teacherId: teacherId || null,
    academic,
    ...(coverImage ? { coverImage } : {}),
  };

  const [baseline, setBaseline] = useState(JSON.stringify(values));
  const dirty = JSON.stringify(values) !== baseline;
  useUnsavedChanges(
    dirty,
    ar
      ? 'في بيانات كورس لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟'
      : 'You have unsaved course details. Leave without saving?',
  );

  async function submit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (busy || photoBusy || photoError) return;
    const normalizedSlug = slug.trim().toLowerCase();
    if (
      normalizedSlug.length < 3 ||
      normalizedSlug.length > 120 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedSlug)
    ) {
      setSlugError(true);
      const field = e.currentTarget.querySelector<HTMLInputElement>('#cf-slug');
      field?.focus();
      field?.scrollIntoView({ block: 'center' });
      return;
    }
    setSlugError(false);
    if (initial === undefined && !coverImage) {
      setPhotoError(true);
      const photoField = e.currentTarget.querySelector<HTMLInputElement>('#cf-photo');
      photoField?.focus();
      photoField?.scrollIntoView({ block: 'center' });
      return;
    }
    if (!e.currentTarget.reportValidity()) return;
    const result = await onSubmit(values);
    if (result !== true) return;
    showSuccess(
      initial === undefined
        ? ar
          ? 'تم إنشاء الكورس بنجاح.'
          : 'Course created successfully.'
        : coverImage
          ? ar
            ? 'تم حفظ صورة الكورس وبياناته.'
            : 'Course photo and details saved.'
          : ar
            ? 'تم حفظ بيانات الكورس.'
            : 'Course details saved.',
    );
    if (photoInput.current) photoInput.current.value = '';
    if (initial !== undefined && coverImage) setSavedPhoto(coverImage);
    setCoverImage(undefined);
    setBaseline(JSON.stringify({ ...values, coverImage: undefined }));
    if (initial === undefined) {
      setSlug('');
      setTitleAr('');
      setTitleEn('');
      setDescAr('');
      setDescEn('');
      setAcademic(null);
      setSubjectId('');
      setTeacherId('');
      setCoverImage(undefined);
      setBaseline(
        JSON.stringify({
          slug: '',
          titleAr: '',
          titleEn: '',
          descriptionAr: '',
          descriptionEn: '',
          subjectId: null,
          teacherId: null,
          academic: null,
        }),
      );
    }
  }

  return (
    <Card className="mx-auto mt-5 max-w-3xl rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-4">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
          <IconCourses size={18} className="text-admin" />
          <span>{initial === undefined ? t.courseCreateTitle : t.courseEditTitle}</span>
        </h2>
        <div role="status">
          <StatusBadge
            tone={dirty ? 'pending' : 'success'}
            text={
              dirty
                ? ar
                  ? 'تعديلات غير محفوظة'
                  : 'Unsaved changes'
                : ar
                  ? 'كل التعديلات محفوظة'
                  : 'No unsaved changes'
            }
          />
        </div>
      </div>

      <form onSubmit={(e) => void submit(e)} noValidate className="mt-5 space-y-5">
        <Field
          id="cf-photo"
          label={
            initial === undefined
              ? ar
                ? 'صورة الكورس'
                : 'Course photo'
              : hasSavedPhoto
                ? ar
                  ? 'تغيير صورة الكورس'
                  : 'Change course photo'
                : ar
                  ? 'إضافة صورة للكورس'
                  : 'Add course photo'
          }
        >
          {initial !== undefined && !hasSavedPhoto && !coverImage ? (
            <p className="mb-2 text-sm text-muted">
              {ar ? 'لسه ما اترفعش صورة للكورس ده.' : 'This course has no photo yet.'}
            </p>
          ) : null}
          <input
            ref={photoInput}
            id="cf-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required={initial === undefined && !coverImage}
            disabled={busy || photoBusy}
            aria-invalid={photoError}
            aria-describedby="cf-photo-help"
            className={`w-full cursor-pointer rounded-xl border border-dashed bg-field px-4 py-3 text-sm text-ink file:me-3 file:rounded-lg file:border-0 file:bg-elevated file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink ${
              photoError ? 'border-error-fg' : 'border-border-strong'
            }`}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              setPhotoBusy(true);
              setPhotoError(false);
              setCoverImage(undefined);
              void compressPhotoIfNeeded(file, {
                format: 'webp',
                maxDimension: 1280,
                maxBytes: 250_000,
                quality: 0.82,
              })
                .then((ready) => prepareCoursePhoto(ready))
                .then(setCoverImage)
                .catch(() => setPhotoError(true))
                .finally(() => setPhotoBusy(false));
            }}
          />
          <p id="cf-photo-help" className="mt-2 text-xs text-muted sm:text-sm">
            {ar
              ? 'اختار صورة بصيغة JPG أو PNG أو WebP بحد أقصى 10 م.ب، وهنجهّزها تلقائيًا للعرض على الموقع.'
              : 'Choose a JPG, PNG or WebP photo up to 10 MB. We’ll optimize it for the website.'}
          </p>
          {photoBusy ? (
            <p role="status" className="mt-1 text-sm text-muted">
              {ar ? 'جاري تجهيز الصورة…' : 'Preparing photo…'}
            </p>
          ) : null}
          {photoError ? (
            <p role="alert" className="mt-2 text-sm font-semibold text-error-fg">
              {ar ? 'اختار صورة صالحة للكورس الأول قبل الحفظ.' : 'Choose a valid course photo before saving.'}
            </p>
          ) : null}
          {previewPhoto ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-border bg-field p-2">
              <img
                data-testid="course-photo-preview"
                className="max-h-[260px] w-full rounded-lg bg-elevated object-contain"
                src={`data:${previewPhoto.mime};base64,${previewPhoto.base64}`}
                alt={ar ? 'معاينة صورة الكورس' : 'Course photo preview'}
              />
            </div>
          ) : initial?.coverPath ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-border bg-field p-2">
              <CourseCover path={initial.coverPath} title={ar ? titleAr : titleEn} />
            </div>
          ) : null}
          {(coverImage || photoError) && !photoBusy ? (
            <div className="mt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setCoverImage(undefined);
                  setPhotoError(false);
                  if (photoInput.current) photoInput.current.value = '';
                }}
              >
                <IconClose size={15} />
                <span>{ar ? 'إلغاء اختيار الصورة' : 'Cancel photo selection'}</span>
              </Button>
            </div>
          ) : null}
        </Field>

        <Field
          id="cf-slug"
          label={t.fieldSlug}
          hint={slugHint}
          hintDir={ar ? 'rtl' : 'ltr'}
          error={slugError ? (ar ? 'رابط الكورس غير صحيح. ' : 'Invalid slug. ') + slugHint : undefined}
        >
          <input
            id="cf-slug"
            dir="ltr"
            required
            aria-invalid={slugError}
            aria-describedby={`cf-slug-hint${slugError ? ' cf-slug-error' : ''}`}
            className={`${textInputClassName(slugError)} font-mono`}
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugError(false);
            }}
          />
        </Field>

        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          <Field id="cf-ta" label={t.fieldTitleAr}>
            <input
              id="cf-ta"
              dir="rtl"
              required
              className={textInputClassName(false)}
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
            />
          </Field>
          <Field id="cf-te" label={t.fieldTitleEn}>
            <input
              id="cf-te"
              dir="ltr"
              required
              className={textInputClassName(false)}
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          <Field id="cf-da" label={t.fieldDescAr}>
            <textarea
              id="cf-da"
              dir="rtl"
              rows={4}
              required
              className={textInputClassName(false)}
              value={descAr}
              onChange={(e) => setDescAr(e.target.value)}
            />
          </Field>
          <Field id="cf-de" label={t.fieldDescEn}>
            <textarea
              id="cf-de"
              dir="ltr"
              rows={4}
              required
              className={textInputClassName(false)}
              value={descEn}
              onChange={(e) => setDescEn(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          <Field id="cf-subject" label={t.subject}>
            <FayqSelect
              id="cf-subject"
              required
              value={subjectId}
              onChange={(val) => setSubjectId(val)}
              options={[
                { value: '', label: ar ? 'اختار المادة…' : 'Select subject' },
                ...subjects.map((s) => ({
                  value: s.id,
                  disabled: !s.active && s.id !== subjectId,
                  label: `${ar ? s.nameAr : s.nameEn}${!s.active ? (ar ? ' (متوقف)' : ' (inactive)') : ''}`,
                })),
              ]}
            />
          </Field>
          <Field id="cf-teacher" label={t.teacher}>
            <FayqSelect
              id="cf-teacher"
              required
              value={teacherId}
              onChange={(val) => setTeacherId(val)}
              options={[
                { value: '', label: ar ? 'اختار المدرس…' : 'Select teacher' },
                ...teachers.map((te) => ({
                  value: te.id,
                  disabled: !te.active && te.id !== teacherId,
                  label: `${ar ? te.nameAr : te.nameEn}${!te.active ? (ar ? ' (متوقف)' : ' (inactive)') : ''}`,
                })),
              ]}
            />
          </Field>
        </div>

        <AcademicFields value={academic} onChange={setAcademic} />

        <FormActions>
          <Button
            type="submit"
            variant="admin"
            disabled={busy || photoBusy || Boolean(taxonomyReason)}
            disabledReason={busy || photoBusy ? undefined : taxonomyReason}
          >
            <IconCheck size={16} />
            <span>{initial === undefined ? t.submitCreate : t.submitSave}</span>
          </Button>
        </FormActions>
      </form>
    </Card>
  );
}
