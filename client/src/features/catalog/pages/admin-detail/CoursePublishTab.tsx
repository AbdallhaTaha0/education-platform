import { IconCheck, IconClock } from '../../../../components/ui/Icons';
import { LifecycleControls } from '../LifecycleControls';
import { ArchiveControls } from '../ArchiveControls';
import { DeletionPanel } from '../DeletionPanel';
import type { AdminCourseDetail } from '../../types/models';

interface CoursePublishTabProps {
  courseId: string;
  course: AdminCourseDetail;
  ar: boolean;
  onChanged: () => Promise<void>;
}

export function CoursePublishTab({
  courseId,
  course,
  ar,
  onChanged,
}: CoursePublishTabProps): JSX.Element {
  const readinessItems: Array<[boolean, string]> = [
    [
      !!(
        course.titleAr.trim() &&
        course.titleEn.trim() &&
        course.descriptionAr.trim() &&
        course.descriptionEn.trim()
      ),
      ar ? 'العنوان والوصف بالعربي والإنجليزي' : 'Titles and descriptions in both languages',
    ],
    [
      course.plans.length > 0,
      ar ? 'عرض سعر واشتراك واحد على الأقل' : 'At least one price/access offer',
    ],
    [
      course.sections.length > 0 && course.sections.some((s) => s.lessons.length > 0),
      ar ? 'قسم واحد ودرس واحد على الأقل' : 'Sections and lessons',
    ],
    [
      course.sections.every(
        (s) =>
          s.titleAr.trim() &&
          s.titleEn.trim() &&
          s.lessons.every((l) => l.titleAr.trim() && l.titleEn.trim()),
      ),
      ar ? 'أسماء الأقسام والدروس بالعربي والإنجليزي' : 'Bilingual section and lesson names',
    ],
    [
      course.sections.some((s) => s.lessons.length > 0) &&
        course.sections.every((s) =>
          s.lessons.every((l) => l.media?.status === 'READY' && l.media.assetId),
        ),
      ar ? 'كل الفيديوهات جاهزة للمشاهدة' : 'Every video ready for playback',
    ],
  ];

  return (
    <>
      <h2 className="text-xl font-extrabold text-ink">
        {ar ? 'جاهزية النشر' : 'Publication readiness'}
      </h2>
      <ul className="my-4 space-y-2.5" data-testid="course-readiness">
        {readinessItems.map(([ok, label], i) => (
          <li
            key={i}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
              ok
                ? 'border-success-fg/40 bg-success-bg/50 text-ink'
                : 'border-border bg-field/60 text-ink'
            }`}
          >
            <span className="flex items-center gap-2 font-semibold">
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                  ok
                    ? 'border-success-fg/60 bg-success-bg text-success-fg'
                    : 'border-pending-fg/60 bg-pending-bg text-pending-fg'
                }`}
                aria-hidden="true"
              >
                {ok ? <IconCheck size={14} /> : <IconClock size={14} />}
              </span>
              <span>{label}</span>
            </span>
            <span className={`text-xs font-bold ${ok ? 'text-success-fg' : 'text-pending-fg'}`}>
              {ok
                ? ar
                  ? 'مكتمل'
                  : 'Complete'
                : ar
                  ? 'لسه ناقص'
                  : 'Needs attention'}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        {ar
          ? 'القائمة دي بتوضح اللي لسه ناقص قبل النشر؛ والخادم بيتأكد من كل الشروط في كل خطوة.'
          : 'This checklist explains what needs attention. The server verifies every transition.'}
      </p>
      <LifecycleControls courseId={courseId} status={course.status} onChanged={onChanged} />
      <ArchiveControls
        courseId={courseId}
        archived={course.status === 'ARCHIVED'}
        onChanged={onChanged}
      />
      <DeletionPanel
        kind="courses"
        targetId={course.id}
        entityName={ar ? course.titleAr : course.titleEn}
        expectedConfirmation={course.slug}
        onChanged={onChanged}
      />
    </>
  );
}
