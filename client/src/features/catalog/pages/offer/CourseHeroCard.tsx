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

  return (
    <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
      {course.coverUrl ? (
        <div className="relative mb-5 overflow-hidden rounded-xl">
          <CourseCover path={course.coverUrl} title={title} priority />
          {course.academic?.grade ? (
            <div className="pointer-events-none absolute start-3 top-3">
              <GradeBadge
                grade={course.academic.grade}
                term={course.academic.term}
                lang={lang}
                overlay
                size="md"
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="space-y-3.5">
        {hasMeta ? (
          <div className="flex flex-wrap items-center gap-2">
            {course.academic?.grade ? (
              <GradeBadge
                grade={course.academic.grade}
                term={!course.coverUrl ? course.academic.term : null}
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
            {course.teacher ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-semibold text-ink">
                <IconUser size={13} className="text-muted" />
                <span>{ar ? course.teacher.nameAr : course.teacher.nameEn}</span>
              </span>
            ) : null}
            {kindOrMonth ? (
              <span className="inline-flex items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold text-muted">
                {kindOrMonth}
              </span>
            ) : null}
            {course.academic?.academicYear ? (
              <span className="inline-flex items-center rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold tabular-nums text-muted">
                {course.academic.academicYear}
              </span>
            ) : null}
          </div>
        ) : null}
        <h1 className="text-balance text-2xl font-extrabold leading-tight text-ink sm:text-3xl">
          {title}
        </h1>
        <p className="max-w-[65ch] text-pretty text-base leading-relaxed text-muted">
          {ar ? course.descriptionAr : course.descriptionEn}
        </p>
        {course.teacher && (ar ? course.teacher.bioAr : course.teacher.bioEn) ? (
          <details
            open
            className="group mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted max-lg:[&:not([open])_p]:hidden"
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
