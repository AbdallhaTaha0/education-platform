import { apiFetch } from '../../../auth';
import type {
  AdminCourseDetail,
  AdminCourseSummary,
  AdminSubject,
  AdminTeacher,
  DeletionOperation,
  LifecycleAction,
  PublicCourse,
  PublicPlan,
  PublicSubject,
  PublicTeacher,
} from '../types/models';

export async function fetchPublicSubjects(): Promise<PublicSubject[]> {
  const body = await apiFetch<{ data: { subjects: PublicSubject[] } }>('/catalog/subjects', {
    retryOnAuth: false,
  });
  return body.data.subjects;
}

export async function fetchPublicTeachers(): Promise<PublicTeacher[]> {
  const body = await apiFetch<{ data: { teachers: PublicTeacher[] } }>('/catalog/teachers', {
    retryOnAuth: false,
  });
  return body.data.teachers;
}

export async function fetchAdminSubjects(): Promise<AdminSubject[]> {
  const body = await apiFetch<{ data: { subjects: AdminSubject[] } }>('/admin/subjects', {
    retryOnAuth: true,
  });
  return body.data.subjects;
}

export async function createAdminSubject(input: {
  slug: string;
  nameAr: string;
  nameEn: string;
  position?: number;
  active?: boolean;
}): Promise<AdminSubject> {
  const body = await apiFetch<{ data: { subject: AdminSubject } }>('/admin/subjects', {
    method: 'POST',
    retryOnAuth: false,
    body: input,
  });
  return body.data.subject;
}

export async function patchAdminSubject(
  id: string,
  input: { slug?: string; nameAr?: string; nameEn?: string; position?: number; active?: boolean },
): Promise<AdminSubject> {
  const body = await apiFetch<{ data: { subject: AdminSubject } }>(`/admin/subjects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input,
  });
  return body.data.subject;
}

export async function deleteAdminSubject(id: string): Promise<void> {
  await apiFetch(`/admin/subjects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    retryOnAuth: false,
  });
}

export async function fetchAdminTeachers(): Promise<AdminTeacher[]> {
  const body = await apiFetch<{ data: { teachers: AdminTeacher[] } }>('/admin/teachers', {
    retryOnAuth: true,
  });
  return body.data.teachers;
}

export async function createAdminTeacher(input: {
  slug: string;
  nameAr: string;
  nameEn: string;
  bioAr?: string | null;
  bioEn?: string | null;
  position?: number;
  active?: boolean;
}): Promise<AdminTeacher> {
  const body = await apiFetch<{ data: { teacher: AdminTeacher } }>('/admin/teachers', {
    method: 'POST',
    retryOnAuth: false,
    body: input,
  });
  return body.data.teacher;
}

export async function patchAdminTeacher(
  id: string,
  input: {
    slug?: string;
    nameAr?: string;
    nameEn?: string;
    bioAr?: string | null;
    bioEn?: string | null;
    position?: number;
    active?: boolean;
  },
): Promise<AdminTeacher> {
  const body = await apiFetch<{ data: { teacher: AdminTeacher } }>(`/admin/teachers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input,
  });
  return body.data.teacher;
}

export async function deleteAdminTeacher(id: string): Promise<void> {
  await apiFetch(`/admin/teachers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    retryOnAuth: false,
  });
}

export async function fetchPublicCourses(): Promise<PublicCourse[]> {
  const body = await apiFetch<{ data: { courses: PublicCourse[] } }>('/catalog/courses', {
    retryOnAuth: false,
  });
  return body.data.courses;
}

export interface PublicPlanLookup {
  plan: PublicPlan;
  course: {
    id: string;
    slug: string;
    titleAr: string;
    titleEn: string;
    grade?: string | null;
    academicYear?: string | null;
    term?: number | null;
    subject: PublicSubject | null;
    teacher: Pick<PublicTeacher, 'id' | 'slug' | 'nameAr' | 'nameEn'> | null;
  };
}

export async function fetchPublicPlan(planId: string): Promise<PublicPlanLookup> {
  const body = await apiFetch<{ data: PublicPlanLookup }>(
    `/catalog/plans/${encodeURIComponent(planId)}`,
    {
      retryOnAuth: false,
    },
  );
  return body.data;
}

export async function fetchPublicCourse(slug: string): Promise<PublicCourse> {
  const body = await apiFetch<{ data: { course: PublicCourse } }>(
    `/catalog/courses/${encodeURIComponent(slug)}`,
    {
      retryOnAuth: false,
    },
  );
  return body.data.course;
}

export interface PublicCourseOutlineLesson {
  id: string;
  titleAr: string;
  titleEn: string;
  durationSeconds: number | null;
  isFreePreview: boolean;
  quizCount: number;
}

export interface PublicCourseOutlineSection {
  id: string;
  titleAr: string;
  titleEn: string;
  lessons: PublicCourseOutlineLesson[];
}

export interface PublicCourseOutline {
  sections: PublicCourseOutlineSection[];
}

export async function fetchPublicCourseOutline(slug: string): Promise<PublicCourseOutline> {
  const body = await apiFetch<{ data: PublicCourseOutline }>(
    `/catalog/courses/${encodeURIComponent(slug)}/outline`,
    {
      retryOnAuth: false,
    },
  );
  return body.data;
}

export async function fetchAdminCourses(): Promise<AdminCourseSummary[]> {
  const body = await apiFetch<{ data: { courses: AdminCourseSummary[] } }>(
    '/admin/catalog/courses',
    {
      retryOnAuth: true,
    },
  );
  return body.data.courses;
}

export async function createAdminCourse(input: {
  coverImage?: { filename: string; mime: string; base64: string };
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  subjectId?: string | null;
  teacherId?: string | null;
  academic?: import('../../academic/model').Academic | null;
}): Promise<void> {
  await apiFetch('/admin/catalog/courses', { method: 'POST', retryOnAuth: false, body: input });
}

export async function fetchAdminCourse(courseId: string): Promise<AdminCourseDetail> {
  const body = await apiFetch<{ data: { course: AdminCourseDetail } }>(
    `/admin/catalog/courses/${courseId}`,
    {
      retryOnAuth: true,
    },
  );
  return body.data.course;
}

export async function patchAdminCourse(
  courseId: string,
  input: {
    coverImage?: { filename: string; mime: string; base64: string };
    slug: string;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    subjectId?: string | null;
    teacherId?: string | null;
    academic?: import('../../academic/model').Academic | null;
  },
): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input,
  });
}

export async function fetchLifecycleActions(courseId: string): Promise<LifecycleAction[]> {
  const body = await apiFetch<{ data: { actions: LifecycleAction[] } }>(
    `/admin/catalog/courses/${courseId}/lifecycle-actions`,
    { retryOnAuth: true },
  );
  return body.data.actions;
}

export async function transitionCourse(courseId: string, to: string): Promise<{ id: string }> {
  const result = await apiFetch<{ data: { course: { id: string } } }>(`/admin/catalog/courses/${courseId}/transitions`, {
    method: 'POST',
    retryOnAuth: false,
    body: { to },
  });
  return result.data.course;
}

export async function removeLessonVideo(lessonId: string): Promise<void> {
  await apiFetch(`/admin/catalog/lessons/${lessonId}/media`, { method: 'DELETE', retryOnAuth: false });
}

export async function archiveCourse(courseId: string): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}/archive`, {
    method: 'POST',
    retryOnAuth: false,
    body: {},
  });
}

export async function unarchiveCourse(courseId: string): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}/unarchive`, {
    method: 'POST',
    retryOnAuth: false,
    body: {},
  });
}

export async function createPlan(
  courseId: string,
  input: {
    currentPricePiastres: number;
    previousPricePiastres: number | null;
    durationDays: number | null;
    accessMode?: string;
    accessEndsAt?: string | null;
  },
): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}/plans`, {
    method: 'POST',
    retryOnAuth: false,
    body: input as unknown as Record<string, unknown>,
  });
}

export async function patchPlan(
  planId: string,
  input: {
    currentPricePiastres: number;
    previousPricePiastres: number | null;
    durationDays: number | null;
    accessMode?: string;
    accessEndsAt?: string | null;
  },
): Promise<void> {
  await apiFetch(`/admin/catalog/plans/${planId}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input as unknown as Record<string, unknown>,
  });
}

export async function removePlan(planId: string): Promise<void> {
  await apiFetch(`/admin/catalog/plans/${planId}`, { method: 'DELETE', retryOnAuth: false });
}

export async function createSection(
  courseId: string,
  input: { titleAr: string; titleEn: string },
): Promise<{ id: string }> {
  const result = await apiFetch<{ data: { section: { id: string } } }>(`/admin/catalog/courses/${courseId}/sections`, {
    method: 'POST',
    retryOnAuth: false,
    body: input,
  });
  return result.data.section;
}

export async function patchSection(
  sectionId: string,
  input: { titleAr: string; titleEn: string },
): Promise<void> {
  await apiFetch(`/admin/catalog/sections/${sectionId}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input,
  });
}

export async function reorderSections(courseId: string, orderedIds: string[]): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}/sections/reorder`, {
    method: 'POST',
    retryOnAuth: false,
    body: { orderedIds },
  });
}

export async function createLesson(
  sectionId: string,
  input: { titleAr: string; titleEn: string },
): Promise<{ id: string }> {
  const result = await apiFetch<{ data: { lesson: { id: string } } }>(`/admin/catalog/sections/${sectionId}/lessons`, {
    method: 'POST',
    retryOnAuth: false,
    body: input,
  });
  return result.data.lesson;
}

export async function patchLesson(
  lessonId: string,
  input: { titleAr: string; titleEn: string },
): Promise<void> {
  await apiFetch(`/admin/catalog/lessons/${lessonId}`, {
    method: 'PATCH',
    retryOnAuth: false,
    body: input,
  });
}

export async function reorderLessons(sectionId: string, orderedIds: string[]): Promise<void> {
  await apiFetch(`/admin/catalog/sections/${sectionId}/lessons/reorder`, {
    method: 'POST',
    retryOnAuth: false,
    body: { orderedIds },
  });
}

export async function registerMedia(
  lessonId: string,
  input: { contentType: string; title: string },
): Promise<{ uploadUrl: string }> {
  const body = await apiFetch<{ data: { uploadUrl: string } }>(
    `/admin/catalog/lessons/${lessonId}/media`,
    {
      method: 'POST',
      retryOnAuth: true,
      body: input,
    },
  );
  return { uploadUrl: body.data.uploadUrl };
}

export async function completeMedia(
  lessonId: string,
  durationSeconds?: number | null,
): Promise<void> {
  await apiFetch(`/admin/catalog/lessons/${lessonId}/media/complete`, {
    method: 'POST',
    retryOnAuth: true,
    body:
      typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
        ? { durationSeconds: Math.round(durationSeconds) }
        : {},
  });
}

export async function syncLessonMedia(lessonId: string): Promise<string> {
  const body = await apiFetch<{ data: { mapping: { status: string } } }>(
    `/admin/catalog/lessons/${lessonId}/media/sync`,
    { method: 'POST', retryOnAuth: true, body: {} },
  );
  return body.data.mapping.status;
}

export async function syncCourseMedia(courseId: string): Promise<void> {
  await apiFetch(`/admin/catalog/courses/${courseId}/media/sync`, {
    method: 'POST',
    retryOnAuth: false,
    body: {},
  });
}

export async function requestDeletion(
  kind: 'courses' | 'sections' | 'lessons',
  id: string,
  confirmation: string,
): Promise<DeletionOperation> {
  const body = await apiFetch<{ data: { operation: DeletionOperation } }>(
    `/admin/catalog/${kind}/${id}/delete`,
    {
      method: 'POST',
      retryOnAuth: false,
      body: { confirmation },
    },
  );
  return body.data.operation;
}

export async function fetchDeletion(operationId: string): Promise<DeletionOperation> {
  const body = await apiFetch<{ data: { operation: DeletionOperation } }>(
    `/admin/catalog/deletions/${operationId}`,
    {
      retryOnAuth: true,
    },
  );
  return body.data.operation;
}

export async function retryDeletion(operationId: string): Promise<DeletionOperation> {
  const body = await apiFetch<{ data: { operation: DeletionOperation } }>(
    `/admin/catalog/deletions/${operationId}/retry`,
    { method: 'POST', retryOnAuth: false, body: {} },
  );
  return body.data.operation;
}
