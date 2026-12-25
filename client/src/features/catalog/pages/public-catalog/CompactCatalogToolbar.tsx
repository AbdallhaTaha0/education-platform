import { FayqSelect } from '../../../../components/ui/FayqSelect';
import { IconClose } from '../../../../components/ui/Icons';
import { gradeLabel } from '../../../academic/model';
import type { PublicSubject, PublicTeacher } from '../../types/models';
import type { Lang, Strings } from '../../../../i18n';

interface CompactCatalogToolbarProps {
  compactGrade: string;
  onCompactGradeChange: (grade: string) => void;
  subjects: PublicSubject[];
  teachers: PublicTeacher[];
  subjectId: string;
  teacherId: string;
  onSubjectChange: (id: string) => void;
  onTeacherChange: (id: string) => void;
  lang: Lang;
  t: Strings;
}

export function CompactCatalogToolbar({
  compactGrade,
  onCompactGradeChange,
  subjects,
  teachers,
  subjectId,
  teacherId,
  onSubjectChange,
  onTeacherChange,
  lang,
  t,
}: CompactCatalogToolbarProps): JSX.Element {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3">
      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-elevated p-1"
        role="group"
        aria-label={lang === 'ar' ? 'تصفية الكورسات حسب الصف' : 'Filter courses by grade'}
      >
        {['', 'FIRST_SECONDARY', 'SECOND_SECONDARY'].map((value) => (
          <button
            key={value || 'all'}
            className="min-h-[44px] rounded-lg px-4 py-1.5 text-sm font-bold text-muted transition-colors duration-150 hover:text-ink aria-pressed:bg-primary aria-pressed:font-extrabold aria-pressed:text-primary-ink"
            type="button"
            aria-pressed={compactGrade === value}
            onClick={() => onCompactGradeChange(value)}
          >
            {value
              ? gradeLabel(value, lang)
              : lang === 'ar'
                ? 'كل الكورسات'
                : 'All courses'}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {subjects.length > 0 ? (
          <FayqSelect
            ariaLabel={t.subject}
            size="sm"
            className="min-w-[160px]"
            value={subjectId}
            onChange={onSubjectChange}
            options={[
              { value: '', label: t.allSubjects },
              ...subjects.map((s) => ({
                value: s.id,
                label: lang === 'ar' ? s.nameAr : s.nameEn,
              })),
            ]}
          />
        ) : null}
        {teachers.length > 0 ? (
          <FayqSelect
            ariaLabel={t.teacher}
            size="sm"
            className="min-w-[160px]"
            value={teacherId}
            onChange={onTeacherChange}
            options={[
              { value: '', label: t.allTeachers },
              ...teachers.map((te) => ({
                value: te.id,
                label: lang === 'ar' ? te.nameAr : te.nameEn,
              })),
            ]}
          />
        ) : null}
        {compactGrade || subjectId || teacherId ? (
          <button
            type="button"
            onClick={() => {
              onCompactGradeChange('');
              onSubjectChange('');
              onTeacherChange('');
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border-strong bg-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-primary-strong/60 hover:bg-interactive"
          >
            <IconClose size={15} />
            <span>{lang === 'ar' ? 'مسح' : 'Clear'}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
