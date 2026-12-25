import { Card } from '../../../../components/ui/Card';
import { IconBook, IconUser } from '../../../../components/ui/Icons';
import { GradeBadge } from '../../../academic/GradeBadge';
import { localizeTeachingMonth } from '../../../academic/model';
import { CourseCover } from '../../components/CourseCover';
import type { PublicCourse } from '../../types/models';
import type { Lang, Strings } from '../../../../i18n';

interface CourseHeroCardProps {
  course: PublicCourse;
  title: string;
  lang: Lang;
  t: Strings;
  owned: boolean;
  studentSchoolYear: string | null;
}

export function CourseHeroCard({
  course,
  title,
  lang,
  t,
  owned,
  studentSchoolYear,
}: CourseHeroCardProps): JSX.Element {
  const ar = lang === 'ar';
  const kindOrMonth =
    course.academic?.courseKind === 'REVISION'
      ? ar
        ? 'مراجعة'
        : 'Revision'
      : localizeTeachingMonth(course.academic?.teachingMonth, lang);

  const hasMeta =
    course.academic?.grade ||
    course.subject ||
    course.teacher ||
    kindOrMonth ||
    course.academic?.academicYear;

  const academicYear = course.academic?.academicYear ?? null;
  const firstYear = academicYear?.match(/\b(\d{4})\b/)?.[1] ?? null;
  const cleanedKindOrMonth =
    kindOrMonth && firstYear ? kindOrMonth.replace(new RegExp(`\\s*${firstYear}\\b`), '').trim() : kindOrMonth;

  const secondaryMeta = [
    course.teacher ? (ar ? course.teacher.nameAr : course.teacher.nameEn) : null,
    cleanedKindOrMonth,
    academicYear ? (ar ? `العام ${academicYear}` : `AY ${academicYear}`) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card className="rounded-2xl border-border bg-surface !p-4 text-start sm:!p-6">
      {course.coverUrl ? (
        <div className="mb-3.5 overflow-hidden rounded-xl sm:mb-4">
          <CourseCover
            path={course.coverUrl}
            title={title}
            priority
            className="h-[185px] sm:h-[250px] lg:h-[290px]"
          />
        </div>
      ) : null}
      <div className="space-y-2.5 sm:space-y-3">
        <h1 className="text-balance text-2xl font-extrabold leading-tight text-ink sm:text-3xl">
          {title}
        </h1>
        {hasMeta ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {course.academic?.grade ? (
              <GradeBadge
                grade={course.academic.grade}
                term={course.academic.term}
                lang={lang}
                studentSchoolYear={studentSchoolYear}
                fullLabel
                showMismatchTag={!owned}
                size="md"
              />
            ) : null}
            {course.subject ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-strong/30 bg-selected px-3 py-1 text-xs font-bold text-primary-strong">
                <IconBook size={13} />
                <span>{ar ? course.subject.nameAr : course.subject.nameEn}</span>
              </span>
            ) : null}
            {secondaryMeta ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-muted">
                {course.teacher ? <IconUser size={13} className="shrink-0 text-muted" /> : null}
                <span>{secondaryMeta}</span>
              </span>
            ) : null}
          </div>
        ) : null}
        <p className="max-w-[65ch] text-pretty text-base leading-relaxed text-muted">
          {ar ? course.descriptionAr : course.descriptionEn}
        </p>
        {course.teacher && (ar ? course.teacher.bioAr : course.teacher.bioEn) ? (
          <details
            open
            className="group mt-3 border-t border-border pt-3 text-sm leading-relaxed text-muted max-lg:[&:not([open])_p]:hidden"
          >
            <summary className="mb-1 flex min-h-[36px] cursor-pointer list-none items-center gap-1.5 font-bold text-ink">
              <IconUser size={15} className="text-primary-strong" />
              <span>{t.teacherBio}</span>
            </summary>
            <p className="m-0 pt-1">{ar ? course.teacher.bioAr : course.teacher.bioEn}</p>
          </details>
        ) : null}
      </div>
    </Card>
  );
}
