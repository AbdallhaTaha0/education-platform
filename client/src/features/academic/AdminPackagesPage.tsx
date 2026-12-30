import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Loading, Notice } from '../../components/ui/Notice';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { IconArrowStart, IconPackage, IconPlus } from '../../components/ui/Icons';
import { useUnsavedChanges } from '../../components/ui/UnsavedChanges';
import { useSuccessFeedback } from '../../components/ui/ErrorFeedback';
import { scrollSmoothIfAllowed } from '../../utils/scroll';
import { fetchAdminCourses, fetchAdminSubjects, fetchAdminTeachers } from '../catalog/api/client';
import type { AdminCourseSummary, AdminSubject, AdminTeacher } from '../catalog/types/models';
import type { CoursePhoto } from '../catalog/api/coursePhoto';
import { adminPackages, deleteSchoolPackage, saveSchoolPackage, type AdminPackage } from './api';
import {
  cairoWallTime,
  isValidAcademicYear,
  isValidTeachingMonth,
  localizeTeachingMonth,
  type PackageFormState,
} from './model';
import { PackageCatalogList } from './admin-packages/PackageCatalogList';
import { PackageFormSection } from './admin-packages/PackageFormSection';
import { createBlankForm } from './admin-packages/helpers';
import {
  getPackageErrorBannerText,
  usePackageSubmit,
  type PackageFormFieldError,
} from './admin-packages/usePackageSubmit';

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
  const [fieldError, setFieldError] = useState<PackageFormFieldError>(null);
  const [showForm, setShowForm] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<AdminPackage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminPackage | null>(null);
  const baseline = useRef<PackageFormState>(createBlankForm());

  const confirmDiscard = useUnsavedChanges(
    showForm && (JSON.stringify(form) !== JSON.stringify(baseline.current) || coverPhoto !== null || removeCover),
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

  const submit = usePackageSubmit({
    ar, busy, form, editing, coverPhoto, removeCover, baseline,
    setBusy, setError, setErrorDetail, setFieldError, setEditing,
    setCoverPhoto, setRemoveCover, setPhotoError, setForm, setShowForm, showSuccess, load,
  });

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
      requestAnimationFrame(() => scrollSmoothIfAllowed(formCardRef.current, { block: 'start' }));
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
        overrideCourseId: slot?.bindingMode === 'MANUAL' && slot.course?.id ? slot.course.id : '',
      };
    });
    const next: PackageFormState = {
      titleAr: p.titleAr, titleEn: p.titleEn, descriptionAr: p.descriptionAr, descriptionEn: p.descriptionEn,
      price: (p.pricePiastres / 100).toFixed(2), deadline: cairoWallTime(p.endsAt),
      status: p.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT', grade: p.grade ?? 'FIRST_SECONDARY',
      subjectId: p.subjectId ?? '', teacherId: p.teacherId ?? '', academicYear: p.academicYear ?? '',
      term: p.term === 2 ? 2 : 1, slots: paddedSlots,
    };
    baseline.current = next;
    setForm(next);
    requestAnimationFrame(() => scrollSmoothIfAllowed(formCardRef.current, { block: 'start' }));
  }

  function updateSlot(index: number, patch: Partial<{ teachingMonth: string; overrideCourseId: string }>) {
    setForm((prev) => ({ ...prev, slots: prev.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  }

  async function archive(p: AdminPackage) {
    if (busy) return;
    setBusy(true); setError(''); setErrorDetail('');
    try {
      await saveSchoolPackage(p.id, { expectedVersion: p.version, status: 'ARCHIVED' });
      showSuccess(ar ? 'تمت أرشفة الباقة.' : 'Package archived.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false); setArchiveTarget(null);
    }
  }

  async function removePackage(p: AdminPackage) {
    if (busy) return;
    setBusy(true); setError(''); setErrorDetail('');
    try {
      await deleteSchoolPackage(p.id);
      showSuccess(ar ? 'تم حذف الباقة.' : 'Package deleted.');
      if (editing?.id === p.id) {
        const blank = createBlankForm();
        setEditing(null); setForm(blank); baseline.current = blank; setFieldError(null); setShowForm(false);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false); setDeleteTarget(null);
    }
  }

  const selectableSubjects = subjects.filter((s) => s.active || s.id === form.subjectId);
  const selectableTeachers = teachers.filter((tc) => tc.active || tc.id === form.teacherId);
  const slotOverrideOptions = (index: number) => {
    const month = form.slots[index]?.teachingMonth.trim() ?? '';
    const otherOverrides = new Set(form.slots.filter((_, i) => i !== index).map((s) => s.overrideCourseId.trim()).filter(Boolean));
    const matching = courses.filter((c) =>
      c.courseKind === 'MONTHLY_EXPLANATION' && c.status === 'PUBLISHED' && !c.revisionOwnerId && !c.deletionRequestedAt &&
      c.grade === form.grade && c.subjectId === form.subjectId && c.teacherId === form.teacherId &&
      c.academicYear === form.academicYear.trim() && c.term === form.term && Boolean(month) && c.teachingMonth === month && !otherOverrides.has(c.id),
    );
    const currentId = form.slots[index]?.overrideCourseId;
    const currentMissing = currentId && !matching.some((c) => c.id === currentId) ? editing?.slots?.find((s) => s.course?.id === currentId)?.course : null;
    return [
      { value: '', label: ar ? 'تلقائي (الافتراضي — يرتبط بأول كورس منشور مطابق)' : 'Automatic (default — binds first matching published course)' },
      ...matching.map((c) => ({ value: c.id, label: `${ar ? c.titleAr : c.titleEn} (${localizeTeachingMonth(c.teachingMonth, lang) ?? c.teachingMonth})` })),
      ...(currentMissing ? [{ value: currentMissing.id, label: `${ar ? currentMissing.titleAr : currentMissing.titleEn} (${ar ? 'مثبّت حاليًا' : 'currently pinned'})` }] : []),
    ];
  };
  const monthValues = form.slots.map((s) => s.teachingMonth.trim());
  const scopeReady = Boolean(form.grade && form.subjectId && form.teacherId) && isValidAcademicYear(form.academicYear) && (form.term === 1 || form.term === 2) && monthValues.every((m) => isValidTeachingMonth(m)) && new Set(monthValues).size === 3;

  return (
    <main id="main">
      <Container>
        <section className="py-6 text-start md:py-8">
          <div className="flex flex-col gap-4 border-b border-border/70 pb-5 text-start sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2 text-start">
              <a className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-admin no-underline hover:underline" href="#/admin/catalog">
                <IconArrowStart size={16} /><span>{t.navCatalog}</span>
              </a>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin" aria-hidden="true"><IconPackage size={20} /></span>
                <div className="min-w-0 text-start">
                  <h1 className="section-title text-ink">{ar ? 'باقات الشهور' : 'Monthly packages'}</h1>
                  <p className="mt-1 text-sm text-ink/75">{ar ? 'حدّد نطاق الباقة (الصف، المادة، المدرس، السنة، الترم) وثلاثة أشهر دراسية بسعر واحد وموعد انتهاء موحّد بتوقيت القاهرة. الكورسات ترتبط تلقائيًا فور نشرها حتى لو لم تُنشر بعد.' : 'Define the academic scope and three teaching months with one price and Cairo deadline. Matching courses link automatically as soon as they are published.'}</p>
                </div>
              </div>
            </div>
            {status === 'authenticated' && user?.role === 'ADMIN' ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Button variant="admin" size="sm" disabled={busy} onClick={openCreate}><IconPlus size={16} /><span>{ar ? 'إنشاء باقة' : 'Create package'}</span></Button>
                <Button variant="ghost" size="sm" onClick={() => void load()} disabled={busy}>{error ? t.retryLabel : ar ? 'تحديث الباقات' : 'Refresh packages'}</Button>
              </div>
            ) : null}
          </div>

          {status === 'loading' ? <div className="mt-4"><Loading text={t.loading} /></div>
            : status !== 'authenticated' ? <div className="mt-4"><Notice kind="info">{t.needLogin}</Notice></div>
            : user?.role !== 'ADMIN' ? <div className="mt-4"><Notice kind="error">{t.forbiddenBody}</Notice></div>
            : (
              <>
                {error ? <div className="mt-4"><Notice kind="error">{getPackageErrorBannerText(error, errorDetail, ar, t)}</Notice></div> : null}
                {loading ? <div className="mt-4"><Loading text={t.loading} /></div> : null}
                {showForm ? (
                  <PackageFormSection
                    formCardRef={formCardRef} editing={editing} form={form} setForm={setForm} busy={busy} scopeReady={scopeReady}
                    fieldError={fieldError} errorDetail={errorDetail} coverPhoto={coverPhoto} setCoverPhoto={setCoverPhoto}
                    removeCover={removeCover} setRemoveCover={setRemoveCover} photoError={photoError} setPhotoError={setPhotoError}
                    selectableSubjects={selectableSubjects} selectableTeachers={selectableTeachers}
                    slotOverrideOptions={slotOverrideOptions} onUpdateSlot={updateSlot} onSubmit={submit}
                    onCancel={() => void confirmDiscard().then((ok) => {
                      if (!ok) return;
                      const next = createBlankForm();
                      setEditing(null); setForm(next); baseline.current = next; setFieldError(null); setShowForm(false); setError(''); setErrorDetail('');
                    })}
                  />
                ) : null}
                {!loading && !rows.length && !showForm ? (
                  <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin" aria-hidden="true"><IconPackage size={22} /></span>
                    <div className="space-y-1">
                      <p className="text-base font-extrabold text-ink">{ar ? 'لا توجد باقات بعد' : 'No packages yet'}</p>
                      <p className="text-sm text-ink/75">{ar ? 'أنشئ باقة من ٣ أشهر الآن — ليست هناك حاجة لنشر الكورسات مسبقًا.' : 'Create a 3-month package now — matching courses can be published before or after.'}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <Button variant="admin" size="sm" disabled={busy} onClick={openCreate}><IconPlus size={15} /><span>{ar ? 'إنشاء باقة' : 'Create package'}</span></Button>
                      <a href="#/admin/catalog" className="inline-flex min-h-[44px] items-center rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-admin-border">{ar ? 'إدارة الكورسات' : 'Manage courses'}</a>
                    </div>
                  </div>
                ) : null}
                <PackageCatalogList rows={rows} lang={lang} busy={busy} onEdit={(pkg) => void edit(pkg)} onArchive={setArchiveTarget} onDelete={setDeleteTarget} />
                <ConfirmDialog open={archiveTarget !== null} title={ar ? 'أرشفة الباقة؟' : 'Archive package?'}
                  body={ar ? `الباقة «${archiveTarget?.titleAr ?? ''}» هتتأرشف ومش هتظهر للاشتراكات الجديدة. الأرشفة نهائية للباقة.` : `“${archiveTarget?.titleEn ?? ''}” will be archived and unavailable for new purchases. Archived packages are read-only.`}
                  confirmLabel={ar ? 'تأكيد الأرشفة' : 'Confirm archive'} cancelLabel={t.cancel}
                  onConfirm={() => { if (archiveTarget) void archive(archiveTarget); }} onCancel={() => { if (!busy) setArchiveTarget(null); }} />
                <ConfirmDialog open={deleteTarget !== null} title={ar ? 'حذف الباقة نهائيًا؟' : 'Delete package permanently?'}
                  body={ar ? `الباقة «${deleteTarget?.titleAr ?? ''}» لا توجد لها أي مشتريات وسيتم حذفها نهائيًا. لا يمكن التراجع عن هذا الإجراء.` : `“${deleteTarget?.titleEn ?? ''}” has no purchases and will be permanently deleted. This cannot be undone.`}
                  confirmLabel={ar ? 'تأكيد الحذف' : 'Confirm delete'} cancelLabel={t.cancel}
                  onConfirm={() => { if (deleteTarget) void removePackage(deleteTarget); }} onCancel={() => { if (!busy) setDeleteTarget(null); }} />
              </>
            )}
        </section>
      </Container>
    </main>
  );
}
