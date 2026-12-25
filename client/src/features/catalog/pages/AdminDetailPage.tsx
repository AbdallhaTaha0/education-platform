import { useEffect, useState } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { IconArrowStart } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { useAdminCourse } from '../hooks/useAdminCourse';
import { patchAdminCourse, syncCourseMedia } from '../api/client';
import { CourseForm, type CourseFormValues } from './CourseForm';
import { PlanEditor } from './PlanEditor';
import { CourseContentWorkspace } from './CourseContentWorkspace';
import { AdminCourseTabs } from '../components/AdminCourseTabs';
import { useConfirmNavigation } from '../../../components/ui/UnsavedChanges';
import { SectionTabs, SectionPanel } from '../../../components/ui/SectionTabs';
import { lessonAdditionBlockCode, structuralBlockCode } from '../editability';
import { AdminCourseStudentsPanel } from '../../parent-reports/components/AdminCourseStudentsPanel';
import { adminCourseDeepLinkFromHash } from '../../../routes';
import { courseTabs, materialsBlockedReason } from './admin-detail/courseTabs';
import { CourseHeaderCard } from './admin-detail/CourseHeaderCard';
import { CoursePublishTab } from './admin-detail/CoursePublishTab';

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
  const confirmLeave = useConfirmNavigation();
  const [lastSectionId, setLastSectionId] = useState<string | undefined>(deepLink.sectionId ?? undefined);

  useEffect(() => {
    const onHash = () => {
      const next = adminCourseDeepLinkFromHash();
      setDeepLink(next);
      if (next.sectionId) setLastSectionId(next.sectionId);
      if (next.tab && courseTabs.some((tab) => tab.id === next.tab)) {
        setWorkspace(next.tab);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <AdminCourseTabs
            current={course.revisionOwnerId ?? courseId}
            currentTitle={{ ar: course.titleAr, en: course.titleEn }}
          />
          <CourseHeaderCard
            course={course}
            error={error}
            saveError={saveError}
            ar={ar}
            t={t}
          />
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
                    <CoursePublishTab
                      courseId={courseId}
                      course={course}
                      ar={ar}
                      onChanged={reload}
                    />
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
                        key={`${courseId}:video`}
                        course={course}
                        mode="video"
                        onChanged={reload}
                        blockedReason={structuralReason}
                        additionBlockedReason={additionReason}
                        initialSectionId={lastSectionId}
                        onSectionChange={setLastSectionId}
                      />
                    </>
                  ) : null}
                  {workspace === 'assessments' ? (
                    <CourseContentWorkspace
                      key={`${courseId}:assessments`}
                      course={course}
                      mode="assessments"
                      onChanged={reload}
                      blockedReason={structuralReason}
                      additionBlockedReason={additionReason}
                      initialSectionId={deepLink.sectionId ?? lastSectionId}
                      initialLessonId={deepLink.lessonId ?? undefined}
                      initialAssessmentId={deepLink.assessmentId ?? undefined}
                      initialSubmissionId={deepLink.submissionId ?? undefined}
                      onSectionChange={setLastSectionId}
                    />
                  ) : null}
                  {workspace === 'materials' ? (
                    <CourseContentWorkspace
                      key={`${courseId}:materials`}
                      course={course}
                      mode="materials"
                      onChanged={reload}
                      blockedReason={materialsBlockedReason(course, ar)}
                      initialSectionId={lastSectionId}
                      onSectionChange={setLastSectionId}
                    />
                  ) : null}
                  {workspace === 'students' ? (
                    course.revisionOwnerId ? (
                      <Notice kind="info">
                        {ar
                          ? 'الطلاب والاشتراكات وتقارير أولياء الأمور تابعة للنسخة المنشورة؛ افتحها من هنا أو من الشريط فوق.'
                          : 'Students, memberships and parent reports belong to the published version; open it from the switcher above.'}{' '}
                        <a
                          className="font-bold underline"
                          href={`#/admin/courses/${course.revisionOwnerId}`}
                        >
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
