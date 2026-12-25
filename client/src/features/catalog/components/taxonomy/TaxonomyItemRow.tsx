import { Button } from '../../../../components/ui/Button';
import { StatusBadge } from '../../../../components/ui/Badge';
import { textInputClassName } from '../../../../components/ui/Field';
import { IconCheck, IconEdit, IconTrash } from '../../../../components/ui/Icons';
import type { Strings } from '../../../../i18n';

export interface TaxonomyItemDraft {
  slug: string;
  nameAr: string;
  nameEn: string;
  bioAr?: string;
  bioEn?: string;
}

interface TaxonomyItemRowProps {
  name: string;
  slug: string;
  courseCount: number;
  active: boolean;
  isEditing: boolean;
  draft: TaxonomyItemDraft;
  withBio?: boolean;
  busy: boolean;
  inUseReason: { ar: string; en: string };
  ar: boolean;
  t: Strings;
  onDraftChange: (draft: TaxonomyItemDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  onStartEdit: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}

export function TaxonomyItemRow({
  name,
  slug,
  courseCount,
  active,
  isEditing,
  draft,
  withBio = false,
  busy,
  inUseReason,
  ar,
  t,
  onDraftChange,
  onSave,
  onCancel,
  onStartEdit,
  onToggleActive,
  onDelete,
}: TaxonomyItemRowProps): JSX.Element {
  const inUse = courseCount > 0;

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-field/70 p-3.5">
      {isEditing ? (
        <div
          className={
            withBio ? 'grid w-full gap-2 sm:grid-cols-3' : 'flex w-full flex-wrap items-end gap-2'
          }
        >
          <input
            aria-label={ar ? 'الرابط المختصر (Slug)' : t.fieldSlug}
            dir="ltr"
            className={textInputClassName(false)}
            value={draft.slug}
            onChange={(e) => onDraftChange({ ...draft, slug: e.target.value })}
          />
          <input
            aria-label={ar ? 'الاسم بالعربية' : 'Arabic name'}
            className={textInputClassName(false)}
            value={draft.nameAr}
            onChange={(e) => onDraftChange({ ...draft, nameAr: e.target.value })}
          />
          <input
            aria-label={ar ? 'الاسم بالإنجليزية' : 'English name'}
            dir="ltr"
            className={textInputClassName(false)}
            value={draft.nameEn}
            onChange={(e) => onDraftChange({ ...draft, nameEn: e.target.value })}
          />
          {withBio ? (
            <>
              <input
                aria-label={ar ? 'نبذة بالعربية' : 'Arabic bio'}
                className={textInputClassName(false)}
                value={draft.bioAr ?? ''}
                onChange={(e) => onDraftChange({ ...draft, bioAr: e.target.value })}
              />
              <input
                aria-label={ar ? 'نبذة بالإنجليزية' : 'English bio'}
                dir="ltr"
                className={textInputClassName(false)}
                value={draft.bioEn ?? ''}
                onChange={(e) => onDraftChange({ ...draft, bioEn: e.target.value })}
              />
            </>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="admin" size="sm" disabled={busy} onClick={onSave}>
              <IconCheck size={15} />
              <span>{t.submitSave}</span>
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
              {t.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-ink">{name}</p>
              <StatusBadge
                text={active ? (ar ? 'نشط' : 'Active') : ar ? 'معطّل' : 'Inactive'}
                tone={active ? 'success' : 'info'}
              />
            </div>
            <p className="font-mono text-xs tabular-nums text-muted" dir="ltr">
              {slug} • {courseCount} {ar ? 'كورس' : 'courses'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onStartEdit}>
              <IconEdit size={15} />
              <span>{t.actionEdit}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={onToggleActive}
            >
              {active ? (ar ? 'تعطيل' : 'Deactivate') : ar ? 'تفعيل' : 'Activate'}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="ms-1"
              disabled={busy || inUse}
              disabledReason={inUse ? inUseReason : undefined}
              onClick={onDelete}
            >
              <IconTrash size={15} />
              <span>{ar ? 'حذف' : 'Delete'}</span>
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
