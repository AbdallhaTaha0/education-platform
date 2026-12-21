import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { FormActions } from '../../components/ui/FormActions';
import { PaginatedCollection } from '../../components/ui/Pagination';
import { Field, textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import { Loading, Notice } from '../../components/ui/Notice';
import { ConfirmDialog, StatusBadge } from '../../components/ui/Dialog';
import {
  IconArrowStart,
  IconClock,
  IconEdit,
  IconPackage,
  IconPlus,
} from '../../components/ui/Icons';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
import { useSuccessFeedback } from '../../components/ui/ErrorFeedback';
import {
  fetchAdminCourses,
  fetchAdminSubjects,
  fetchAdminTeachers,
} from '../catalog/api/client';
import type {
  AdminCourseSummary,
  AdminSubject,
  AdminTeacher,
} from '../catalog/types/models';
import { prepareCoursePhoto, type CoursePhoto } from '../catalog/api/coursePhoto';
import { CourseCover } from '../catalog/components/CourseCover';
import { adminPackages, deleteSchoolPackage, saveSchoolPackage, type AdminPackage } from './api';
import {
  buildPackagePayload,
  cairoWallTime,
  displayDeadline,
  gradeLabel,
  isValidAcademicYear,
  isValidTeachingMonth,
  localizeTeachingMonth,
  moneyInput,
  termLabel,
  type PackageFormState,
  type PreviousPackageSlotBinding,
} from './model';

function createBlankForm(): PackageFormState {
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

function overrideReasonText(reason: string | undefined, ar: boolean): string {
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

export function AdminPackagesPage(): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const showSuccess = useSuccessFeedback();
  const formCardRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<AdminPackage[]>([]);
  const [courses, setCourses] = useState<AdminCourseSummary[]>([]);
  const [subjects, setSubjects] = useState<AdminSubject[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [form, setForm] = useState<PackageFormState>(() => createBlankForm());
  const [editing, setEditing] = useState<AdminPackage | null>(null);
  const [coverPhoto, setCoverPhoto] = useState<CoursePhoto | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const [fieldError, setFieldError] = useState<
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
    | null
  >(null);
  const [showForm, setShowForm] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<AdminPackage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminPackage | null>(null);
  const baseline = useRef<PackageFormState>(createBlankForm());
  const confirmDiscard = useUnsavedChanges(
    showForm &&
      (JSON.stringify(form) !== JSON.stringify(baseline.current) ||
        coverPhoto !== null ||
        removeCover),
    ar
      ? 'في تعديلات على الباقة لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟'
      : 'Package changes are unsaved. Leave without saving?',
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setErrorDetail('');
    try {
      const [p, c, s, tc] = await Promise.all([
        adminPackages(),
        fetchAdminCourses(),
        fetchAdminSubjects(),
        fetchAdminTeachers(),
      ]);
      setRows(p);
      setCourses(c);
      setSubjects(s);
      setTeachers(tc);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'SERVICE_ERROR');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated' && user?.role === 'ADMIN') void load();
  }, [status, user?.role, load]);

  function openCreate() {
    void confirmDiscard().then((ok) => {
      if (!ok) return;
      const next = createBlankForm();
      setEditing(null);
      setCoverPhoto(null);
      setRemoveCover(false);
      setPhotoError('');
      baseline.current = next;
      setForm(next);
      setFieldError(null);
      setError('');
      setErrorDetail('');
      setShowForm(true);
      requestAnimationFrame(() => formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    });
  }

  async function edit(p: AdminPackage) {
    if (!(await confirmDiscard())) return;
    setShowForm(true);
    setEditing(p);
    setCoverPhoto(null);
    setRemoveCover(false);
    setPhotoError('');
    setError('');
    setErrorDetail('');
    setFieldError(null);
    const orderedSlots = [...(p.slots ?? [])].sort((a, b) => a.position - b.position);
    const paddedSlots = [0, 1, 2].map((i) => {
      const slot = orderedSlots[i];
      return {
        teachingMonth: slot?.teachingMonth ?? '',
        overrideCourseId:
          slot?.bindingMode === 'MANUAL' && slot.course?.id ? slot.course.id : '',
      };
    });
    const next: PackageFormState = {
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      descriptionAr: p.descriptionAr,
      descriptionEn: p.descriptionEn,
      price: (p.pricePiastres / 100).toFixed(2),
      deadline: cairoWallTime(p.endsAt),
      status: p.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
      grade: p.grade ?? 'FIRST_SECONDARY',
      subjectId: p.subjectId ?? '',
      teacherId: p.teacherId ?? '',
      academicYear: p.academicYear ?? '',
      term: p.term === 2 ? 2 : 1,
      slots: paddedSlots,
    };
    baseline.current = next;
    setForm(next);
    requestAnimationFrame(() => formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  function updateSlot(index: number, patch: Partial<{ teachingMonth: string; overrideCourseId: string }>) {
    setForm((prev) => ({
      ...prev,
      slots: prev.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  }

  async function submit(e: FormEvent) {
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

  async function archive(p: AdminPackage) {
    if (busy) return;
    setBusy(true);
    setError('');
    setErrorDetail('');
    try {
      await saveSchoolPackage(p.id, { expectedVersion: p.version, status: 'ARCHIVED' });
      showSuccess(ar ? 'تمت أرشفة الباقة.' : 'Package archived.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
      setArchiveTarget(null);
    }
  }

  async function removePackage(p: AdminPackage) {
    if (busy) return;
    setBusy(true);
    setError('');
    setErrorDetail('');
    try {
      await deleteSchoolPackage(p.id);
      showSuccess(ar ? 'تم حذف الباقة.' : 'Package deleted.');
      if (editing?.id === p.id) {
        const blank = createBlankForm();
        setEditing(null);
        setForm(blank);
        baseline.current = blank;
        setFieldError(null);
        setShowForm(false);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
      setDeleteTarget(null);
    }
  }

  const selectableSubjects = subjects.filter((s) => s.active || s.id === form.subjectId);
  const selectableTeachers = teachers.filter((tc) => tc.active || tc.id === form.teacherId);

  const slotOverrideOptions = (index: number) => {
    const month = form.slots[index]?.teachingMonth.trim() ?? '';
    const otherOverrides = new Set(
      form.slots
        .filter((_, otherIdx) => otherIdx !== index)
        .map((s) => s.overrideCourseId.trim())
        .filter(Boolean),
    );
    const matching = courses.filter(
      (c) =>
        c.courseKind === 'MONTHLY_EXPLANATION' &&
        c.status === 'PUBLISHED' &&
        !c.revisionOwnerId &&
        !c.deletionRequestedAt &&
        c.grade === form.grade &&
        c.subjectId === form.subjectId &&
        c.teacherId === form.teacherId &&
        c.academicYear === form.academicYear.trim() &&
        c.term === form.term &&
        Boolean(month) &&
        c.teachingMonth === month &&
        !otherOverrides.has(c.id),
    );
    const currentId = form.slots[index]?.overrideCourseId;
    const currentMissing =
      currentId && !matching.some((c) => c.id === currentId)
        ? editing?.slots?.find((s) => s.course?.id === currentId)?.course
        : null;
    return [
      {
        value: '',
        label: ar
          ? 'تلقائي (الافتراضي — يرتبط بأول كورس منشور مطابق)'
          : 'Automatic (default — binds first matching published course)',
      },
      ...matching.map((c) => ({
        value: c.id,
        label: `${ar ? c.titleAr : c.titleEn} (${localizeTeachingMonth(c.teachingMonth, lang) ?? c.teachingMonth})`,
      })),
      ...(currentMissing
        ? [
            {
              value: currentMissing.id,
              label: `${ar ? currentMissing.titleAr : currentMissing.titleEn} (${ar ? 'مثبّت حاليًا' : 'currently pinned'})`,
            },
          ]
        : []),
    ];
  };

  const monthValues = form.slots.map((s) => s.teachingMonth.trim());
  const monthsReady =
    monthValues.every((m) => isValidTeachingMonth(m)) && new Set(monthValues).size === 3;
  const scopeReady =
    Boolean(form.grade) &&
    Boolean(form.subjectId) &&
    Boolean(form.teacherId) &&
    isValidAcademicYear(form.academicYear) &&
    (form.term === 1 || form.term === 2) &&
    monthsReady;

  const errorBannerText =
    error === 'OFFER_CHANGED'
      ? ar
        ? 'الباقة اتحدّثت من مكان تاني. حدّث القائمة واختارها من تاني.'
        : 'The package changed. Reload and select it again.'
      : error === 'PACKAGE_HAS_PURCHASES'
        ? ar
          ? 'لا يمكن حذف باقة تم شراؤها من قبل. استخدم «أرشفة» لإخفائها من البيع مع حفظ حقوق الطلاب.'
          : 'Cannot delete a package that has purchases. Archive it instead to preserve student records.'
        : error === 'PACKAGE_SLOT_OVERRIDE_INVALID'
        ? errorDetail || t.err_PACKAGE_SLOT_OVERRIDE_INVALID
        : error === 'PACKAGE_UNAVAILABLE'
          ? t.err_PACKAGE_UNAVAILABLE
          : error === 'OFFER_EXPIRED'
            ? ar
              ? 'موعد انتهاء الباقة ده قديم. اختار تاريخ ووقت في المستقبل.'
              : 'The package deadline has passed. Choose a later time.'
            : error === 'RATE_LIMITED'
              ? t.err_RATE_LIMITED
              : error === 'LOCK_UNAVAILABLE'
                ? ar
                  ? 'النظام مشغول مؤقتًا. أعد المحاولة بعد لحظة.'
                  : 'The system is briefly busy. Please retry.'
                : ar
                  ? 'ما قدرناش نحفظ أو نحمّل الباقات. راجع البيانات وجرّب تاني.'
                  : 'Could not save or load packages. Check the fields and retry.';

  return (
    <main id="main">
      <Container>
        <section className="py-6 text-start md:py-8">
          <div className="flex flex-col gap-4 border-b border-border/70 pb-5 text-start sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2 text-start">
              <a
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-admin no-underline hover:underline"
                href="#/admin/catalog"
              >
                <IconArrowStart size={16} />
                <span>{t.navCatalog}</span>
              </a>
              <div className="flex items-start gap-3">
                <span
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                  aria-hidden="true"
                >
                  <IconPackage size={20} />
                </span>
                <div className="min-w-0 text-start">
                  <h1 className="section-title text-ink">{ar ? 'باقات الشهور' : 'Monthly packages'}</h1>
                  <p className="mt-1 text-sm text-ink/75">
                    {ar
                      ? 'حدّد نطاق الباقة (الصف، المادة، المدرس، السنة، الترم) وثلاثة أشهر دراسية بسعر واحد وموعد انتهاء موحّد بتوقيت القاهرة. الكورسات ترتبط تلقائيًا فور نشرها حتى لو لم تُنشر بعد.'
                      : 'Define the academic scope and three teaching months with one price and Cairo deadline. Matching courses link automatically as soon as they are published.'}
                  </p>
                </div>
              </div>
            </div>

            {status === 'authenticated' && user?.role === 'ADMIN' ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Button variant="admin" size="sm" disabled={busy} onClick={openCreate}>
                  <IconPlus size={16} />
                  <span>{ar ? 'إنشاء باقة' : 'Create package'}</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void load()} disabled={busy}>
                  {error ? t.retryLabel : ar ? 'تحديث الباقات' : 'Refresh packages'}
                </Button>
              </div>
            ) : null}
          </div>

          {status === 'loading' ? (
            <div className="mt-4">
              <Loading text={t.loading} />
            </div>
          ) : status !== 'authenticated' ? (
            <div className="mt-4">
              <Notice kind="info">{t.needLogin}</Notice>
            </div>
          ) : user?.role !== 'ADMIN' ? (
            <div className="mt-4">
              <Notice kind="error">{t.forbiddenBody}</Notice>
            </div>
          ) : (
            <>
              {error ? (
                <div className="mt-4">
                  <Notice kind="error">{errorBannerText}</Notice>
                </div>
              ) : null}

              {loading ? (
                <div className="mt-4">
                  <Loading text={t.loading} />
                </div>
              ) : null}

              {showForm ? (
                <div ref={formCardRef} className="mt-6 scroll-mt-6">
                <Card tone="admin" className="rounded-2xl !p-5 sm:!p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin-border/70 pb-4">
                    <h2 className="text-xl font-extrabold text-ink">
                      {editing
                        ? ar
                          ? 'تعديل الباقة'
                          : 'Edit package'
                        : ar
                          ? 'باقة جديدة'
                          : 'New package'}
                    </h2>
                    <StatusBadge
                      tone={scopeReady ? 'success' : 'pending'}
                      text={
                        scopeReady
                          ? ar
                            ? 'النطاق والأشهر جاهزة'
                            : 'Scope & 3 months ready'
                          : ar
                            ? 'أكمل النطاق و٣ أشهر مختلفة'
                            : 'Complete scope & 3 distinct months'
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
                  <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-5">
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
                                  ? ar
                                    ? 'اسم الباقة بالإنجليزية'
                                    : 'Package name in English'
                                  : k === 'descriptionAr'
                                    ? 'الوصف بالعربية'
                                    : ar
                                      ? 'الوصف بالإنجليزية'
                                      : 'Description in English'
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
                              <p role="alert" className="text-xs font-bold text-error-fg">
                                {photoError}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field id="pkg-price" label={ar ? 'السعر بالجنيه المصري' : 'Price in EGP'}>
                          <input
                            id="pkg-price"
                            dir="ltr"
                            aria-invalid={fieldError === 'price' || undefined}
                            aria-describedby={fieldError === 'price' ? 'pkg-price-error' : undefined}
                            inputMode="decimal"
                            required
                            className={`${textInputClassName(fieldError === 'price')} tabular-nums`}
                            value={form.price}
                            onChange={(e) => setForm({ ...form, price: e.target.value })}
                          />
                          {fieldError === 'price' ? (
                            <p id="pkg-price-error" className="mt-1.5 text-sm font-semibold text-error-fg">
                              {ar ? 'اكتب سعر صحيح بالجنيه المصري.' : 'Enter a valid price in EGP.'}
                            </p>
                          ) : null}
                        </Field>
                        <Field
                          id="pkg-deadline"
                          label={ar ? 'موعد الانتهاء بتوقيت القاهرة' : 'Deadline — Cairo'}
                        >
                          <input
                            id="pkg-deadline"
                            type="datetime-local"
                            aria-invalid={fieldError === 'deadline' || undefined}
                            aria-describedby={fieldError === 'deadline' ? 'pkg-deadline-error' : undefined}
                            step="1"
                            required
                            className={`${textInputClassName(fieldError === 'deadline')} tabular-nums`}
                            value={form.deadline}
                            onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                          />
                          {fieldError === 'deadline' ? (
                            <p id="pkg-deadline-error" className="mt-1.5 text-sm font-semibold text-error-fg">
                              {ar ? 'اختار تاريخ ووقت صالح في المستقبل.' : 'Choose a valid future Cairo deadline.'}
                            </p>
                          ) : null}
                        </Field>
                      </div>

                      <div className="rounded-xl border border-border bg-field/60 p-4">
                        <p className="mb-3 text-sm font-bold text-ink">
                          {ar ? 'النطاق الأكاديمي للباقة' : 'Academic scope'}
                        </p>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <Field id="pkg-grade" label={ar ? 'الصف الدراسي' : 'Grade'} className="!mb-0">
                            <FayqSelect
                              id="pkg-grade"
                              required
                              invalid={fieldError === 'grade'}
                              value={form.grade}
                              onChange={(val) => setForm({ ...form, grade: val })}
                              options={[
                                { value: 'FIRST_SECONDARY', label: gradeLabel('FIRST_SECONDARY', lang) },
                                { value: 'SECOND_SECONDARY', label: gradeLabel('SECOND_SECONDARY', lang) },
                              ]}
                            />
                          </Field>
                          <Field id="pkg-subjectId" label={t.subject} className="!mb-0">
                            <FayqSelect
                              id="pkg-subjectId"
                              required
                              invalid={fieldError === 'subjectId'}
                              value={form.subjectId}
                              onChange={(val) => setForm({ ...form, subjectId: val })}
                              options={[
                                { value: '', label: ar ? 'اختر المادة…' : 'Choose a subject…' },
                                ...selectableSubjects.map((s) => ({
                                  value: s.id,
                                  label: `${ar ? s.nameAr : s.nameEn}${!s.active ? (ar ? ' (غير نشطة)' : ' (inactive)') : ''}`,
                                })),
                              ]}
                            />
                            {fieldError === 'subjectId' ? (
                              <p className="mt-1 text-xs font-semibold text-error-fg">
                                {t.subjectRequiredReason}
                              </p>
                            ) : null}
                          </Field>
                          <Field id="pkg-teacherId" label={t.teacher} className="!mb-0">
                            <FayqSelect
                              id="pkg-teacherId"
                              required
                              invalid={fieldError === 'teacherId'}
                              value={form.teacherId}
                              onChange={(val) => setForm({ ...form, teacherId: val })}
                              options={[
                                { value: '', label: ar ? 'اختر المدرس…' : 'Choose a teacher…' },
                                ...selectableTeachers.map((tc) => ({
                                  value: tc.id,
                                  label: `${ar ? tc.nameAr : tc.nameEn}${!tc.active ? (ar ? ' (غير نشط)' : ' (inactive)') : ''}`,
                                })),
                              ]}
                            />
                            {fieldError === 'teacherId' ? (
                              <p className="mt-1 text-xs font-semibold text-error-fg">
                                {t.teacherRequiredReason}
                              </p>
                            ) : null}
                          </Field>
                          <Field
                            id="pkg-academicYear"
                            label={ar ? 'السنة الدراسية (YYYY/YYYY)' : 'Academic year (YYYY/YYYY)'}
                            className="!mb-0"
                          >
                            <input
                              id="pkg-academicYear"
                              dir="ltr"
                              required
                              placeholder="2026/2027"
                              aria-invalid={fieldError === 'academicYear' || undefined}
                              className={`${textInputClassName(fieldError === 'academicYear')} tabular-nums`}
                              value={form.academicYear}
                              onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                            />
                            {fieldError === 'academicYear' ? (
                              <p className="mt-1 text-xs font-semibold text-error-fg">
                                {ar
                                  ? 'اكتب السنة بصيغة 2026/2027 بحيث تكون الثانية تالية للأولى.'
                                  : 'Use format YYYY/YYYY where the second year is first + 1.'}
                              </p>
                            ) : null}
                          </Field>
                          <Field id="pkg-term" label={ar ? 'الترم' : 'Term'} className="!mb-0">
                            <FayqSelect
                              id="pkg-term"
                              required
                              invalid={fieldError === 'term'}
                              value={String(form.term)}
                              onChange={(val) => setForm({ ...form, term: Number(val) === 2 ? 2 : 1 })}
                              options={[
                                { value: '1', label: termLabel(1, lang) },
                                { value: '2', label: termLabel(2, lang) },
                              ]}
                            />
                          </Field>
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-field/60 p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-ink">
                            {ar
                              ? 'الأشهر الثلاثة (تُربط تلقائيًا عند النشر)'
                              : 'Three teaching months (auto-linked on publish)'}
                          </p>
                          <span className="text-xs font-semibold text-muted">
                            {ar
                              ? 'التثبيت اليدوي اختياري تمامًا'
                              : 'Manual course override is optional'}
                          </span>
                        </div>
                        <div className="space-y-4">
                          {[0, 1, 2].map((i) => {
                            const slotInvalid =
                              fieldError === 'slots' || fieldError === `slot-${i}`;
                            const monthLabel = localizeTeachingMonth(
                              form.slots[i]?.teachingMonth,
                              lang,
                            );
                            return (
                              <div
                                key={i}
                                className="grid gap-3 rounded-lg border border-border/80 bg-surface p-3.5 md:grid-cols-[200px_1fr]"
                              >
                                <Field
                                  id={`pkg-slot-month-${i}`}
                                  label={`${ar ? 'الشهر' : 'Month'} ${i + 1}`}
                                  className="!mb-0"
                                >
                                  <input
                                    id={`pkg-slot-month-${i}`}
                                    type="month"
                                    dir="ltr"
                                    required
                                    aria-invalid={fieldError === 'slots' || undefined}
                                    className={`${textInputClassName(fieldError === 'slots')} tabular-nums`}
                                    value={form.slots[i]?.teachingMonth ?? ''}
                                    onChange={(e) =>
                                      updateSlot(i, {
                                        teachingMonth: e.target.value,
                                        overrideCourseId: '',
                                      })
                                    }
                                  />
                                  {monthLabel ? (
                                    <p className="mt-1 text-xs font-medium text-muted">{monthLabel}</p>
                                  ) : null}
                                </Field>
                                <Field
                                  id={`pkg-slot-override-${i}`}
                                  label={
                                    ar
                                      ? `ربط الكورس (اختياري — الافتراضي تلقائي)`
                                      : `Course override (optional — automatic by default)`
                                  }
                                  className="!mb-0"
                                >
                                  <FayqSelect
                                    id={`pkg-slot-override-${i}`}
                                    invalid={slotInvalid}
                                    value={form.slots[i]?.overrideCourseId ?? ''}
                                    onChange={(val) =>
                                      updateSlot(i, { overrideCourseId: val })
                                    }
                                    options={slotOverrideOptions(i)}
                                  />
                                  {fieldError === `slot-${i}` && errorDetail ? (
                                    <p className="mt-1 text-xs font-semibold text-error-fg">
                                      {errorDetail}
                                    </p>
                                  ) : null}
                                </Field>
                              </div>
                            );
                          })}
                        </div>
                        {fieldError === 'slots' ? (
                          <p id="pkg-slots-error" className="mt-2 text-sm font-semibold text-error-fg">
                            {ar
                              ? 'أدخل ٣ أشهر مختلفة بصيغة YYYY-MM (مثل 2026-10).'
                              : 'Enter three distinct months in YYYY-MM format (e.g. 2026-10).'}
                          </p>
                        ) : null}
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                        <Field id="pkg-status" label={ar ? 'حالة الباقة' : 'Package status'} className="!mb-0">
                          <FayqSelect
                            id="pkg-status"
                            value={form.status}
                            onChange={(val) =>
                              setForm({
                                ...form,
                                status: val === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
                              })
                            }
                            options={[
                              ...(editing?.status !== 'PUBLISHED'
                                ? [{ value: 'DRAFT', label: ar ? 'مسودة' : 'Draft' }]
                                : []),
                              { value: 'PUBLISHED', label: ar ? 'منشورة' : 'Published' },
                            ]}
                          />
                        </Field>
                        <p className="rounded-control border border-border bg-field px-3 py-2.5 text-xs font-medium text-muted">
                          {ar
                            ? 'يمكنك نشر الباقة فورًا حتى لو لم يُنشر أي كورس من الأشهر الثلاثة بعد؛ ستظهر كحجز مسبق وترتبط تلقائيًا عند النشر.'
                            : 'You can publish immediately even with zero matching courses; unbound slots appear as Coming soon and link automatically on publish.'}
                        </p>
                      </div>

                      <FormActions>
                        <Button type="submit" variant="admin" disabled={busy}>
                          {busy ? t.loading : ar ? 'حفظ الباقة' : 'Save package'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            void confirmDiscard().then((ok) => {
                              if (!ok) return;
                              const next = createBlankForm();
                              setEditing(null);
                              setForm(next);
                              baseline.current = next;
                              setFieldError(null);
                              setShowForm(false);
                              setError('');
                              setErrorDetail('');
                            });
                          }}
                        >
                          {t.cancel}
                        </Button>
                      </FormActions>
                    </fieldset>
                  </form>
                </Card>
                </div>
              ) : null}

              {!loading && !rows.length && !showForm ? (
                <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
                  <span
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                    aria-hidden="true"
                  >
                    <IconPackage size={22} />
                  </span>
                  <div className="space-y-1">
                    <p className="text-base font-extrabold text-ink">
                      {ar ? 'لا توجد باقات بعد' : 'No packages yet'}
                    </p>
                    <p className="text-sm text-ink/75">
                      {ar
                        ? 'أنشئ باقة من ٣ أشهر الآن — ليست هناك حاجة لنشر الكورسات مسبقًا.'
                        : 'Create a 3-month package now — matching courses can be published before or after.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <Button variant="admin" size="sm" disabled={busy} onClick={openCreate}>
                      <IconPlus size={15} />
                      <span>{ar ? 'إنشاء باقة' : 'Create package'}</span>
                    </Button>
                    <a
                      href="#/admin/catalog"
                      className="inline-flex min-h-[44px] items-center rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-admin-border"
                    >
                      {ar ? 'إدارة الكورسات' : 'Manage courses'}
                    </a>
                  </div>
                </div>
              ) : null}

              <PaginatedCollection
                as="ul"
                id="admin-packages"
                disabled={busy}
                className="mt-6 grid gap-4 md:grid-cols-2"
              >
                {rows.map((p) => {
                  const slots = [...(p.slots ?? [])].sort((a, b) => a.position - b.position);
                  const bundlePriceFormatted = (p.pricePiastres / 100).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  });
                  const isDraft = p.status !== 'PUBLISHED' && p.status !== 'ARCHIVED';
                  const isArchived = p.status === 'ARCHIVED';
                  const scopeLabel = [
                    p.grade ? gradeLabel(p.grade, lang) : null,
                    p.subject ? (ar ? p.subject.nameAr : p.subject.nameEn) : null,
                    p.teacher ? (ar ? p.teacher.nameAr : p.teacher.nameEn) : null,
                    p.academicYear ?? null,
                    p.term ? termLabel(p.term, lang) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <li key={p.id}>
                      <Card className="flex h-full flex-col gap-3 rounded-2xl border-border bg-surface !p-5 text-start transition-colors hover:border-admin-border">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h2 className="min-w-0 flex-1 text-xl font-extrabold text-ink">
                            {ar ? p.titleAr : p.titleEn}
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {p.mixedScope ? (
                              <StatusBadge
                                tone="pending"
                                text={ar ? 'نطاق مختلط (قديم)' : 'Mixed scope (legacy)'}
                              />
                            ) : null}
                            <StatusBadge
                              tone={
                                p.status === 'PUBLISHED'
                                  ? 'success'
                                  : isArchived
                                    ? 'info'
                                    : 'pending'
                              }
                              text={
                                p.status === 'PUBLISHED'
                                  ? ar
                                    ? 'منشورة'
                                    : 'Published'
                                  : isArchived
                                    ? ar
                                      ? 'مؤرشفة'
                                      : 'Archived'
                                    : ar
                                      ? 'مسودة'
                                      : 'Draft'
                              }
                            />
                          </div>
                        </div>

                        {scopeLabel ? (
                          <p className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold text-ink/85">
                            {scopeLabel}
                          </p>
                        ) : null}

                        <div className="space-y-1 text-sm tabular-nums">
                          <div className="flex flex-wrap items-baseline gap-2.5">
                            <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap text-base font-extrabold text-ink">
                              <span dir="ltr">{bundlePriceFormatted}</span>
                              <span className="text-xs font-bold text-ink/75">
                                {ar ? 'ج.م' : 'EGP'}
                              </span>
                            </span>
                            {(p.existingPurchaseCount ?? 0) > 0 ? (
                              <span className="inline-flex rounded-full border border-border-strong bg-elevated px-2 py-0.5 text-[11px] font-bold text-ink/80">
                                {ar
                                  ? `${p.existingPurchaseCount} عملية بيع`
                                  : `${p.existingPurchaseCount} sold`}
                              </span>
                            ) : null}
                          </div>
                          <p className="inline-flex items-center gap-1.5 text-xs text-ink/75">
                            <IconClock size={13} className="shrink-0" />
                            <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                              {displayDeadline(p.endsAt, lang)}
                            </span>
                          </p>
                        </div>

                        {slots.length > 0 ? (
                          <div className="rounded-xl border border-border/70 bg-field/40 p-3">
                            <p className="mb-2 text-xs font-bold text-ink/75">
                              {ar ? 'أشهر الباقة (٣)' : 'Package slots (3)'}
                            </p>
                            <ul className="space-y-2 text-xs text-ink sm:text-sm">
                              {slots.map((slot) => {
                                const monthLabel =
                                  localizeTeachingMonth(slot.teachingMonth, lang) ??
                                  slot.teachingMonth;
                                const isBound = slot.state === 'BOUND' && Boolean(slot.course);
                                return (
                                  <li
                                    key={slot.position}
                                    className="flex flex-col gap-1 border-b border-border/50 pb-2 last:border-b-0 last:pb-0"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-bold text-ink">{monthLabel}</span>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {slot.scopeException ? (
                                          <span className="inline-flex rounded-full border border-pending-fg/40 bg-pending-bg px-2 py-0.5 text-[10px] font-bold text-pending-fg">
                                            {ar ? 'استثناء قديم' : 'Legacy scope'}
                                          </span>
                                        ) : null}
                                        <span
                                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                            slot.bindingMode === 'MANUAL'
                                              ? 'border-admin-border bg-admin-selected text-admin'
                                              : 'border-border-strong bg-elevated text-ink/80'
                                          }`}
                                        >
                                          {slot.bindingMode === 'MANUAL'
                                            ? ar
                                              ? 'يدوي (MANUAL)'
                                              : 'MANUAL'
                                            : ar
                                              ? 'تلقائي (AUTO)'
                                              : 'AUTO'}
                                        </span>
                                      </div>
                                    </div>
                                    <p
                                      className={`text-xs ${
                                        isBound
                                          ? 'font-semibold text-success-fg'
                                          : 'font-medium text-muted'
                                      }`}
                                    >
                                      {isBound && slot.course
                                        ? ar
                                          ? slot.course.titleAr
                                          : slot.course.titleEn
                                        : ar
                                          ? 'قريبًا — ينتظر النشر'
                                          : 'Coming soon — awaiting publication'}
                                    </p>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : null}

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                          {isArchived ? (
                            <span className="text-xs font-semibold text-muted">
                              {ar
                                ? 'مؤرشفة (للقراءة فقط)'
                                : 'Archived (read-only)'}
                            </span>
                          ) : (
                            <Button
                              variant={isDraft ? 'admin' : 'secondary'}
                              size="sm"
                              onClick={() => void edit(p)}
                              disabled={busy}
                            >
                              <IconEdit size={15} />
                              <span>
                                {isDraft
                                  ? ar
                                    ? 'تعديل ونشر'
                                    : 'Edit & publish'
                                  : ar
                                    ? 'تعديل'
                                    : 'Edit'}
                              </span>
                            </Button>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            {!isArchived ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="!border-error-fg/40 !text-error-fg hover:!bg-error-bg"
                                onClick={() => setArchiveTarget(p)}
                                disabled={busy}
                              >
                                {ar ? 'أرشفة' : 'Archive'}
                              </Button>
                            ) : null}
                            {(p.existingPurchaseCount ?? 0) === 0 ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="!border-error-fg/50 !text-error-fg hover:!bg-error-bg"
                                onClick={() => setDeleteTarget(p)}
                                disabled={busy}
                              >
                                {ar ? 'حذف' : 'Delete'}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </PaginatedCollection>

              <ConfirmDialog
                open={archiveTarget !== null}
                title={ar ? 'أرشفة الباقة؟' : 'Archive package?'}
                body={
                  ar
                    ? `الباقة «${archiveTarget?.titleAr ?? ''}» هتتأرشف ومش هتظهر للاشتراكات الجديدة. الأرشفة نهائية للباقة.`
                    : `“${archiveTarget?.titleEn ?? ''}” will be archived and unavailable for new purchases. Archived packages are read-only.`
                }
                confirmLabel={ar ? 'تأكيد الأرشفة' : 'Confirm archive'}
                cancelLabel={t.cancel}
                onConfirm={() => {
                  if (archiveTarget) void archive(archiveTarget);
                }}
                onCancel={() => {
                  if (!busy) setArchiveTarget(null);
                }}
              />
              <ConfirmDialog
                open={deleteTarget !== null}
                title={ar ? 'حذف الباقة نهائيًا؟' : 'Delete package permanently?'}
                body={
                  ar
                    ? `الباقة «${deleteTarget?.titleAr ?? ''}» لا توجد لها أي مشتريات وسيتم حذفها نهائيًا. لا يمكن التراجع عن هذا الإجراء.`
                    : `“${deleteTarget?.titleEn ?? ''}” has no purchases and will be permanently deleted. This cannot be undone.`
                }
                confirmLabel={ar ? 'تأكيد الحذف' : 'Confirm delete'}
                cancelLabel={t.cancel}
                onConfirm={() => {
                  if (deleteTarget) void removePackage(deleteTarget);
                }}
                onCancel={() => {
                  if (!busy) setDeleteTarget(null);
                }}
              />
            </>
          )}
        </section>
      </Container>
    </main>
  );
}
