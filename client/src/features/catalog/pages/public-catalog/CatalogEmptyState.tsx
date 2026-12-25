import { Button } from '../../../../components/ui/Button';
import { IconClose } from '../../../../components/ui/Icons';
import { EmptyState } from '../../../../components/ui/Notice';
import { findClosestCourseSuggestion } from '../../searchSuggestions';
import type { PublicCourse, PublicSubject } from '../../types/models';
import type { Lang, Strings } from '../../../../i18n';

interface CatalogEmptyStateProps {
  compact: boolean;
  compactGrade: string;
  hasActiveFilters: boolean;
  query: string;
  courses: PublicCourse[];
  subjects: PublicSubject[];
  subjectId: string;
  teacherId: string;
  onCompactGradeChange?: (grade: string) => void;
  onSetQuery: (q: string) => void;
  onSelectSubject: (id: string) => void;
  onClearTeacher: () => void;
  onClearAll: () => void;
  onReload: () => void;
  lang: Lang;
  t: Strings;
}

export function CatalogEmptyState({
  compact,
  compactGrade,
  hasActiveFilters,
  query,
  courses,
  subjects,
  subjectId,
  teacherId,
  onCompactGradeChange,
  onSetQuery,
  onSelectSubject,
  onClearTeacher,
  onClearAll,
  onReload,
  lang,
  t,
}: CatalogEmptyStateProps): JSX.Element {
  const ar = lang === 'ar';
  const trimmedQuery = query.trim();
  const suggestion =
    !compact && trimmedQuery
      ? findClosestCourseSuggestion(trimmedQuery, [
          ...courses.map((c) => (ar ? c.titleAr : c.titleEn)),
          ...subjects.map((s) => (ar ? s.nameAr : s.nameEn)),
        ])
      : null;
  const quickSubjects = !compact ? subjects.slice(0, 4) : [];

  const text =
    compact && compactGrade
      ? ar
        ? 'لا توجد دورات متاحة لهذا الصف حاليًا. يمكنك عرض جميع الدورات.'
        : 'No courses are available for this grade yet. You can view all courses.'
      : compact
        ? t.catalogEmpty
        : hasActiveFilters
          ? ar
            ? 'لا توجد دورات مطابقة لبحثك. غيّر كلمات البحث أو أعد تعيين عوامل التصفية.'
            : 'No matching courses. Change your search or clear the filters.'
          : ar
            ? 'لا توجد دورات مطابقة أو منشورة حاليًا. يمكنك إعادة تعيين التصفية أو تحديث القائمة.'
            : 'No matching or published courses are available right now. Clear any filters or refresh the catalog.';

  return (
    <div className="mt-6 space-y-4">
      <EmptyState
        text={text}
        action={
          suggestion ? (
            <Button
              variant="primary"
              size="sm"
              data-testid="catalog-did-you-mean"
              onClick={() => onSetQuery(suggestion)}
            >
              {ar ? `هل تقصد «${suggestion}»؟` : `Did you mean "${suggestion}"?`}
            </Button>
          ) : compact && (compactGrade || subjectId || teacherId) && onCompactGradeChange ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onCompactGradeChange('');
                onSelectSubject('');
                onClearTeacher();
              }}
            >
              {ar ? 'عرض جميع الدورات' : 'Show all courses'}
            </Button>
          ) : !compact ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {hasActiveFilters ? (
                <Button variant="primary" size="sm" onClick={onClearAll}>
                  <IconClose size={15} />
                  <span>{ar ? 'مسح البحث والتصفية' : 'Clear search and filters'}</span>
                </Button>
              ) : null}
              <Button variant={hasActiveFilters ? 'secondary' : 'primary'} size="sm" onClick={onReload}>
                <span>{ar ? 'تحديث القائمة' : 'Refresh courses'}</span>
              </Button>
            </div>
          ) : undefined
        }
      />
      {!compact && quickSubjects.length > 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-xs font-semibold text-muted">
            {ar ? 'تصفح حسب المادة:' : 'Popular subjects:'}
          </span>
          {quickSubjects.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                onSetQuery('');
                onSelectSubject(s.id);
              }}
              className="inline-flex min-h-[36px] cursor-pointer items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-bold text-ink transition-colors hover:border-primary-strong hover:bg-interactive"
            >
              {ar ? s.nameAr : s.nameEn}
            </button>
          ))}
        </div>
      ) : null}
      {!compact && suggestion && hasActiveFilters ? (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" onClick={onClearAll}>
            <IconClose size={15} />
            <span>{ar ? 'إعادة ضبط التصفية' : 'Reset filters'}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
