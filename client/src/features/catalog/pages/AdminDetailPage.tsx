import { useEffect, useState } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import {
  IconArrowStart,
  IconCheck,
  IconClock,
  IconCourses,
  IconEdit,
  IconLock,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { useAdminCourse } from '../hooks/useAdminCourse';
import { patchAdminCourse, syncCourseMedia } from '../api/client';
import { CourseForm, type CourseFormValues } from './CourseForm';
import { PlanEditor } from './PlanEditor';
import { CourseContentWorkspace } from './CourseContentWorkspace';
import { AdminCourseTabs } from '../components/AdminCourseTabs';
import { LifecycleControls } from './LifecycleControls';
import { ArchiveControls } from './ArchiveControls';
import { DeletionPanel } from './DeletionPanel';
import { businessState } from '../../../components/ui/AdminNavigation';
import { useConfirmNavigation } from '../../../components/ui/UnsavedChanges';
import { SectionTabs, SectionPanel, type SectionTab } from '../../../components/ui/SectionTabs';
import { lessonAdditionBlockCode, structuralBlockCode } from '../editability';
import { AdminCourseStudentsPanel } from '../../parent-reports/components/AdminCourseStudentsPanel';
import { adminCourseDeepLinkFromHash } from '../../../routes';

const courseTabs: SectionTab[] = [
  {
    id: 'outline',
    ar: 'الأقسام والدروس',
    en: 'Sections & lessons',
    descriptionAr:
      'اختار القسم والدرس عشان ترفع الفيديو أو تعدّل الاسم. إضافة الأقسام والدروس وترتيبهم ليها أدوات لوحدها.',
    descriptionEn:
      'Choose a section and lesson to edit its video or title. Adding and ordering content has separate controls.',
  },
  {
    id: 'students',
    ar: 'طلاب الكورس وتقارير أولياء الأمور',
    en: 'Students & parent reports',
    descriptionAr:
      'تابع طلاب الكورس ده وعدد مشاهداتهم، واعمل تقرير مؤقت لولي الأمر وافتحه في واتساب بضغطة زر.',
    descriptionEn:
      'Browse this course roster and tracking view counts, then generate a temporary parent report and open a WhatsApp chat. Generation happens only when you press the button.',
  },
  {
    id: 'assessments',
    ar: 'الاختبارات والواجبات',
    en: 'Assessments',
    descriptionAr:
      'اختار القسم والدرس عشان تجهّز الاختبارات والواجبات وتراجع حلول الطلاب بسهولة.',
    descriptionEn:
      'Choose the section and lesson, then manage quizzes, assignments and submissions in a dedicated area.',
  },
  {
    id: 'materials',
    ar: 'ملفات الدروس',
    en: 'Lesson files',
    descriptionAr: 'اختار الدرس عشان ترفع ملفاته المرفقة أو تمسحها. الملفات متاحة للمشتركين بس.',
    descriptionEn:
      'Choose a lesson to upload or remove files. Files are available only to entitled students.',
  },
  {
    id: 'details',
    ar: 'تعديل بيانات الكورس',
    en: 'Edit course details',
    descriptionAr: 'عدّل اسم الكورس ووصفه والصف والمادة والمدرس بالعربي والإنجليزي، وبعدين احفظ.',
    descriptionEn:
      'Edit bilingual titles, descriptions and academic classification, then save the course details.',
  },
  {
    id: 'access',
    ar: 'الأسعار ومدة الاشتراك',
    en: 'Prices & subscription access',
    descriptionAr: 'أضف أو عدّل عروض السعر ومدة الاشتراك. كل عرض ليه زر حفظ لوحده.',
    descriptionEn:
      'Add or edit price offers and access duration/deadline. Save each offer using its own form.',
  },
  {
    id: 'publish',
    ar: 'النشر والأرشفة والحذف',
    en: 'Publish, archive & delete',
    descriptionAr:
      'راجع قائمة جاهزية النشر. الأرشفة تقدر ترجع فيها في أي وقت، أما الحذف النهائي بيمسح الكورس نهائيًا بعد التأكيد.',
    descriptionEn:
      'Review publication readiness. Archiving can be reversed; permanent deletion removes content through the required confirmation.',
  },
];

function DetailStatusBadge({ status, ar }: { status: string; ar: boolean }): JSX.Element {
  const text = businessState(status, ar);
  if (status === 'PUBLISHED') return <StatusBadge tone="success" text={text} />;
  if (status === 'PROCESSING') return <StatusBadge tone="pending" text={text} />;
  if (status === 'READY') return <StatusBadge tone="info" text={text} />;
  if (status === 'FAILED' || status === 'DELETION_FAILED') return <StatusBadge tone="error" text={text} />;
  if (status === 'ARCHIVED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-bold text-muted sm:text-sm">
        <IconLock size={14} />
        <span>{text}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-admin-border bg-admin-selected px-3 py-1 text-xs font-bold text-admin sm:text-sm">
      <IconEdit size={14} />
      <span>{text}</span>
    </span>
  );
}

export function AdminDetailPage({ courseId }: { courseId: string }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { loading, course, error, reload } = useAdminCourse(courseId);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deepLink, setDeepLink] = useState(() => adminCourseDeepLinkFromHash());
  const [workspace, setWorkspace] = useState(() => {
    const requested = deepLink.tab;
    return requested && courseTabs.some((tab) => tab.id === requested) ? requested : 'outline';
  });
  useEffect(() => {
    const onHash = () => {
      const next = adminCourseDeepLinkFromHash();
      setDeepLink(next);
      if (next.tab && courseTabs.some((tab) => tab.id === next.tab)) {
        setWorkspace(next.tab);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const confirmLeave = useConfirmNavigation();

  if (loading) {
    return (
      <Container>
        <Loading text={t.loading} />
      </Container>
    );
  }
  if (error !== null && course === null) {
    return (
      <main id="main" className="py-6 text-start md:py-8">
        <Container>
          <div className="space-y-4">
            <a
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-admin no-underline hover:underline"
              href="#/admin/catalog"
            >
              <IconArrowStart size={16} />
              <span>{ar ? 'العودة إلى الكتالوج' : 'Back to catalog'}</span>
            </a>
            <Notice kind="error">{localizeCode(t, error)}</Notice>
            <div>
              <Button variant="secondary" size="sm" onClick={() => void reload()}>
                {t.retryLabel}
              </Button>
            </div>
          </div>
        </Container>
      </main>
    );
  }
  if (course === null) {
    return (
      <main id="main" className="py-6 text-start md:py-8">
        <Container>
          <div className="space-y-4">
            <a
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-admin no-underline hover:underline"
              href="#/admin/catalog"
            >
              <IconArrowStart size={16} />
              <span>{ar ? 'العودة إلى الكتالوج' : 'Back to catalog'}</span>
            </a>
            <Notice kind="info">{t.empty}</Notice>
          </div>
        </Container>
      </main>
    );
  }

  const structuralBlock = structuralBlockCode(course);
  const structuralReason = structuralBlock ? localizeCode(t, structuralBlock) : undefined;
  const additionBlock = lessonAdditionBlockCode(course);
  const additionReason = additionBlock ? localizeCode(t, additionBlock) : undefined;

  async function saveCourse(values: CourseFormValues): Promise<boolean> {
    setSaving(true);
    setSaveError(null);
    try {
      await patchAdminCourse(courseId, values);
      await reload();
      return true;
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function syncAll(): Promise<void> {
    await syncCourseMedia(courseId);
    await reload();
  }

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
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <AdminCourseTabs
            current={course.revisionOwnerId ?? courseId}
            currentTitle={{ ar: course.titleAr, en: course.titleEn }}
          />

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

          <SectionTabs
            compactMobile
            tabs={courseTabs}
            value={workspace}
            prefix="course-workspace"
            label={ar ? 'أقسام إدارة الكورس' : 'Course workspace'}
            disabled={saving}
            onChange={(id) => {
              if (workspace === id) return true;
              void confirmLeave().then((ok) => {
                if (!ok) return;
                setWorkspace(id);
                setSaveError(null);
              });
              return false;
            }}
          />
          {courseTabs.map((tab) => (
            <SectionPanel
              key={tab.id}
              tab={tab}
              prefix="course-workspace"
              active={workspace === tab.id}
            >
              {workspace === tab.id ? (
                <>
                  {workspace === 'details' ? (
                    <CourseForm
                      busy={saving || !!course.workingCopyId}
                      key={course.id}
                      initial={{
                        slug: course.slug,
                        titleAr: course.titleAr,
                        titleEn: course.titleEn,
                        descriptionAr: course.descriptionAr,
                        descriptionEn: course.descriptionEn,
                        subjectId: course.subjectId ?? null,
                        teacherId: course.teacherId ?? null,
                        coverPath: course.coverId
                          ? `/admin/catalog/courses/${course.id}/cover?v=${course.coverId}`
                          : null,
                        academic: course.grade
                          ? {
                              grade: course.grade,
                              academicYear: course.academicYear ?? null,
                              term: course.term ?? null,
                              courseKind: course.courseKind ?? null,
                              teachingMonth: course.teachingMonth ?? null,
                            }
                          : null,
                      }}
                      onSubmit={saveCourse}
                    />
                  ) : null}

                  {workspace === 'publish' ? (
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
                            <span
                              className={`text-xs font-bold ${
                                ok ? 'text-success-fg' : 'text-pending-fg'
                              }`}
                            >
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
                      <LifecycleControls
                        courseId={courseId}
                        status={course.status}
                        onChanged={reload}
                      />
                      <ArchiveControls
                        courseId={courseId}
                        archived={course.status === 'ARCHIVED'}
                        onChanged={reload}
                      />
                      <DeletionPanel
                        kind="courses"
                        targetId={course.id}
                        entityName={ar ? course.titleAr : course.titleEn}
                        expectedConfirmation={course.slug}
                        onChanged={reload}
                      />
                    </>
                  ) : null}

                  {workspace === 'access' ? (
                    <fieldset disabled={!!course.workingCopyId}>
                      <PlanEditor courseId={courseId} plans={course.plans} onChanged={reload} />
                    </fieldset>
                  ) : null}
                  {workspace === 'outline' ? (
                    <>
                      {structuralReason ? <Notice kind="info">{structuralReason}</Notice> : null}
                      <CourseContentWorkspace
                        key={courseId}
                        course={course}
                        mode="video"
                        onChanged={reload}
                        blockedReason={structuralReason}
                        additionBlockedReason={additionReason}
                      />
                    </>
                  ) : null}
                  {workspace === 'assessments' ? (
                    <CourseContentWorkspace
                      key={courseId}
                      course={course}
                      mode="assessments"
                      onChanged={reload}
                      blockedReason={structuralReason}
                      additionBlockedReason={additionReason}
                      initialSectionId={deepLink.sectionId ?? undefined}
                      initialLessonId={deepLink.lessonId ?? undefined}
                      initialAssessmentId={deepLink.assessmentId ?? undefined}
                      initialSubmissionId={deepLink.submissionId ?? undefined}
                    />
                  ) : null}
                  {workspace === 'materials' ? (
                    <CourseContentWorkspace
                      key={courseId}
                      course={course}
                      mode="materials"
                      onChanged={reload}
                      blockedReason={
                        course.workingCopyId
                          ? ar
                            ? 'افتح مسودة التعديل عشان تدير الملفات؛ النسخة المنشورة بتفضل محفوظة.'
                            : 'Open the working draft to manage files; the published version is retained.'
                          : course.status === 'ARCHIVED' || course.deletionRequestedAt
                            ? ar
                              ? 'تعديل الملفات موقوف والكورس مؤرشف أو بيتحذف.'
                              : 'File changes are unavailable while archived or deleting.'
                            : undefined
                      }
                    />
                  ) : null}
                  {workspace === 'students' ? (
                    course.revisionOwnerId ? (
                      <Notice kind="info">
                        {ar
                          ? 'الطلاب والاشتراكات وتقارير أولياء الأمور تابعة للنسخة المنشورة؛ افتحها من هنا أو من الشريط فوق.'
                          : 'Students, memberships and parent reports belong to the published version; open it from the switcher above.'}{' '}
                        <a className="font-bold underline" href={`#/admin/courses/${course.revisionOwnerId}`}>
                          {ar ? 'فتح النسخة المنشورة' : 'Open published version'}
                        </a>
                      </Notice>
                    ) : (
                      <AdminCourseStudentsPanel key={courseId} courseId={courseId} />
                    )
                  ) : null}
                </>
              ) : null}
            </SectionPanel>
          ))}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="hidden"
              aria-hidden="true"
              onClick={() => void syncAll()}
              data-testid="sync-all"
            />
          </div>
        </Container>
      </section>
    </main>
  );
}
