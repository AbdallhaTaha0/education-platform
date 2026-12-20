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
import { fetchAdminCourses } from '../catalog/api/client';
import type { AdminCourseSummary } from '../catalog/types/models';
import { adminPackages, saveSchoolPackage, type AdminPackage } from './api';
import {
  cairoDeadlineInput,
  cairoWallTime,
  displayDeadline,
  moneyInput,
  gradeLabel,
} from './model';

const blank = {
  titleAr: '',
  titleEn: '',
  descriptionAr: '',
  descriptionEn: '',
  price: '',
  deadline: '',
  status: 'DRAFT',
  courseIds: ['', '', ''],
};

export function AdminPackagesPage(): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const [rows, setRows] = useState<AdminPackage[]>([]);
  const [courses, setCourses] = useState<AdminCourseSummary[]>([]);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<AdminPackage | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState<
    'courseIds' | 'deadline' | 'price' | 'titleAr' | 'titleEn' | 'descriptionAr' | 'descriptionEn' | null
  >(null);
  const [showForm, setShowForm] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<AdminPackage | null>(null);
  const baseline = useRef(blank);
  const confirmDiscard = useUnsavedChanges(
    showForm && JSON.stringify(form) !== JSON.stringify(baseline.current),
    ar ? 'في تعديلات على الباقة لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟' : 'Package changes are unsaved. Leave without saving?',
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, c] = await Promise.all([adminPackages(), fetchAdminCourses()]);
      setRows(p);
      setCourses(c);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'SERVICE_ERROR');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated' && user?.role === 'ADMIN') void load();
  }, [status, user?.role, load]);

  async function edit(p: AdminPackage) {
    if (!(await confirmDiscard())) return;
    setShowForm(true);
    setEditing(p);
    setError('');
    setFieldError(null);
    const next = {
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      descriptionAr: p.descriptionAr,
      descriptionEn: p.descriptionEn,
      price: (p.pricePiastres / 100).toFixed(2),
      deadline: cairoWallTime(p.endsAt),
      status: p.status,
      courseIds: [...p.members].sort((a, b) => a.position - b.position).map((m) => m.courseId),
    };
    baseline.current = next;
    setForm(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (form.courseIds.some((id) => !id) || new Set(form.courseIds).size !== 3) {
      setFieldError('courseIds');
      document.getElementById('pkg-member-0')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    setFieldError(null);
    try {
      const body = {
        titleAr: form.titleAr,
        titleEn: form.titleEn,
        descriptionAr: form.descriptionAr,
        descriptionEn: form.descriptionEn,
        pricePiastres: moneyInput(form.price),
        endsAt: cairoDeadlineInput(form.deadline),
        status: form.status,
        courseIds: form.courseIds,
        ...(editing ? { expectedVersion: editing.version } : {}),
      };
      await saveSchoolPackage(editing?.id ?? null, body);
      setEditing(null);
      setForm(blank);
      baseline.current = blank;
      setShowForm(false);
      await load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'VALIDATION_ERROR';
      setError(code);
      const apiField = e instanceof ApiError ? e.details?.['field'] : null;
      const target =
        code === 'PACKAGE_UNAVAILABLE' ||
        code === 'PACKAGE_GRADE_MISMATCH' ||
        code === 'PACKAGE_SUBJECT_MISMATCH' ||
        code === 'PACKAGE_TEACHER_MISMATCH'
          ? 'courseIds'
          : code === 'OFFER_EXPIRED'
            ? 'deadline'
            : apiField === 'pricePiastres'
              ? 'price'
              : apiField === 'titleAr' ||
                  apiField === 'titleEn' ||
                  apiField === 'descriptionAr' ||
                  apiField === 'descriptionEn'
                ? apiField
                : apiField === 'courseIds'
                  ? 'courseIds'
                  : apiField === 'endsAt'
                    ? 'deadline'
                    : null;
      setFieldError(target);
      if (target) {
        document.getElementById(target === 'courseIds' ? 'pkg-member-0' : `pkg-${target}`)?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  async function archive(p: AdminPackage) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await saveSchoolPackage(p.id, { expectedVersion: p.version, status: 'ARCHIVED' });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
      setArchiveTarget(null);
    }
  }

  const eligible = courses.filter(
    (c) =>
      c.courseKind === 'MONTHLY_EXPLANATION' &&
      c.status !== 'ARCHIVED' &&
      !c.deletionRequestedAt &&
      Boolean(
        c.grade &&
          c.academicYear &&
          c.teachingMonth &&
          c.subjectId &&
          c.subject?.active &&
          c.teacherId &&
          c.teacher?.active,
      ),
  );
  const firstSelectedCourse = eligible.find((course) => course.id === form.courseIds[0]);
  const packageCourseOptions = (index: number) => {
    const compatible =
      index === 0 || !firstSelectedCourse
        ? eligible
        : eligible.filter(
            (course) =>
              course.grade === firstSelectedCourse.grade &&
              course.subjectId === firstSelectedCourse.subjectId &&
              course.teacherId === firstSelectedCourse.teacherId,
          );
    const options = compatible.filter(
      (course) => !form.courseIds.some((id, otherIndex) => otherIndex !== index && id === course.id),
    );
    const current = eligible.find((course) => course.id === form.courseIds[index]);
    return current && !options.some((course) => course.id === current.id)
      ? [current, ...options]
      : options;
  };
  const hasThreeInSameGroup = eligible.some(
    (course) =>
      eligible.filter(
        (candidate) =>
          candidate.grade === course.grade &&
          candidate.subjectId === course.subjectId &&
          candidate.teacherId === course.teacherId,
      ).length >= 3,
  );
  const selectedMembers = form.courseIds
    .map((id) => eligible.find((c) => c.id === id))
    .filter((c): c is AdminCourseSummary => Boolean(c));
  const membersHomogeneous =
    selectedMembers.length === 3 &&
    new Set(selectedMembers.map((c) => c.id)).size === 3 &&
    new Set(selectedMembers.map((c) => c.grade)).size === 1 &&
    new Set(selectedMembers.map((c) => c.subjectId)).size === 1 &&
    new Set(selectedMembers.map((c) => c.teacherId)).size === 1;

  const createDisabledReason = busy
    ? undefined
    : !hasThreeInSameGroup
      ? {
          ar: t.packageSameGradeSubjectTeacherReason,
          en: 'All three courses must belong to the same grade, subject, and teacher.',
        }
      : undefined;

  const saveDisabledReason =
    busy || membersHomogeneous
      ? undefined
      : {
          ar: t.packageSameGradeSubjectTeacherReason,
          en: 'All three courses must belong to the same grade, subject, and teacher.',
        };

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
                      ? 'اختر ٣ كورسات شرح شهرية محددة بسعر واحد وموعد انتهاء موحّد بتوقيت القاهرة. أي تعديل هنا يؤثر على الاشتراكات الجديدة فقط.'
                      : 'Choose three specific monthly courses, one price and one Cairo deadline. Changes apply to new purchases only.'}
                  </p>
                </div>
              </div>
            </div>

            {status === 'authenticated' && user?.role === 'ADMIN' ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Button
                  variant="admin"
                  size="sm"
                  disabled={busy || !hasThreeInSameGroup}
                  disabledReason={createDisabledReason}
                  onClick={() => {
                    void confirmDiscard().then((ok) => {
                      if (!ok) return;
                      setEditing(null);
                      baseline.current = blank;
                      setForm(blank);
                      setFieldError(null);
                      setError('');
                      setShowForm(true);
                    });
                  }}
                >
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
                  <Notice kind="error">
                    {error === 'OFFER_CHANGED'
                      ? ar
                        ? 'الباقة اتحدّثت من مكان تاني. حدّث القائمة واختارها من تاني.'
                        : 'The package changed. Reload and select it again.'
                      : error === 'PACKAGE_GRADE_MISMATCH' ||
                          error === 'PACKAGE_SUBJECT_MISMATCH' ||
                          error === 'PACKAGE_TEACHER_MISMATCH'
                        ? t.packageSameGradeSubjectTeacherReason
                        : error === 'PACKAGE_UNAVAILABLE'
                          ? ar
                            ? 'راجع الكورسات التلاتة: لازم تكون كورسات شرح شهرية متاحة ومختارة لنفس الصف الدراسي والمادة والمدرس.'
                            : 'Review all three courses: they must be available monthly courses in the same grade.'
                          : error === 'OFFER_EXPIRED'
                            ? ar
                              ? 'موعد انتهاء الباقة ده قديم. اختار تاريخ ووقت في المستقبل.'
                              : 'The package deadline has passed. Choose a later time.'
                            : ar
                              ? 'ما قدرناش نحفظ أو نحمّل الباقات. راجع البيانات وجرّب تاني.'
                              : 'Could not save or load. Check the fields and retry.'}
                  </Notice>
                </div>
              ) : null}

              {loading ? (
                <div className="mt-4">
                  <Loading text={t.loading} />
                </div>
              ) : null}

              {!loading && !hasThreeInSameGroup ? (
                <div className="mt-4">
                  <Notice kind="info">
                    {t.packageSameGradeSubjectTeacherReason}{' '}
                    <a href="#/admin/catalog" className="font-bold underline">
                      {ar ? 'إدارة الكورسات' : 'Manage courses'}
                    </a>
                  </Notice>
                </div>
              ) : null}

              {showForm ? (
                <Card tone="admin" className="mt-6 rounded-2xl !p-5 sm:!p-6">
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
                      tone={membersHomogeneous ? 'success' : 'pending'}
                      text={
                        membersHomogeneous
                          ? ar
                            ? '٣ كورسات متوافقة'
                            : '3 compatible courses'
                          : ar
                            ? 'اختار ٣ كورسات متوافقة'
                            : 'Select 3 matching courses'
                      }
                    />
                  </div>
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
                              maxLength={k.startsWith('title') ? 200 : 5000}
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
                              {ar ? 'اختار تاريخ ووقت بعد دلوقتي.' : 'Choose a later deadline.'}
                            </p>
                          ) : null}
                        </Field>
                      </div>

                      <div className="rounded-xl border border-border bg-field/60 p-4">
                        <p className="mb-3 text-sm font-bold text-ink">
                          {ar
                            ? 'الكورسات التلاتة (لازم نفس الصف والمادة والمدرس)'
                            : 'Three monthly courses (same grade, subject, and teacher)'}
                        </p>
                        <div className="grid gap-4 md:grid-cols-2">
                          {[0, 1, 2].map((i) => (
                            <Field
                              key={i}
                              id={`pkg-member-${i}`}
                              label={`${ar ? 'الكورس' : 'Course'} ${i + 1}`}
                              className={i === 2 ? 'md:col-span-2 !mb-0' : '!mb-0'}
                            >
                              <FayqSelect
                                id={`pkg-member-${i}`}
                                required
                                invalid={fieldError === 'courseIds'}
                                value={form.courseIds[i] ?? ''}
                                onChange={(val) =>
                                  setForm({
                                    ...form,
                                    courseIds: form.courseIds.map((id, j) => {
                                      if (j === i) return val;
                                      if (i !== 0 || j === 0 || !val) return id;
                                      const selected = eligible.find((course) => course.id === id);
                                      const nextFirst = eligible.find((course) => course.id === val);
                                      return selected?.grade === nextFirst?.grade &&
                                        selected?.subjectId === nextFirst?.subjectId &&
                                        selected?.teacherId === nextFirst?.teacherId
                                        ? id
                                        : '';
                                    }),
                                  })
                                }
                                options={[
                                  {
                                    value: '',
                                    label: ar ? 'اختار كورس شهري…' : 'Choose a monthly course',
                                  },
                                  ...packageCourseOptions(i).map((c) => ({
                                    value: c.id,
                                    label: `${gradeLabel(c.grade, lang)} • ${c.teachingMonth} • ${ar ? c.titleAr : c.titleEn}${
                                      c.status !== 'PUBLISHED'
                                        ? ar
                                          ? ' (لسه ما اتنشرش)'
                                          : ' (not published yet)'
                                        : ''
                                    }`,
                                  })),
                                  ...(editing &&
                                  form.courseIds[i] &&
                                  !eligible.some((c) => c.id === form.courseIds[i])
                                    ? [
                                        {
                                          value: form.courseIds[i],
                                          label: ar
                                            ? 'الكورس ده مبقاش متاح؛ اختار بديل قبل النشر'
                                            : 'Unavailable course; replace before publication',
                                        },
                                      ]
                                    : []),
                                ]}
                              />
                              {fieldError === 'courseIds' && i === 0 ? (
                                <p id="pkg-members-error" className="mt-1.5 text-sm font-semibold text-error-fg">
                                  {ar
                                    ? 'اختار ٣ كورسات شهرية مختلفة ومتاحة من نفس الصف والمادة والمدرس.'
                                    : 'Choose three distinct, available monthly courses from the same grade.'}
                                </p>
                              ) : null}
                            </Field>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                        <Field id="pkg-status" label={ar ? 'حالة الباقة' : 'Package status'} className="!mb-0">
                          <FayqSelect
                            id="pkg-status"
                            value={form.status}
                            onChange={(val) => setForm({ ...form, status: val })}
                            options={['DRAFT', 'PUBLISHED', 'ARCHIVED'].map((s) => ({
                              value: s,
                              label:
                                s === 'DRAFT'
                                  ? ar
                                    ? 'مسودة'
                                    : 'Draft'
                                  : s === 'PUBLISHED'
                                    ? ar
                                      ? 'منشورة'
                                      : 'Published'
                                    : ar
                                      ? 'مؤرشفة'
                                      : 'Archived',
                            }))}
                          />
                        </Field>
                        {saveDisabledReason ? (
                          <p className="rounded-control border border-pending-fg/50 bg-pending-bg/60 px-3 py-2.5 text-xs font-semibold text-pending-fg">
                            {ar ? saveDisabledReason.ar : saveDisabledReason.en}
                          </p>
                        ) : null}
                      </div>

                      <Notice kind="info">
                        {ar
                          ? 'تقدر تضيف كورس لسه ما اتنشرش. الطالب هيشوف تنبيه بكده، ومش هيقدر يشغّل الفيديوهات غير بعد النشر. موعد انتهاء الباقة بيفضل زي ما هو.'
                          : 'Unpublished courses are allowed. Students see a notice and cannot watch until publication. The deadline stays the same.'}
                      </Notice>

                      <FormActions>
                        <Button
                          type="submit"
                          variant="admin"
                          disabled={busy || !membersHomogeneous}
                          disabledReason={saveDisabledReason}
                        >
                          {busy ? t.loading : ar ? 'حفظ الباقة' : 'Save package'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            void confirmDiscard().then((ok) => {
                              if (!ok) return;
                              setEditing(null);
                              setForm(blank);
                              baseline.current = blank;
                              setFieldError(null);
                              setShowForm(false);
                              setError('');
                            });
                          }}
                        >
                          {t.cancel}
                        </Button>
                      </FormActions>
                    </fieldset>
                  </form>
                </Card>
              ) : null}

              {!loading && !rows.length ? (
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
                        ? 'جهّز الكورسات الشهرية المتوافقة أولاً ثم أنشئ أول باقة.'
                        : 'Prepare the compatible monthly courses, then create your first package.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <Button
                      variant="admin"
                      size="sm"
                      disabled={busy || !hasThreeInSameGroup}
                      disabledReason={createDisabledReason}
                      onClick={() => {
                        void confirmDiscard().then((ok) => {
                          if (!ok) return;
                          setEditing(null);
                          baseline.current = blank;
                          setForm(blank);
                          setFieldError(null);
                          setError('');
                          setShowForm(true);
                        });
                      }}
                    >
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
                  const memberCourses = p.members
                    .slice()
                    .sort((a, b) => a.position - b.position)
                    .map((m) => courses.find((c) => c.id === m.courseId))
                    .filter((c): c is NonNullable<typeof c> => Boolean(c));
                  const originalTotalPiastres = memberCourses.reduce(
                    (sum, c) =>
                      sum +
                      (typeof (c as { pricePiastres?: number | null }).pricePiastres === 'number'
                        ? ((c as { pricePiastres?: number | null }).pricePiastres ?? 0)
                        : 0),
                    0,
                  );
                  const bundlePriceFormatted = (p.pricePiastres / 100).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  });
                  const originalPriceFormatted =
                    originalTotalPiastres > p.pricePiastres
                      ? (originalTotalPiastres / 100).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })
                      : null;
                  const isDraft = p.status !== 'PUBLISHED' && p.status !== 'ARCHIVED';
                  const isIncomplete = memberCourses.length < 3;
                  const metaLabels = memberCourses.map((mc) =>
                    [
                      mc.subject ? (ar ? mc.subject.nameAr : mc.subject.nameEn) : null,
                      mc.teacher ? (ar ? mc.teacher.nameAr : mc.teacher.nameEn) : null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  );
                  const sharedMeta =
                    metaLabels.length > 0 && metaLabels[0] !== '' && metaLabels.every((m) => m === metaLabels[0])
                      ? metaLabels[0]
                      : null;
                  return (
                    <li key={p.id}>
                      <Card className="flex h-full flex-col gap-3 rounded-2xl border-border bg-surface !p-5 text-start transition-colors hover:border-admin-border">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h2 className="min-w-0 flex-1 text-xl font-extrabold text-ink">
                            {ar ? p.titleAr : p.titleEn}
                          </h2>
                          <StatusBadge
                            tone={p.status === 'PUBLISHED' ? 'success' : p.status === 'ARCHIVED' ? 'info' : 'pending'}
                            text={
                              p.status === 'PUBLISHED'
                                ? ar
                                  ? 'منشورة'
                                  : 'Published'
                                : p.status === 'ARCHIVED'
                                  ? ar
                                    ? 'مؤرشفة'
                                    : 'Archived'
                                  : ar
                                    ? 'مسودة'
                                    : 'Draft'
                            }
                          />
                        </div>
                        <div className="space-y-1 text-sm tabular-nums">
                          <div className="flex flex-wrap items-baseline gap-2.5">
                            <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap text-base font-extrabold text-ink">
                              <span dir="ltr">{bundlePriceFormatted}</span>
                              <span className="text-xs font-bold text-ink/75">
                                {ar ? 'ج.م' : 'EGP'}
                              </span>
                            </span>
                            {originalPriceFormatted ? (
                              <span className="inline-flex items-baseline gap-1 whitespace-nowrap text-xs font-semibold text-ink/60 line-through">
                                <span dir="ltr">{originalPriceFormatted}</span>
                                <span>{ar ? 'ج.م' : 'EGP'}</span>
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
                        {memberCourses.length > 0 ? (
                          <div className="rounded-xl border border-border/70 bg-field/40 p-3">
                            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-ink/75">
                                {ar
                                  ? `الكورسات المشمولة (${memberCourses.length}/3)`
                                  : `Included courses (${memberCourses.length}/3)`}
                                {sharedMeta ? (
                                  <span className="font-semibold text-ink/60"> · {sharedMeta}</span>
                                ) : null}
                              </p>
                              {isIncomplete ? (
                                <span className="inline-flex rounded-full border border-pending-fg/40 bg-pending-bg px-2 py-0.5 text-[11px] font-bold text-pending-fg">
                                  {ar ? 'غير مكتملة' : 'Incomplete (<3)'}
                                </span>
                              ) : null}
                            </div>
                            <ul className="space-y-1.5 text-xs text-ink sm:text-sm">
                              {memberCourses.map((mc, idx) => (
                                <li
                                  key={mc.id}
                                  className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
                                >
                                  <span className="min-w-0 font-semibold leading-snug">
                                    {ar ? mc.titleAr : mc.titleEn}
                                  </span>
                                  {!sharedMeta && metaLabels[idx] ? (
                                    <span className="shrink-0 text-xs text-ink/70">
                                      {metaLabels[idx]}
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                              {isIncomplete ? (
                                <li className="rounded-lg border border-dashed border-border/80 px-2.5 py-1.5 text-xs font-medium text-muted">
                                  {ar
                                    ? `تحتاج ${3 - memberCourses.length} كورس إضافي لإكمال الباقة`
                                    : `${3 - memberCourses.length} more course(s) needed to complete bundle`}
                                </li>
                              ) : null}
                            </ul>
                          </div>
                        ) : null}
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                          <Button
                            variant={isDraft && !isIncomplete ? 'admin' : 'secondary'}
                            size="sm"
                            onClick={() => edit(p)}
                            disabled={busy}
                          >
                            <IconEdit size={15} />
                            <span>
                              {isDraft
                                ? isIncomplete
                                  ? ar
                                    ? 'تعديل لإكمال الباقة'
                                    : 'Edit to complete'
                                  : ar
                                    ? 'تعديل ونشر'
                                    : 'Edit & publish'
                                : ar
                                  ? 'تعديل'
                                  : 'Edit'}
                            </span>
                          </Button>
                          {p.status !== 'ARCHIVED' ? (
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
                    ? `الباقة «${archiveTarget?.titleAr ?? ''}» هتتأرشف ومش هتظهر للاشتراكات الجديدة. تقدر تستعيدها من الأرشيف في أي وقت.`
                    : `“${archiveTarget?.titleEn ?? ''}” will be archived and unavailable for new purchases. You can restore it later.`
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
            </>
          )}
        </section>
      </Container>
    </main>
  );
}
