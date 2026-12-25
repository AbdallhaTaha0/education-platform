import type { FormEvent } from 'react';
import { useLang } from '../../../../i18n';
import { Button } from '../../../../components/ui/Button';
import { Card } from '../../../../components/ui/Card';
import { Field, textInputClassName } from '../../../../components/ui/Field';
import { IconBook, IconPlus } from '../../../../components/ui/Icons';
import { createAdminSubject, deleteAdminSubject, patchAdminSubject } from '../../api/client';
import type { AdminSubject } from '../../types/models';
import { TaxonomyItemRow, type TaxonomyItemDraft } from './TaxonomyItemRow';

export const EMPTY_SUB: TaxonomyItemDraft = { slug: '', nameAr: '', nameEn: '' };

interface SubjectsPanelProps {
  subjects: AdminSubject[];
  busy: boolean;
  subForm: TaxonomyItemDraft;
  setSubForm: (next: TaxonomyItemDraft) => void;
  editSubId: string | null;
  setEditSubId: (id: string | null) => void;
  editSub: TaxonomyItemDraft;
  setEditSub: (next: TaxonomyItemDraft) => void;
  run: (action: () => Promise<void>) => Promise<void>;
}

export function SubjectsPanel({
  subjects,
  busy,
  subForm,
  setSubForm,
  editSubId,
  setEditSubId,
  editSub,
  setEditSub,
  run,
}: SubjectsPanelProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  function addSubject(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await createAdminSubject({
        slug: subForm.slug.trim().toLowerCase(),
        nameAr: subForm.nameAr.trim(),
        nameEn: subForm.nameEn.trim(),
      });
      setSubForm(EMPTY_SUB);
    });
  }

  return (
    <Card className="space-y-5 rounded-2xl border-admin-border/70 bg-surface !p-5 sm:!p-6">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
        <IconBook size={18} className="text-admin" />
        <span>{t.manageSubjects}</span>
      </h2>
      <form onSubmit={addSubject} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
        {subjects.map((s) => (
          <TaxonomyItemRow
            key={s.id}
            name={ar ? s.nameAr : s.nameEn}
            slug={s.slug}
            courseCount={s._count?.courses ?? 0}
            active={s.active}
            isEditing={editSubId === s.id}
            draft={editSub}
            busy={busy}
            inUseReason={{
              ar: t.subjectInUseReason,
              en: 'Cannot delete a subject assigned to courses. Deactivate it instead.',
            }}
            ar={ar}
            t={t}
            onDraftChange={setEditSub}
            onSave={() =>
              void run(async () => {
                await patchAdminSubject(s.id, {
                  slug: editSub.slug.trim().toLowerCase(),
                  nameAr: editSub.nameAr.trim(),
                  nameEn: editSub.nameEn.trim(),
                });
                setEditSubId(null);
              })
            }
            onCancel={() => setEditSubId(null)}
            onStartEdit={() => {
              setEditSubId(s.id);
              setEditSub({ slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn });
            }}
            onToggleActive={() => void run(() => patchAdminSubject(s.id, { active: !s.active }).then(() => undefined))}
            onDelete={() => void run(() => deleteAdminSubject(s.id).then(() => undefined))}
          />
        ))}
      </ul>
    </Card>
  );
}
