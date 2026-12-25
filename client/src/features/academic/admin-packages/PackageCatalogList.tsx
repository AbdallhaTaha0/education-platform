import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Badge';
import { IconClock, IconEdit } from '../../../components/ui/Icons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import type { Lang } from '../../../i18n';
import { formatMoney } from '../../../utils/format';
import type { AdminPackage } from '../api';
import { displayDeadline, gradeLabel, localizeTeachingMonth, termLabel } from '../model';

interface PackageCatalogListProps {
  rows: AdminPackage[];
  lang: Lang;
  busy: boolean;
  onEdit: (pkg: AdminPackage) => void;
  onArchive: (pkg: AdminPackage) => void;
  onDelete: (pkg: AdminPackage) => void;
}

export function PackageCatalogList({
  rows,
  lang,
  busy,
  onEdit,
  onArchive,
  onDelete,
}: PackageCatalogListProps): JSX.Element {
  const ar = lang === 'ar';

  return (
    <PaginatedCollection
      as="ul"
      id="admin-packages"
      disabled={busy}
      className="mt-6 grid gap-4 md:grid-cols-2"
    >
      {rows.map((p) => {
        const slots = [...(p.slots ?? [])].sort((a, b) => a.position - b.position);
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
                    <StatusBadge tone="warning">
                      {ar ? 'نطاق مختلط (قديم)' : 'Mixed scope (legacy)'}
                    </StatusBadge>
                  ) : null}
                  <StatusBadge
                    tone={p.status === 'PUBLISHED' ? 'success' : isArchived ? 'neutral' : 'warning'}
                    dot={p.status === 'PUBLISHED'}
                  >
                    {p.status === 'PUBLISHED'
                      ? ar ? 'منشورة' : 'Published'
                      : isArchived
                        ? ar ? 'مؤرشفة' : 'Archived'
                        : ar ? 'مسودة' : 'Draft'}
                  </StatusBadge>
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
                    <span dir="ltr">{formatMoney(p.pricePiastres, ar)}</span>
                  </span>
                  {(p.existingPurchaseCount ?? 0) > 0 ? (
                    <span className="inline-flex rounded-full border border-border-strong bg-elevated px-2 py-0.5 text-[11px] font-bold text-ink/80">
                      {ar ? `${p.existingPurchaseCount} عملية بيع` : `${p.existingPurchaseCount} sold`}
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
                        localizeTeachingMonth(slot.teachingMonth, lang) ?? slot.teachingMonth;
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
                                  ? ar ? 'يدوي (MANUAL)' : 'MANUAL'
                                  : ar ? 'تلقائي (AUTO)' : 'AUTO'}
                              </span>
                            </div>
                          </div>
                          <p
                            className={`text-xs ${
                              isBound ? 'font-semibold text-success-fg' : 'font-medium text-muted'
                            }`}
                          >
                            {isBound && slot.course
                              ? ar ? slot.course.titleAr : slot.course.titleEn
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
                    {ar ? 'مؤرشفة (للقراءة فقط)' : 'Archived (read-only)'}
                  </span>
                ) : (
                  <Button
                    variant={isDraft ? 'admin' : 'secondary'}
                    size="sm"
                    onClick={() => onEdit(p)}
                    disabled={busy}
                  >
                    <IconEdit size={15} />
                    <span>
                      {isDraft ? (ar ? 'تعديل ونشر' : 'Edit & publish') : ar ? 'تعديل' : 'Edit'}
                    </span>
                  </Button>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {!isArchived ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="!border-error-fg/40 !text-error-fg hover:!bg-error-bg"
                      onClick={() => onArchive(p)}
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
                      onClick={() => onDelete(p)}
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
  );
}
