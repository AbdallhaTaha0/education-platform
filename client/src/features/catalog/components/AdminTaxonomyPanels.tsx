import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { Notice } from '../../../components/ui/Notice';
import { StatusBadge } from '../../../components/ui/Dialog';
import {
  IconBook,
  IconCheck,
  IconEdit,
  IconPlus,
  IconTrash,
  IconUsers,
} from '../../../components/ui/Icons';
import {
  createAdminSubject,
  createAdminTeacher,
  deleteAdminSubject,
  deleteAdminTeacher,
  fetchAdminSubjects,
  fetchAdminTeachers,
  patchAdminSubject,
  patchAdminTeacher,
} from '../api/client';
import type { AdminSubject, AdminTeacher } from '../types/models';

export function AdminTaxonomyPanels({ onChanged }: { onChanged?: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [openTab, setOpenTab] = useState<'none' | 'subjects' | 'teachers'>('none');
  const [subjects, setSubjects] = useState<AdminSubject[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subForm, setSubForm] = useState({ slug: '', nameAr: '', nameEn: '' });
  const [editSubId, setEditSubId] = useState<string | null>(null);
  const [editSub, setEditSub] = useState({ slug: '', nameAr: '', nameEn: '' });

  const [tForm, setTForm] = useState({ slug: '', nameAr: '', nameEn: '', bioAr: '', bioEn: '' });
  const [editTeacherId, setEditTeacherId] = useState<string | null>(null);
  const [editTeacher, setEditTeacher] = useState({ slug: '', nameAr: '', nameEn: '', bioAr: '', bioEn: '' });

  const load = useCallback(async () => {
    try {
      const [s, te] = await Promise.all([fetchAdminSubjects(), fetchAdminTeachers()]);
      setSubjects(s);
      setTeachers(te);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addSubject(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createAdminSubject({
        slug: subForm.slug.trim().toLowerCase(),
        nameAr: subForm.nameAr.trim(),
        nameEn: subForm.nameEn.trim(),
      });
      setSubForm({ slug: '', nameAr: '', nameEn: '' });
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function saveSubjectEdit(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await patchAdminSubject(id, {
        slug: editSub.slug.trim().toLowerCase(),
        nameAr: editSub.nameAr.trim(),
        nameEn: editSub.nameEn.trim(),
      });
      setEditSubId(null);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function toggleSubjectActive(s: AdminSubject) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await patchAdminSubject(s.id, { active: !s.active });
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function removeSubject(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAdminSubject(id);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function addTeacher(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createAdminTeacher({
        slug: tForm.slug.trim().toLowerCase(),
        nameAr: tForm.nameAr.trim(),
        nameEn: tForm.nameEn.trim(),
        bioAr: tForm.bioAr.trim() || null,
        bioEn: tForm.bioEn.trim() || null,
      });
      setTForm({ slug: '', nameAr: '', nameEn: '', bioAr: '', bioEn: '' });
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function saveTeacherEdit(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await patchAdminTeacher(id, {
        slug: editTeacher.slug.trim().toLowerCase(),
        nameAr: editTeacher.nameAr.trim(),
        nameEn: editTeacher.nameEn.trim(),
        bioAr: editTeacher.bioAr.trim() || null,
        bioEn: editTeacher.bioEn.trim() || null,
      });
      setEditTeacherId(null);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function toggleTeacherActive(te: AdminTeacher) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await patchAdminTeacher(te.id, { active: !te.active });
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function removeTeacher(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAdminTeacher(id);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="my-6 space-y-4"
      aria-label={ar ? 'إدارة المواد والمدرسين' : 'Manage subjects and teachers'}
    >
      <div className="flex flex-wrap gap-3 tabular-nums">
        <Button
          type="button"
          size="sm"
          variant={openTab === 'subjects' ? 'admin' : 'secondary'}
          aria-expanded={openTab === 'subjects'}
          onClick={() => setOpenTab(openTab === 'subjects' ? 'none' : 'subjects')}
        >
          <IconBook size={16} />
          <span>
            {t.manageSubjects} ({subjects.length})
          </span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={openTab === 'teachers' ? 'admin' : 'secondary'}
          aria-expanded={openTab === 'teachers'}
          onClick={() => setOpenTab(openTab === 'teachers' ? 'none' : 'teachers')}
        >
          <IconUsers size={16} />
          <span>
            {t.manageTeachers} ({teachers.length})
          </span>
        </Button>
      </div>

      {error ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

      {openTab === 'subjects' ? (
        <Card className="space-y-5 rounded-2xl border-admin-border/70 bg-surface !p-5 sm:!p-6">
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
            <IconBook size={18} className="text-admin" />
            <span>{t.manageSubjects}</span>
          </h2>
          <form onSubmit={(e) => void addSubject(e)} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="sub-slug" label={ar ? 'الرابط المختصر (Slug)' : t.fieldSlug} dir="ltr" className="!mb-0">
              <input
                id="sub-slug"
                dir="ltr"
                required
                className={textInputClassName(false)}
                value={subForm.slug}
                onChange={(e) => setSubForm({ ...subForm, slug: e.target.value })}
              />
            </Field>
            <Field id="sub-ar" label={ar ? 'اسم المادة بالعربية' : 'Subject name (Arabic)'} className="!mb-0">
              <input
                id="sub-ar"
                required
                className={textInputClassName(false)}
                value={subForm.nameAr}
                onChange={(e) => setSubForm({ ...subForm, nameAr: e.target.value })}
              />
            </Field>
            <Field id="sub-en" label={ar ? 'اسم المادة بالإنجليزية' : 'Subject name (English)'} dir="ltr" className="!mb-0">
              <input
                id="sub-en"
                dir="ltr"
                required
                className={textInputClassName(false)}
                value={subForm.nameEn}
                onChange={(e) => setSubForm({ ...subForm, nameEn: e.target.value })}
              />
            </Field>
            <Button
              type="submit"
              variant="admin"
              disabled={busy || !subForm.slug.trim() || !subForm.nameAr.trim() || !subForm.nameEn.trim()}
              disabledReason={
                busy
                  ? undefined
                  : {
                      ar: 'اكتب الرابط المختصر واسم المادة بالعربي والإنجليزي عشان تضيفها.',
                      en: 'Enter slug and bilingual names to add a subject.',
                    }
              }
            >
              <IconPlus size={16} />
              <span>{t.addSubject}</span>
            </Button>
          </form>

          <ul className="space-y-2.5">
            {subjects.map((s) => {
              const inUse = (s._count?.courses ?? 0) > 0;
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-field/70 p-3.5"
                >
                  {editSubId === s.id ? (
                    <div className="flex w-full flex-wrap items-end gap-2">
                      <input
                        aria-label={ar ? 'الرابط المختصر (Slug)' : t.fieldSlug}
                        dir="ltr"
                        className={textInputClassName(false)}
                        value={editSub.slug}
                        onChange={(e) => setEditSub({ ...editSub, slug: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'الاسم بالعربية' : 'Arabic name'}
                        className={textInputClassName(false)}
                        value={editSub.nameAr}
                        onChange={(e) => setEditSub({ ...editSub, nameAr: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'الاسم بالإنجليزية' : 'English name'}
                        dir="ltr"
                        className={textInputClassName(false)}
                        value={editSub.nameEn}
                        onChange={(e) => setEditSub({ ...editSub, nameEn: e.target.value })}
                      />
                      <Button type="button" variant="admin" size="sm" disabled={busy} onClick={() => void saveSubjectEdit(s.id)}>
                        <IconCheck size={15} />
                        <span>{t.submitSave}</span>
                      </Button>
                      <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setEditSubId(null)}>
                        {t.cancel}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-ink">{ar ? s.nameAr : s.nameEn}</p>
                          <StatusBadge
                            text={s.active ? (ar ? 'نشط' : 'Active') : ar ? 'معطّل' : 'Inactive'}
                            tone={s.active ? 'success' : 'info'}
                          />
                        </div>
                        <p className="font-mono text-xs tabular-nums text-muted" dir="ltr">
                          {s.slug} • {s._count?.courses ?? 0} {ar ? 'كورس' : 'courses'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setEditSubId(s.id);
                            setEditSub({ slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn });
                          }}
                        >
                          <IconEdit size={15} />
                          <span>{t.actionEdit}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => void toggleSubjectActive(s)}
                        >
                          {s.active ? (ar ? 'تعطيل' : 'Deactivate') : ar ? 'تفعيل' : 'Activate'}
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          className="ms-1"
                          disabled={busy || inUse}
                          disabledReason={
                            inUse
                              ? {
                                  ar: t.subjectInUseReason,
                                  en: 'Cannot delete a subject assigned to courses. Deactivate it instead.',
                                }
                              : undefined
                          }
                          onClick={() => void removeSubject(s.id)}
                        >
                          <IconTrash size={15} />
                          <span>{ar ? 'حذف' : 'Delete'}</span>
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      {openTab === 'teachers' ? (
        <Card className="space-y-5 rounded-2xl border-admin-border/70 bg-surface !p-5 sm:!p-6">
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
            <IconUsers size={18} className="text-admin" />
            <span>{t.manageTeachers}</span>
          </h2>
          <form onSubmit={(e) => void addTeacher(e)} className="grid items-end gap-3 sm:grid-cols-3">
            <Field id="teacher-slug" label={ar ? 'الرابط المختصر (Slug)' : t.fieldSlug} dir="ltr" className="!mb-0">
              <input
                id="teacher-slug"
                dir="ltr"
                required
                className={textInputClassName(false)}
                value={tForm.slug}
                onChange={(e) => setTForm({ ...tForm, slug: e.target.value })}
              />
            </Field>
            <Field id="teacher-ar" label={ar ? 'اسم المدرس بالعربية' : 'Teacher name (Arabic)'} className="!mb-0">
              <input
                id="teacher-ar"
                required
                className={textInputClassName(false)}
                value={tForm.nameAr}
                onChange={(e) => setTForm({ ...tForm, nameAr: e.target.value })}
              />
            </Field>
            <Field id="teacher-en" label={ar ? 'اسم المدرس بالإنجليزية' : 'Teacher name (English)'} dir="ltr" className="!mb-0">
              <input
                id="teacher-en"
                dir="ltr"
                required
                className={textInputClassName(false)}
                value={tForm.nameEn}
                onChange={(e) => setTForm({ ...tForm, nameEn: e.target.value })}
              />
            </Field>
            <Field id="teacher-bio-ar" label={ar ? 'نبذة بالعربية (اختياري)' : 'Bio in Arabic (optional)'} className="!mb-0">
              <input
                id="teacher-bio-ar"
                className={textInputClassName(false)}
                value={tForm.bioAr}
                onChange={(e) => setTForm({ ...tForm, bioAr: e.target.value })}
              />
            </Field>
            <Field id="teacher-bio-en" label={ar ? 'نبذة بالإنجليزية (اختياري)' : 'Bio in English (optional)'} dir="ltr" className="!mb-0">
              <input
                id="teacher-bio-en"
                dir="ltr"
                className={textInputClassName(false)}
                value={tForm.bioEn}
                onChange={(e) => setTForm({ ...tForm, bioEn: e.target.value })}
              />
            </Field>
            <Button
              type="submit"
              variant="admin"
              disabled={busy || !tForm.slug.trim() || !tForm.nameAr.trim() || !tForm.nameEn.trim()}
              disabledReason={
                busy
                  ? undefined
                  : {
                      ar: 'اكتب الرابط المختصر واسم المدرس بالعربي والإنجليزي عشان تضيفه.',
                      en: 'Enter slug and bilingual names to add a teacher.',
                    }
              }
            >
              <IconPlus size={16} />
              <span>{t.addTeacher}</span>
            </Button>
          </form>

          <ul className="space-y-2.5">
            {teachers.map((te) => {
              const inUse = (te._count?.courses ?? 0) > 0;
              return (
                <li
                  key={te.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-field/70 p-3.5"
                >
                  {editTeacherId === te.id ? (
                    <div className="grid w-full gap-2 sm:grid-cols-3">
                      <input
                        aria-label={ar ? 'الرابط المختصر (Slug)' : t.fieldSlug}
                        dir="ltr"
                        className={textInputClassName(false)}
                        value={editTeacher.slug}
                        onChange={(e) => setEditTeacher({ ...editTeacher, slug: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'الاسم بالعربية' : 'Arabic name'}
                        className={textInputClassName(false)}
                        value={editTeacher.nameAr}
                        onChange={(e) => setEditTeacher({ ...editTeacher, nameAr: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'الاسم بالإنجليزية' : 'English name'}
                        dir="ltr"
                        className={textInputClassName(false)}
                        value={editTeacher.nameEn}
                        onChange={(e) => setEditTeacher({ ...editTeacher, nameEn: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'نبذة بالعربية' : 'Arabic bio'}
                        className={textInputClassName(false)}
                        value={editTeacher.bioAr}
                        onChange={(e) => setEditTeacher({ ...editTeacher, bioAr: e.target.value })}
                      />
                      <input
                        aria-label={ar ? 'نبذة بالإنجليزية' : 'English bio'}
                        dir="ltr"
                        className={textInputClassName(false)}
                        value={editTeacher.bioEn}
                        onChange={(e) => setEditTeacher({ ...editTeacher, bioEn: e.target.value })}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="admin" size="sm" disabled={busy} onClick={() => void saveTeacherEdit(te.id)}>
                          <IconCheck size={15} />
                          <span>{t.submitSave}</span>
                        </Button>
                        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setEditTeacherId(null)}>
                          {t.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-ink">{ar ? te.nameAr : te.nameEn}</p>
                          <StatusBadge
                            text={te.active ? (ar ? 'نشط' : 'Active') : ar ? 'معطّل' : 'Inactive'}
                            tone={te.active ? 'success' : 'info'}
                          />
                        </div>
                        <p className="font-mono text-xs tabular-nums text-muted" dir="ltr">
                          {te.slug} • {te._count?.courses ?? 0} {ar ? 'كورس' : 'courses'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setEditTeacherId(te.id);
                            setEditTeacher({
                              slug: te.slug,
                              nameAr: te.nameAr,
                              nameEn: te.nameEn,
                              bioAr: te.bioAr ?? '',
                              bioEn: te.bioEn ?? '',
                            });
                          }}
                        >
                          <IconEdit size={15} />
                          <span>{t.actionEdit}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => void toggleTeacherActive(te)}
                        >
                          {te.active ? (ar ? 'تعطيل' : 'Deactivate') : ar ? 'تفعيل' : 'Activate'}
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          className="ms-1"
                          disabled={busy || inUse}
                          disabledReason={
                            inUse
                              ? {
                                  ar: t.teacherInUseReason,
                                  en: 'Cannot delete a teacher assigned to courses. Deactivate the teacher instead.',
                                }
                              : undefined
                          }
                          onClick={() => void removeTeacher(te.id)}
                        >
                          <IconTrash size={15} />
                          <span>{ar ? 'حذف' : 'Delete'}</span>
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
