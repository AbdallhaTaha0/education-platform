import { randomUUID } from 'node:crypto';
import { Prisma, type Course } from '@prisma/client';
import { chunkForCreateMany, chunkForIn } from '../../../infra/d1-chunk.js';
import { ApiError } from '../../identity/errors.js';
import type { TxClient } from '../types.js';
import { audit } from '../audit.js';

const details = (c: Course) => ({
  titleAr: c.titleAr,
  titleEn: c.titleEn,
  descriptionAr: c.descriptionAr,
  descriptionEn: c.descriptionEn,
  coverId: c.coverId,
  grade: c.grade,
  academicYear: c.academicYear,
  term: c.term,
  courseKind: c.courseKind,
  teachingMonth: c.teachingMonth,
  subjectId: c.subjectId,
  teacherId: c.teacherId,
});
const json = (v: Prisma.JsonValue) => v as Prisma.InputJsonValue;

/** Called under the canonical course lock. A working copy never owns inherited video objects. */
export async function createWorkingCopy(tx: TxClient, actor: string, live: Course) {
  if (live.status !== 'PUBLISHED' || live.revisionOwnerId || live.historical) {
    throw new ApiError(409, 'INVALID_TRANSITION', 'Only a published course can create an editing draft.');
  }
  if (live.workingCopyId) return tx.course.findUniqueOrThrow({ where: { id: live.workingCopyId } });
  const draft = await tx.course.create({ data: { ...details(live), slug: `draft-${randomUUID()}`, requestedSlug: live.slug, revisionOwnerId: live.id } });
  const sections = await tx.courseSection.findMany({ where: { courseId: live.id }, include: { lessons: { include: { media: true, assessments: { include: { versions: true } } } } } });
  const sectionRows: Array<{ id: string; courseId: string; originId: string; titleAr: string; titleEn: string; position: number }> = [];
  const lessonRows: Array<{ id: string; sectionId: string; originId: string; inheritedMediaId: string | null; titleAr: string; titleEn: string; position: number }> = [];
  const assessmentRows: Array<{ id: string; lessonId: string; originId: string; kind: typeof sections[number]['lessons'][number]['assessments'][number]['kind']; status: typeof sections[number]['lessons'][number]['assessments'][number]['status']; required: boolean; draftRequired: boolean | null; version: number; content: Prisma.InputJsonValue }> = [];
  const versionRows: Array<{ assessmentId: string; version: number; content: Prisma.InputJsonValue }> = [];
  for (const s of sections) {
    const sectionId = randomUUID();
    sectionRows.push({ id: sectionId, courseId: draft.id, originId: s.id, titleAr: s.titleAr, titleEn: s.titleEn, position: s.position });
    for (const l of s.lessons) {
      const lessonId = randomUUID();
      lessonRows.push({ id: lessonId, sectionId, originId: l.id, inheritedMediaId: l.media?.id ?? null, titleAr: l.titleAr, titleEn: l.titleEn, position: l.position });
      for (const a of l.assessments) {
        const assessmentId = randomUUID();
        assessmentRows.push({ id: assessmentId, lessonId, originId: a.id, kind: a.kind, status: a.status, required: a.required, draftRequired: a.draftRequired, version: a.version, content: json(a.content) });
        for (const v of a.versions) {
          versionRows.push({ assessmentId, version: v.version, content: json(v.content) });
        }
      }
    }
  }
  for (const chunk of chunkForCreateMany(sectionRows, 6)) await tx.courseSection.createMany({ data: chunk });
  for (const chunk of chunkForCreateMany(lessonRows, 7)) await tx.lesson.createMany({ data: chunk });
  for (const chunk of chunkForCreateMany(assessmentRows, 9)) await tx.assessment.createMany({ data: chunk });
  for (const chunk of chunkForCreateMany(versionRows, 4)) await tx.assessmentVersion.createMany({ data: chunk });
  const plans = await tx.subscriptionPlan.findMany({ where: { courseId: live.id } });
  const planRows = plans.map(p => ({ courseId: draft.id, originId: p.id, currentPricePiastres: p.currentPricePiastres, previousPricePiastres: p.previousPricePiastres, durationDays: p.durationDays, accessMode: p.accessMode, accessEndsAt: p.accessEndsAt }));
  for (const chunk of chunkForCreateMany(planRows, 9)) await tx.subscriptionPlan.createMany({ data: chunk });
  await tx.course.update({ where: { id: live.id }, data: { workingCopyId: draft.id } });
  await audit(tx, { actorUserId: actor, action: 'COURSE_DRAFT_CREATED', entityType: 'Course', entityId: live.id, metadata: { draftId: draft.id } });
  return draft;
}

export async function effectiveHierarchy(tx: TxClient, courseId: string) {
  const course = await tx.course.findUniqueOrThrow({ where: { id: courseId }, include: { subject: true, teacher: true, plans: { orderBy: { createdAt: 'asc' } }, sections: { orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' }, include: { media: true } } } } } });
  const ids = course.sections.flatMap(s => s.lessons.flatMap(l => l.inheritedMediaId ? [l.inheritedMediaId] : []));
  const inherited: Awaited<ReturnType<typeof tx.mediaMapping.findMany>> = [];
  for (const idChunk of chunkForIn(ids, 2)) {
    const rows = await tx.mediaMapping.findMany({ where: { id: { in: idChunk }, retiredAt: null } });
    inherited.push(...rows);
  }
  const byId = new Map(inherited.map(m => [m.id, m]));
  return { ...course, slug: course.requestedSlug ?? course.slug, sections: course.sections.map(s => ({ ...s, lessons: s.lessons.map(l => ({ ...l, media: l.media ?? (l.inheritedMediaId ? byId.get(l.inheritedMediaId) ?? null : null) })) })) };
}

/** Preserve stable public IDs and learning records; retain removed rows privately until course deletion. */
export async function publishWorkingCopy(tx: TxClient, actor: string, draft: Course) {
  const live = await tx.course.findUniqueOrThrow({ where: { id: draft.revisionOwnerId! } });
  if (live.workingCopyId !== draft.id || live.status !== 'PUBLISHED' || live.deletionRequestedAt) throw new ApiError(409, 'INVALID_TRANSITION', 'The published course changed; restore it before publishing the draft.');
  const targetSlug = draft.requestedSlug ?? live.slug;
  if (targetSlug !== live.slug) {
    const slugConflict = await tx.course.findFirst({ where: { slug: targetSlug, id: { not: live.id } }, select: { id: true } });
    if (slugConflict) throw new ApiError(409, 'SLUG_TAKEN', 'This course slug is already in use.');
  }
  const sections = await tx.courseSection.findMany({ where: { courseId: draft.id }, orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' }, include: { media: true, assessments: { include: { versions: true } } } } } });
  const oldSections = await tx.courseSection.findMany({ where: { courseId: live.id }, include: { lessons: true } });
  const plans = await tx.subscriptionPlan.findMany({ where: { courseId: draft.id } });
  // Pre-validate all origins and preload live rows in bulk before any destructive write (D1 has no rollback).
  const oldSectionIds = new Set(oldSections.map(o => o.id));
  const oldLessonIds = new Set(oldSections.flatMap(o => o.lessons.map(l => l.id)));
  const originAssessmentIds = sections.flatMap(s => s.lessons.flatMap(l => l.assessments.flatMap(a => a.originId ? [a.originId] : [])));
  const originLessonIds = sections.flatMap(s => s.lessons.flatMap(l => l.originId ? [l.originId] : []));
  const originAssessments: Awaited<ReturnType<typeof tx.assessment.findMany>> = [];
  for (const idChunk of chunkForIn(originAssessmentIds, 2)) {
    const rows = await tx.assessment.findMany({ where: { id: { in: idChunk } } });
    originAssessments.push(...rows);
  }
  const originVersions: Awaited<ReturnType<typeof tx.assessmentVersion.findMany>> = [];
  for (const idChunk of chunkForIn(originAssessmentIds, 2)) {
    const rows = await tx.assessmentVersion.findMany({ where: { assessmentId: { in: idChunk } } });
    originVersions.push(...rows);
  }
  const originMedia: Awaited<ReturnType<typeof tx.mediaMapping.findMany>> = [];
  for (const idChunk of chunkForIn(originLessonIds, 2)) {
    const rows = await tx.mediaMapping.findMany({ where: { lessonId: { in: idChunk } } });
    originMedia.push(...rows);
  }
  const livePlans = await tx.subscriptionPlan.findMany({ where: { courseId: live.id }, select: { id: true } });
  const originAssessmentById = new Map(originAssessments.map(a => [a.id, a]));
  const originVersionByKey = new Map(originVersions.map(v => [`${v.assessmentId}:${v.version}`, v]));
  const originMediaByLessonId = new Map(originMedia.map(m => [m.lessonId, m]));
  const livePlanIds = new Set(livePlans.map(p => p.id));

  for (const s of sections) {
    if (s.originId && !oldSectionIds.has(s.originId)) throw new ApiError(409, 'INVALID_TRANSITION', 'Draft section origin is invalid.');
    for (const l of s.lessons) {
      const lessonId = l.originId ?? l.id;
      if (l.originId && !oldLessonIds.has(l.originId)) throw new ApiError(409, 'INVALID_TRANSITION', 'Draft lesson origin is invalid.');
      for (const a of l.assessments) {
        if (!a.originId) continue;
        const old = originAssessmentById.get(a.originId);
        if (!old || old.lessonId !== lessonId) throw new ApiError(409, 'INVALID_TRANSITION', 'Draft assessment origin is invalid.');
        if (a.status === 'PUBLISHED' && !a.versions.some(v => v.version === a.version)) {
          throw new ApiError(409, 'TESTS_NOT_READY', 'Publish assessment tests before publishing the course.');
        }
      }
    }
  }
  for (const p of plans) {
    if (p.originId && !livePlanIds.has(p.originId)) {
      throw new ApiError(409, 'INVALID_TRANSITION', 'Draft plan origin is invalid.');
    }
  }
  // Bulk staging shift preserves position > 0 constraints without N+1 loops.
  await tx.$executeRaw(Prisma.sql`UPDATE "CourseSection" SET position = position + 1000000 WHERE "courseId" = ${live.id}`);
  await tx.$executeRaw(Prisma.sql`UPDATE "Lesson" SET position = position + 1000000 WHERE "sectionId" IN (SELECT id FROM "CourseSection" WHERE "courseId" = ${live.id})`);
  const retained = await tx.courseSection.create({ data: { courseId: draft.id, titleAr: 'سجل المحتوى السابق', titleEn: 'Previous content history', position: sections.length + 1000000 } });
  let retainedPosition = 1;
  const retire = async (mappingId: string) => {
    const holder = await tx.lesson.create({ data: { sectionId: retained.id, titleAr: 'فيديو سابق', titleEn: 'Previous video', position: retainedPosition++ } });
    await tx.mediaMapping.update({ where: { id: mappingId }, data: { lessonId: holder.id, retiredAt: new Date(), retirementNextAttempt: new Date() } });
  };
  const keptLessons = new Set<string>();
  const keptSections = new Set<string>();
  for (const s of sections) {
    const sectionId = s.originId ?? s.id;
    await tx.courseSection.update({ where: { id: sectionId }, data: { courseId: live.id, titleAr: s.titleAr, titleEn: s.titleEn, position: s.position, originId: null } });
    keptSections.add(sectionId);
    for (const l of s.lessons) {
      const lessonId = l.originId ?? l.id;
      if (l.originId) {
        const oldMedia = originMediaByLessonId.get(lessonId) ?? null;
        if (l.media && oldMedia) await retire(oldMedia.id);
        if (l.media) await tx.mediaMapping.update({ where: { id: l.media.id }, data: { lessonId } });
        await tx.lessonResource.updateMany({ where: { lessonId: l.id }, data: { lessonId } });
      }
      await tx.lesson.update({ where: { id: lessonId }, data: { sectionId, titleAr: l.titleAr, titleEn: l.titleEn, position: l.position, originId: null, inheritedMediaId: null } });
      keptLessons.add(lessonId);
      const keepAssessments = new Set<string>();
      for (const a of l.assessments) {
        if (!a.originId) { await tx.assessment.update({ where: { id: a.id }, data: { lessonId } }); keepAssessments.add(a.id); continue; }
        const old = originAssessmentById.get(a.originId)!;
        keepAssessments.add(old.id);
        let version = old.version;
        if (a.status === 'PUBLISHED') {
          const frozen = a.versions.find(v => v.version === a.version);
          const previous = originVersionByKey.get(`${old.id}:${old.version}`) ?? null;
          if (!frozen) throw new ApiError(409, 'TESTS_NOT_READY', 'Publish assessment tests before publishing the course.');
          if (JSON.stringify(frozen.content) !== JSON.stringify(previous?.content) || a.required !== old.required || old.status !== 'PUBLISHED') {
            version++;
            await tx.assessmentVersion.create({ data: { assessmentId: old.id, version, content: json(frozen.content) } });
          }
        }
        await tx.assessment.update({ where: { id: old.id }, data: { kind: a.kind, content: json(a.content), status: a.status, required: a.required, draftRequired: a.draftRequired, version } });
      }
      if (l.originId) await tx.assessment.updateMany({ where: { lessonId, id: { notIn: [...keepAssessments] } }, data: { status: 'ARCHIVED' } });
    }
  }
  const removedLessonIds: string[] = [];
  const removedSectionIds: string[] = [];
  for (const s of oldSections) {
    for (const l of s.lessons) if (!keptLessons.has(l.id)) {
      await tx.lesson.update({ where: { id: l.id }, data: { sectionId: retained.id, position: retainedPosition++ } });
      removedLessonIds.push(l.id);
    }
    if (!keptSections.has(s.id)) removedSectionIds.push(s.id);
  }
  const retireNow = new Date();
  for (const idChunk of chunkForIn(removedLessonIds, 2)) {
    await tx.mediaMapping.updateMany({ where: { lessonId: { in: idChunk } }, data: { retiredAt: retireNow, retirementNextAttempt: retireNow } });
    const removedResources = await tx.lessonResource.findMany({
      where: { lessonId: { in: idChunk } },
      select: { storageKey: true },
    });
    const keys = removedResources.map((r) => r.storageKey).filter(Boolean);
    for (const keyChunk of chunkForIn(keys, 2)) {
      await tx.materialObject.updateMany({
        where: { storageKey: { in: keyChunk }, state: { not: 'DELETED' } },
        data: { state: 'DELETE' },
      });
    }
  }
  for (const idChunk of chunkForIn(removedSectionIds, 2)) {
    await tx.courseSection.deleteMany({ where: { id: { in: idChunk } } });
  }
  const keepPlans: string[] = [];
  for (const p of plans) {
    const id = p.originId ?? p.id;
    await tx.subscriptionPlan.update({ where: { id }, data: { courseId: live.id, originId: null, currentPricePiastres: p.currentPricePiastres, previousPricePiastres: p.previousPricePiastres, durationDays: p.durationDays, accessMode: p.accessMode, accessEndsAt: p.accessEndsAt } });
    keepPlans.push(id);
  }
  await tx.subscriptionPlan.deleteMany({ where: { courseId: live.id, id: { notIn: keepPlans } } });
  // Copied rows have no student records. Keep only the historical holder hierarchy.
  await tx.courseSection.deleteMany({ where: { courseId: draft.id, id: { not: retained.id } } });
  await tx.subscriptionPlan.deleteMany({ where: { courseId: draft.id } });
  await tx.course.update({ where: { id: draft.id }, data: { historical: true, status: 'ARCHIVED', requestedSlug: null } });
  const updated = await tx.course.update({ where: { id: live.id }, data: { ...details(draft), slug: draft.requestedSlug ?? live.slug, workingCopyId: null, publishedAt: new Date() } });
  await audit(tx, { actorUserId: actor, action: 'COURSE_DRAFT_PUBLISHED', entityType: 'Course', entityId: live.id, metadata: { draftId: draft.id } });
  return updated;
}
