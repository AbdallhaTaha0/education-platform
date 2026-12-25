import type { FormEvent } from 'react';
import { useLang } from '../../../../i18n';
import { Button } from '../../../../components/ui/Button';
import { Card } from '../../../../components/ui/Card';
import { Field, textInputClassName } from '../../../../components/ui/Field';
import { IconPlus, IconUsers } from '../../../../components/ui/Icons';
import { createAdminTeacher, deleteAdminTeacher, patchAdminTeacher } from '../../api/client';
import type { AdminTeacher } from '../../types/models';
import { TaxonomyItemRow, type TaxonomyItemDraft } from './TaxonomyItemRow';

export const EMPTY_TEACHER: TaxonomyItemDraft = {
  slug: '',
  nameAr: '',
  nameEn: '',
  bioAr: '',
  bioEn: '',
};

interface TeachersPanelProps {
  teachers: AdminTeacher[];
  busy: boolean;
  tForm: TaxonomyItemDraft;
  setTForm: (next: TaxonomyItemDraft) => void;
  editTeacherId: string | null;
  setEditTeacherId: (id: string | null) => void;
  editTeacher: TaxonomyItemDraft;
  setEditTeacher: (next: TaxonomyItemDraft) => void;
  run: (action: () => Promise<void>) => Promise<void>;
}

export function TeachersPanel({
  teachers,
  busy,
  tForm,
  setTForm,
  editTeacherId,
  setEditTeacherId,
  editTeacher,
  setEditTeacher,
  run,
}: TeachersPanelProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  function addTeacher(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await createAdminTeacher({
        slug: tForm.slug.trim().toLowerCase(),
        nameAr: tForm.nameAr.trim(),
        nameEn: tForm.nameEn.trim(),
        bioAr: (tForm.bioAr ?? '').trim() || null,
        bioEn: (tForm.bioEn ?? '').trim() || null,
      });
      setTForm(EMPTY_TEACHER);
    });
  }

  return (
    <Card className="space-y-5 rounded-2xl border-admin-border/70 bg-surface !p-5 sm:!p-6">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
        <IconUsers size={18} className="text-admin" />
        <span>{t.manageTeachers}</span>
      </h2>
      <form onSubmit={addTeacher} className="grid items-end gap-3 sm:grid-cols-3">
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
            value={tForm.bioAr ?? ''}
            onChange={(e) => setTForm({ ...tForm, bioAr: e.target.value })}
          />
        </Field>
        <Field id="teacher-bio-en" label={ar ? 'نبذة بالإنجليزية (اختياري)' : 'Bio in English (optional)'} dir="ltr" className="!mb-0">
          <input
            id="teacher-bio-en"
            dir="ltr"
            className={textInputClassName(false)}
            value={tForm.bioEn ?? ''}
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
        {teachers.map((te) => (
          <TaxonomyItemRow
            key={te.id}
            name={ar ? te.nameAr : te.nameEn}
            slug={te.slug}
            courseCount={te._count?.courses ?? 0}
            active={te.active}
            isEditing={editTeacherId === te.id}
            draft={editTeacher}
            withBio
            busy={busy}
            inUseReason={{
              ar: t.teacherInUseReason,
              en: 'Cannot delete a teacher assigned to courses. Deactivate the teacher instead.',
            }}
            ar={ar}
            t={t}
            onDraftChange={setEditTeacher}
            onSave={() =>
              void run(async () => {
                await patchAdminTeacher(te.id, {
                  slug: editTeacher.slug.trim().toLowerCase(),
                  nameAr: editTeacher.nameAr.trim(),
                  nameEn: editTeacher.nameEn.trim(),
                  bioAr: (editTeacher.bioAr ?? '').trim() || null,
                  bioEn: (editTeacher.bioEn ?? '').trim() || null,
                });
                setEditTeacherId(null);
              })
            }
            onCancel={() => setEditTeacherId(null)}
            onStartEdit={() => {
              setEditTeacherId(te.id);
              setEditTeacher({
                slug: te.slug,
                nameAr: te.nameAr,
                nameEn: te.nameEn,
                bioAr: te.bioAr ?? '',
                bioEn: te.bioEn ?? '',
              });
            }}
            onToggleActive={() => void run(() => patchAdminTeacher(te.id, { active: !te.active }).then(() => undefined))}
            onDelete={() => void run(() => deleteAdminTeacher(te.id).then(() => undefined))}
          />
        ))}
      </ul>
    </Card>
  );
}
