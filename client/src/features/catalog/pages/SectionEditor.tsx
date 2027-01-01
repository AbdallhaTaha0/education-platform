import { useState, type FormEvent } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconPlus } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { OrderingControls } from '../components/OrderingControls';
import { createSection, patchSection, reorderSections } from '../api/client';
import type { AdminSection } from '../types/models';
import { EntityRename } from './EntityRename';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

export function SectionEditor({
  courseId,
  sections,
  onChanged,
  blockedReason,
  onCreated,
}: {
  courseId: string;
  sections: AdminSection[];
  onChanged: () => Promise<void>;
  blockedReason?: string;
  onCreated?: (sectionId: string) => void;
}): JSX.Element {
  const { t, lang } = useLang();
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useUnsavedChanges(
    !!(titleAr || titleEn),
    lang === 'ar'
      ? 'اسم القسم الجديد لسه ما اتحفظش. متأكد إنك عايز تخرج؟'
      : 'The new section name is unsaved. Leave without saving?',
  );

  async function submit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (busy || blockedReason || !e.currentTarget.reportValidity()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createSection(courseId, { titleAr, titleEn });
      setTitleAr('');
      setTitleEn('');
      await onChanged();
      onCreated?.(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, delta: -1 | 1): Promise<void> {
    if (busy || blockedReason) return;
    const ids = sections.map((s) => s.id);
    const next = index + delta;
    if (next < 0 || next >= ids.length) return;
    const reordered = [...ids];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(next, 0, moved as string);
    setError(null);
    setBusy(true);
    try {
      await reorderSections(courseId, reordered as string[]);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-4 rounded-xl border-border bg-surface !p-4 sm:!p-5">
      <h2 className="text-lg font-extrabold text-ink">{lang === 'ar' ? 'الأقسام' : 'Sections'}</h2>
      {error !== null ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}
      <PaginatedCollection as="ul" id="section-ordering" className="mt-3 space-y-2.5">
        {sections.map((s, i) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-field/60 p-3"
          >
            <span className="flex min-w-0 items-center gap-2 font-bold tabular-nums text-ink">
              <span dir="ltr" className="shrink-0 text-admin">#{s.position}</span>
              <span className="min-w-0">{lang === 'ar' ? s.titleAr : s.titleEn}</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <EntityRename
                titleAr={s.titleAr}
                titleEn={s.titleEn}
                blockedReason={blockedReason}
                onSave={async (body) => {
                  await patchSection(s.id, body);
                  await onChanged();
                }}
              />
              <OrderingControls
                onMoveUp={() => void move(i, -1)}
                onMoveDown={() => void move(i, 1)}
                upDisabled={i === 0}
                downDisabled={i === sections.length - 1}
                busy={busy}
                blockedReason={blockedReason}
              />
            </div>
          </li>
        ))}
      </PaginatedCollection>

      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="mt-4 grid grid-cols-2 gap-3 border-t border-border/70 pt-4 max-sm:grid-cols-1"
      >
        <Field id="sec-ta" label={t.fieldTitleAr} className="!mb-0">
          <input
            id="sec-ta"
            disabled={busy || !!blockedReason}
            maxLength={300}
            required
            className={textInputClassName(false)}
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
          />
        </Field>
        <Field id="sec-te" label={t.fieldTitleEn} className="!mb-0">
          <input
            id="sec-te"
            disabled={busy || !!blockedReason}
            maxLength={300}
            dir="ltr"
            required
            className={textInputClassName(false)}
            value={titleEn}
            onChange={(e) => setTitleEn(e.target.value)}
          />
        </Field>
        <div className="col-span-2 max-sm:col-span-1">
          <FormActions className="mt-1">
            <Button
              type="submit"
              variant="admin"
              disabled={busy || !!blockedReason}
              disabledReason={blockedReason}
            >
              <IconPlus size={16} />
              <span>{t.actionAddSection}</span>
            </Button>
          </FormActions>
        </div>
      </form>
    </Card>
  );
}
