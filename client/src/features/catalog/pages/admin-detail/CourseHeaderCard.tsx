import { localizeCode, type Strings } from '../../../../i18n';
import { Card } from '../../../../components/ui/Card';
import { IconCourses } from '../../../../components/ui/Icons';
import { Notice } from '../../../../components/ui/Notice';
import type { AdminCourseDetail } from '../../types/models';
import { DetailStatusBadge } from './courseTabs';

interface CourseHeaderCardProps {
  course: AdminCourseDetail;
  error: string | null;
  saveError: string | null;
  ar: boolean;
  t: Strings;
}

export function CourseHeaderCard({
  course,
  error,
  saveError,
  ar,
  t,
}: CourseHeaderCardProps): JSX.Element {
  return (
    <>
      <Card tone="admin" className="mt-4 rounded-2xl !p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconCourses size={20} />
            </span>
            <div>
              <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">
                {ar ? course.titleAr : course.titleEn}
              </h1>
              <p className="mt-1 font-mono text-xs text-muted sm:text-sm" dir="ltr">
                {course.slug}
              </p>
            </div>
          </div>
          <DetailStatusBadge status={course.status} ar={ar} />
        </div>
      </Card>

      {error !== null ? (
        <div className="mt-4">
          <Notice kind="error">{localizeCode(t, error)}</Notice>
        </div>
      ) : null}
      {course.revisionOwnerId ? (
        <div className="mt-4">
          <Notice kind="info">
            {ar
              ? 'إنت دلوقتي بتعدّل على مسودة مستقلة. النسخة المنشورة بتفضل متاحة للطلاب زي ما هي لحد ما تنشر المسودة دي.'
              : 'You are editing a separate draft. Students keep the published version until you publish this draft.'}{' '}
            <a className="font-bold underline" href={`#/admin/courses/${course.revisionOwnerId}`}>
              {ar ? 'النسخة المنشورة' : 'Published version'}
            </a>
          </Notice>
        </div>
      ) : course.workingCopyId ? (
        <div className="mt-4">
          <Notice kind="info">
            {ar
              ? 'دي النسخة المنشورة حاليًا. لو عايز تعدّل، كمّل في المسودة.'
              : 'This is the published version. Continue editing in its draft.'}{' '}
            <a className="font-bold underline" href={`#/admin/courses/${course.workingCopyId}`}>
              {ar ? 'فتح المسودة' : 'Open draft'}
            </a>
          </Notice>
        </div>
      ) : null}
      {saveError !== null ? (
        <div className="mt-4">
          <Notice kind="error">{localizeCode(t, saveError)}</Notice>
        </div>
      ) : null}
      {course.deletionRequestedAt !== null ? (
        <div className="mt-4">
          <Notice kind="pending">{t.deleteProgress}</Notice>
        </div>
      ) : null}
    </>
  );
}
