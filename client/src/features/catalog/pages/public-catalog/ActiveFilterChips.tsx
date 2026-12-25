import { Button } from '../../../../components/ui/Button';
import { FayqSelect } from '../../../../components/ui/FayqSelect';
import { IconClose } from '../../../../components/ui/Icons';
import { gradeLabel } from '../../../academic/model';
import type { PublicSubject, PublicTeacher } from '../../types/models';
import type { Lang } from '../../../../i18n';
import type { CatalogSortOption } from './useCatalogFilters';

interface ActiveFilterChipsProps {
  filteredCount: number;
  totalCount: number;
  sortBy: CatalogSortOption;
  onSortChange: (value: CatalogSortOption) => void;
  hasActiveFilters: boolean;
  onClearAll: () => void;
  subjects: PublicSubject[];
  teachers: PublicTeacher[];
  grade: string;
  subjectId: string;
  teacherId: string;
  term: string;
  year: string;
  kind: string;
  query: string;
  onClearGrade: () => void;
  onClearSubject: () => void;
  onClearTeacher: () => void;
  onClearTerm: () => void;
  onClearYear: () => void;
  onClearKind: () => void;
  onClearQuery: () => void;
  lang: Lang;
}

function kindLabel(value: string, lang: Lang): string {
  if (value === 'MONTHLY_EXPLANATION') return lang === 'ar' ? 'شرح شهري' : 'Monthly course';
  if (value === 'REVISION') return lang === 'ar' ? 'مراجعات' : 'Revision';
  return value;
}

export function ActiveFilterChips({
  filteredCount,
  totalCount,
  sortBy,
  onSortChange,
  hasActiveFilters,
  onClearAll,
  subjects,
  teachers,
  grade,
  subjectId,
  teacherId,
  term,
  year,
  kind,
  query,
  onClearGrade,
  onClearSubject,
  onClearTeacher,
  onClearTerm,
  onClearYear,
  onClearKind,
  onClearQuery,
  lang,
}: ActiveFilterChipsProps): JSX.Element {
  const ar = lang === 'ar';
  const chips: Array<{ key: string; label: string; ariaLabel: string; onRemove: () => void }> = [];

  if (grade) {
    const label = gradeLabel(grade, lang);
    chips.push({
      key: 'grade',
      label,
      ariaLabel: ar ? `إزالة تصفية ${label}` : `Remove ${label} filter`,
      onRemove: onClearGrade,
    });
  }
  if (subjectId) {
    const s = subjects.find((item) => item.id === subjectId);
    const label = s ? (ar ? s.nameAr : s.nameEn) : subjectId;
    chips.push({
      key: 'subject',
      label,
      ariaLabel: ar ? `إزالة تصفية ${label}` : `Remove ${label} filter`,
      onRemove: onClearSubject,
    });
  }
  if (teacherId) {
    const te = teachers.find((item) => item.id === teacherId);
    const label = te ? (ar ? te.nameAr : te.nameEn) : teacherId;
    chips.push({
      key: 'teacher',
      label,
      ariaLabel: ar ? `إزالة تصفية ${label}` : `Remove ${label} filter`,
      onRemove: onClearTeacher,
    });
  }
  if (term) {
    const label = ar ? `الترم ${term}` : `Term ${term}`;
    chips.push({
      key: 'term',
      label,
      ariaLabel: ar ? `إزالة تصفية ${label}` : `Remove ${label} filter`,
      onRemove: onClearTerm,
    });
  }
  if (year) {
    chips.push({
      key: 'year',
      label: year,
      ariaLabel: ar ? `إزالة تصفية ${year}` : `Remove ${year} filter`,
      onRemove: onClearYear,
    });
  }
  if (kind) {
    const label = kindLabel(kind, lang);
    chips.push({
      key: 'kind',
      label,
      ariaLabel: ar ? `إزالة تصفية ${label}` : `Remove ${label} filter`,
      onRemove: onClearKind,
    });
  }
  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    chips.push({
      key: 'query',
      label: `“${trimmedQuery}”`,
      ariaLabel: ar
        ? `إزالة البحث عن ${trimmedQuery}`
        : `Remove ${trimmedQuery} search filter`,
      onRemove: onClearQuery,
    });
  }

  return (
    <div className="my-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="tabular-nums text-sm font-semibold text-muted">
          {ar
            ? `${filteredCount} من ${totalCount} كورس`
            : `${filteredCount} of ${totalCount} courses`}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <FayqSelect
            id="catalog-sort"
            ariaLabel={ar ? 'ترتيب الكورسات' : 'Sort courses'}
            size="sm"
            className="min-w-[165px]"
            value={sortBy}
            onChange={(v) => onSortChange(v as CatalogSortOption)}
            options={[
              { value: 'newest', label: ar ? 'الأحدث' : 'Newest' },
              { value: 'title', label: ar ? 'الاسم' : 'Title' },
              { value: 'price_asc', label: ar ? 'السعر: الأقل أولاً' : 'Price: low to high' },
            ]}
          />
          {hasActiveFilters ? (
            <Button variant="secondary" size="sm" onClick={onClearAll}>
              <IconClose size={15} />
              <span>{ar ? 'مسح البحث والتصفية' : 'Clear search and filters'}</span>
            </Button>
          ) : null}
        </div>
      </div>
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              aria-label={chip.ariaLabel}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
            >
              <span>{chip.label}</span>
              <IconClose size={12} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
