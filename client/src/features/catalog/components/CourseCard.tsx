import { publicHref } from '../../../seo/paths';
import { Card } from '../../../components/ui/Card';
import { IconArrowEnd, IconCheck, IconPlay, IconUser } from '../../../components/ui/Icons';
import { gradeLabel, localizeTeachingMonth } from '../../academic/model';
import type { Lang } from '../../../i18n';
import type { PublicCourse } from '../types/models';
import { CourseCover } from './CourseCover';
import { PriceDisplay } from './PriceDisplay';

export function CourseCard({
  course,
  lang,
  compact = false,
  owned = false,
}: {
  course: PublicCourse;
  lang: Lang;
  compact?: boolean;
  owned?: boolean;
}): JSX.Element {
  const title = lang === 'ar' ? course.titleAr : course.titleEn;
  const description = lang === 'ar' ? course.descriptionAr : course.descriptionEn;
  const subjectName = course.subject ? (lang === 'ar' ? course.subject.nameAr : course.subject.nameEn) : null;
  const teacherName = course.teacher ? (lang === 'ar' ? course.teacher.nameAr : course.teacher.nameEn) : null;
  const kindOrMonth =
    course.academic?.courseKind === 'REVISION'
      ? lang === 'ar'
        ? 'مراجعة'
        : 'Revision'
      : localizeTeachingMonth(course.academic?.teachingMonth, lang);

  return (
    <article className="h-full">
      <Card className="group relative flex h-full flex-col gap-3 overflow-hidden rounded-2xl border-border bg-surface !p-3.5 text-start transition-[border-color,transform] duration-200 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:border-primary-strong/60">
        <div className="relative overflow-hidden rounded-xl">
          <CourseCover path={course.coverUrl} title={title} subtitle={subjectName} />
          {owned ? (
            <span className="pointer-events-none absolute end-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg border border-success-fg/40 bg-success-bg/95 px-2.5 py-1 text-xs font-extrabold text-success-fg shadow-rest backdrop-blur-md">
              <IconCheck size={13} />
              <span>{lang === 'ar' ? 'مشترك' : 'Owned'}</span>
            </span>
          ) : null}
          {course.academic?.grade ? (
            <span className="pointer-events-none absolute start-2.5 top-2.5 hidden items-center gap-1.5 rounded-lg border border-border-strong bg-canvas/95 px-2.5 py-1 text-xs font-bold tabular-nums text-ink shadow-rest backdrop-blur-md sm:inline-flex">
              {gradeLabel(course.academic.grade, lang)}
              {course.academic.term ? ` · ${lang === 'ar' ? 'ترم' : 'Term'} ${course.academic.term}` : ''}
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col gap-2.5 px-1 pt-0.5">
          {[course.academic?.grade ? gradeLabel(course.academic.grade, lang) : null, subjectName, teacherName, kindOrMonth]
            .filter(Boolean)
            .length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-muted tabular-nums sm:hidden">
              {[course.academic?.grade ? gradeLabel(course.academic.grade, lang) : null, subjectName, teacherName, kindOrMonth]
                .filter(Boolean)
                .map((item, idx) => (
                  <span key={`${item}-${idx}`} className="inline-flex items-center gap-1.5">
                    {idx > 0 ? <span aria-hidden="true">·</span> : null}
                    <span>{item}</span>
                  </span>
                ))}
            </div>
          ) : null}
          {subjectName || teacherName || kindOrMonth ? (
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              {subjectName ? (
                <span className="inline-flex items-center rounded-full border border-primary-strong/30 bg-selected px-2.5 py-0.5 text-xs font-bold text-primary-strong">
                  {subjectName}
                </span>
              ) : null}
              {teacherName ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs font-semibold text-ink">
                  <IconUser size={12} className="text-muted" />
                  <span>{teacherName}</span>
                </span>
              ) : null}
              {kindOrMonth ? (
                <span className="inline-flex items-center rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted">
                  {kindOrMonth}
                </span>
              ) : null}
            </div>
          ) : null}
          <h3 className="m-0 text-balance text-base font-extrabold leading-snug text-ink sm:text-lg">{title}</h3>
          <p className="text-pretty text-sm leading-relaxed text-muted">{description}</p>
          <div className="mt-auto flex flex-col items-stretch gap-3 border-t border-border pt-3 tabular-nums">
            {owned ? (
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-success-fg">
                <IconCheck size={14} />
                <span>{lang === 'ar' ? 'اشتراكك نشط' : 'Active access'}</span>
              </p>
            ) : course.plans[0] !== undefined ? (
              <PriceDisplay
                current={course.plans[0].currentPricePiastres}
                previous={course.plans[0].previousPricePiastres}
                durationDays={course.plans[0].durationDays}
                accessMode={course.plans[0].accessMode}
                accessEndsAt={course.plans[0].accessEndsAt}
              />
            ) : null}
            {owned ? (
              <a
                href={`#/learn/${encodeURIComponent(course.slug)}`}
                aria-label={(lang === 'ar' ? 'افتح الكورس: ' : 'Open course: ') + title}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline transition-[background-color,transform] duration-150 hover:bg-primary-hover active:bg-primary-pressed active:scale-[0.97] sm:px-5"
              >
                <IconPlay size={15} />
                <span>{lang === 'ar' ? 'افتح الكورس' : 'Open course'}</span>
              </a>
            ) : (
              <a
                href={publicHref(`#/courses/${encodeURIComponent(course.slug)}`, lang)}
                aria-label={(lang === 'ar' ? 'تفاصيل الكورس: ' : 'View offer: ') + title}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline transition-[background-color,transform] duration-150 hover:bg-primary-hover active:bg-primary-pressed active:scale-[0.97] sm:px-5"
              >
                <span>
                  {compact
                    ? lang === 'ar'
                      ? 'تفاصيل الكورس'
                      : 'Course details'
                    : lang === 'ar'
                      ? 'عرض التفاصيل'
                      : 'View offer'}
                </span>
                <IconArrowEnd size={16} />
              </a>
            )}
          </div>
        </div>
      </Card>
    </article>
  );
}
