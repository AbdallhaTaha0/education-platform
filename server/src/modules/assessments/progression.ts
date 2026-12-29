import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { ApiError } from '../identity/errors.js';
import { codingIdeEnabled, availableWithoutIde } from './availability.js';

export async function lessonLocks(db: PrismaClient, studentId: string, courseId: string): Promise<Map<string, string[]>> {
  const sections = await db.courseSection.findMany({
    where: { courseId },
    orderBy: { position: 'asc' },
    include: {
      lessons: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          assessments: { where: { status: 'PUBLISHED', required: true }, select: { id: true, version: true } },
        },
      },
    },
  });
  const lessons = sections.flatMap((s) => s.lessons);
  const requirements = lessons.flatMap((l) => l.assessments);
  if (requirements.length === 0) {
    return new Map(lessons.map((l) => [l.id, []]));
  }
  const [passed, pendingReview, preserved] = await Promise.all([
    db.assessmentPass.findMany({ where: { studentId, assessment: { lesson: { section: { courseId } } } }, select: { assessmentId: true } }),
    db.assessmentSubmission.findMany({ where: { studentId, state: 'PENDING_REVIEW', assessment: { lesson: { section: { courseId } } } }, select: { assessmentId: true } }),
    db.preservedLessonUnlock.findMany({ where: { studentId, lesson: { section: { courseId } } }, select: { lessonId: true } }),
  ]);
  const enabled = codingIdeEnabled();
  const reqVersionById = new Map(requirements.map((a) => [a.id, a.version]));
  const rawVersions =
    !enabled && requirements.length
      ? (
          await Promise.all(
            chunkForIn([...reqVersionById.keys()], 2).map((idChunk) =>
              db.assessmentVersion.findMany({
                where: { assessmentId: { in: idChunk } },
                select: { assessmentId: true, version: true, content: true },
              }),
            ),
          )
        ).flat()
      : [];
  const versions = rawVersions.filter(
    (v) => v.version === undefined || reqVersionById.get(v.assessmentId) === v.version,
  );
  const available = new Set(versions.filter((v) => availableWithoutIde(v.content)).map((v) => v.assessmentId));
  // Submitting a solution (PENDING_REVIEW) provisionally unlocks subsequent lessons
  // until an admin reviews it; if the admin later rejects it, state becomes INCORRECT and locks resume.
  const earned = new Set([
    ...passed.map((p) => p.assessmentId),
    ...pendingReview.map((s) => s.assessmentId),
  ]);
  const existing = new Set(preserved.map((p) => p.lessonId));
  // Requirements before the furthest pre-rollout reached lesson must not
  // retroactively trap a returning learner's future progression.
  const furthest = lessons.reduce((index, l, i) => existing.has(l.id) ? i : index, -1);
  const pending: string[] = []; const locks = new Map<string, string[]>();
  lessons.forEach((l, i) => {
    locks.set(l.id, existing.has(l.id) ? [] : [...pending]);
    if (i >= furthest) pending.push(...l.assessments.filter((a) => !earned.has(a.id) && (enabled || available.has(a.id))).map((a) => a.id));
  });
  return locks;
}
export async function assertLessonUnlocked(db: PrismaClient, studentId: string, courseId: string, lessonId: string): Promise<void> {
  // Prefix-scoped check: avoids loading later sections/lessons and skips
  // assessment version JSON parsing on every 5s video heartbeat when no
  // earlier required assessments block this lesson.
  const target = await db.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, position: true, section: { select: { courseId: true, position: true } } },
  });
  if (!target || target.section.courseId !== courseId) {
    throw new ApiError(404, 'LESSON_NOT_FOUND', 'Lesson not found.');
  }
  const targetPreserved = await db.preservedLessonUnlock.findUnique({
    where: { studentId_lessonId: { studentId, lessonId } },
    select: { lessonId: true },
  });
  if (targetPreserved) return;

  const priorLessons = await db.lesson.findMany({
    where: {
      OR: [
        { section: { courseId, position: { lt: target.section.position } } },
        { section: { courseId, position: target.section.position }, position: { lt: target.position } },
      ],
    },
    select: {
      id: true,
      position: true,
      section: { select: { position: true } },
    },
  });
  const orderedLessons = priorLessons
    .filter(
      (l) =>
        l.section.position < target.section.position ||
        (l.section.position === target.section.position && l.position < target.position),
    )
    .sort((a, b) => a.section.position - b.section.position || a.position - b.position);

  if (orderedLessons.length === 0) return;

  // Query required assessments in D1-safe chunks (<=80 params) instead of Prisma's
  // nested relation select, which blows past D1's 100-variable limit on >98-lesson courses.
  // Fall back to pre-populated mock `l.assessments` when unit-test stubs omit `db.assessment`.
  const assessmentsByLesson = new Map<string, Array<{ id: string; version: number }>>();
  if (typeof db.assessment?.findMany === 'function') {
    const priorLessonIds = orderedLessons.map((l) => l.id);
    const assessmentRows = (
      await Promise.all(
        chunkForIn(priorLessonIds, 4).map((idChunk) =>
          db.assessment.findMany({
            where: { lessonId: { in: idChunk }, status: 'PUBLISHED', required: true },
            select: { id: true, version: true, lessonId: true },
          }),
        ),
      )
    ).flat();
    for (const a of assessmentRows) {
      const arr = assessmentsByLesson.get(a.lessonId) ?? [];
      arr.push({ id: a.id, version: a.version });
      assessmentsByLesson.set(a.lessonId, arr);
    }
  } else {
    for (const l of orderedLessons) {
      const embedded = (l as unknown as { assessments?: Array<{ id: string; version: number }> }).assessments;
      if (Array.isArray(embedded)) assessmentsByLesson.set(l.id, embedded);
    }
  }
  const ordered = orderedLessons.map((l) => ({
    ...l,
    assessments: assessmentsByLesson.get(l.id) ?? [],
  }));

  const requirements = ordered.flatMap((l) => l.assessments);
  if (requirements.length === 0) return;

  // Check if a preserved unlock exists at or after any prior lesson (must also
  // check later lessons in course because furthest preserved unlock unblocks
  // everything before it).
  const reqIds = [...new Set(requirements.map((a) => a.id))];
  const reqChunks = chunkForIn(reqIds, 3);
  const [passed, pendingReview, preserved] = await Promise.all([
    Promise.all(
      reqChunks.map((idChunk) =>
        db.assessmentPass.findMany({
          where: { studentId, assessmentId: { in: idChunk } },
          select: { assessmentId: true },
        }),
      ),
    ).then((pages) => pages.flat()),
    Promise.all(
      reqChunks.map((idChunk) =>
        db.assessmentSubmission.findMany({
          where: { studentId, state: 'PENDING_REVIEW', assessmentId: { in: idChunk } },
          select: { assessmentId: true },
        }),
      ),
    ).then((pages) => pages.flat()),
    db.preservedLessonUnlock.findMany({
      where: { studentId, lesson: { section: { courseId } } },
      select: { lesson: { select: { position: true, section: { select: { position: true } } } } },
    }),
  ]);

  const earned = new Set([...passed.map((p) => p.assessmentId), ...pendingReview.map((s) => s.assessmentId)]);
  // Find the furthest preserved (sectionPos, lessonPos); any required assessment strictly before it is waived.
  let maxPreservedSec = -1;
  let maxPreservedPos = -1;
  for (const p of preserved) {
    const sp = p.lesson.section.position;
    const lp = p.lesson.position;
    if (sp > maxPreservedSec || (sp === maxPreservedSec && lp > maxPreservedPos)) {
      maxPreservedSec = sp;
      maxPreservedPos = lp;
    }
  }
  const unearned = ordered
    .filter(
      (l) =>
        maxPreservedSec < 0 ||
        l.section.position > maxPreservedSec ||
        (l.section.position === maxPreservedSec && l.position >= maxPreservedPos),
    )
    .flatMap((l) => l.assessments)
    .filter((a) => !earned.has(a.id));

  if (unearned.length === 0) return;
  if (codingIdeEnabled()) {
    throw new ApiError(403, 'ASSESSMENTS_REQUIRED', 'Pass the required assessments before continuing.');
  }
  const versionById = new Map(unearned.map((a) => [a.id, a.version]));
  const rawVersions = (
    await Promise.all(
      chunkForIn([...versionById.keys()], 2).map((idChunk) =>
        db.assessmentVersion.findMany({
          where: { assessmentId: { in: idChunk } },
          select: { assessmentId: true, version: true, content: true },
        }),
      ),
    )
  ).flat();
  const blocking = rawVersions.some(
    (v) => versionById.get(v.assessmentId) === v.version && availableWithoutIde(v.content),
  );
  if (blocking) {
    throw new ApiError(403, 'ASSESSMENTS_REQUIRED', 'Pass the required assessments before continuing.');
  }
}
