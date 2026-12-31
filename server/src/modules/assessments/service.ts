import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError } from '../identity/errors.js';
import { resolveCourse } from '../learning/access/service.js';
import { assertLessonUnlocked } from './progression.js';
import { answers, content, publicContent, type Answer, type Content } from './contracts.js';
import {
  MAX_ESSAY_IMAGE_BYTES,
  essayStoragePrefix,
  isValidEssayStorageKey,
  validateEssayImage,
  validateEssayImageMeta,
} from './essay-image.js';
import { preparationHash, freezePrograms } from './program-contracts.js';
import { ensureMutable } from '../catalog/courses/service.js';
import { auditBestEffort } from '../catalog/audit.js';
import { withCourseLock } from '../catalog/courseTx.js';
import { codingIdeEnabled, requireAvailableAssessment, requireCodingIde, choiceOnly, hasEssay, gradeChoices } from './availability.js';
import { recordAssessmentReviewed, recordAssessmentSubmitted } from '../notifications/producers.js';

const json = (v: unknown): Prisma.InputJsonValue => v as Prisma.InputJsonValue;
export async function adminLesson(db: PrismaClient, lessonId: string) {
  const l = await db.lesson.findUnique({ where: { id: lessonId }, include: { section: { include: { course: true } } } });
  if (!l || l.section.course.deletionRequestedAt) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  return l;
}
export async function assessmentAccess(db: PrismaClient, studentId: string, id: string, now: number) {
  const a = await db.assessment.findUnique({ where: { id }, include: { lesson: { include: { section: true } } } });
  if (!a || a.status !== 'PUBLISHED') throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
  await resolveCourse({ prisma: db, studentId, courseRef: a.lesson.section.courseId, nowMs: now });
  const published = await db.assessmentVersion.findUniqueOrThrow({ where: { assessmentId_version: { assessmentId: id, version: a.version } } });
  requireAvailableAssessment(published.content);
  await assertLessonUnlocked(db, studentId, a.lesson.section.courseId, a.lessonId);
  return a;
}
export async function saveAssessment(db: PrismaClient, actor: string, lessonId: string, id: string | null, body: Record<string, unknown>) {
  const owner = await adminLesson(db, lessonId);
  if (typeof body.required !== 'boolean' || !['ASSIGNMENT', 'QUIZ'].includes(body.kind as string)) throw new ApiError(400, 'VALIDATION_ERROR', 'Select kind and required/optional status.');
  const c = content(body.content);
  requireAvailableAssessment(c);
  const locks = id ? [`assessment:${id}`] : [];
  return withEntityLocks(locks, () =>
    withCourseLock(db, owner.section.courseId, async (tx) => {
      const lesson = await tx.lesson.findUniqueOrThrow({ where: { id: lessonId }, include: { section: true } });
      const course = await tx.course.findUniqueOrThrow({ where: { id: lesson.section.courseId } });
      if (course.deletionRequestedAt) throw new ApiError(409, 'DELETION_PENDING', 'Content deletion is pending.');
      ensureMutable(course, 'Assessment edit');
      if (id) {
        const old = await tx.assessment.findUnique({ where: { id } });
        if (!old || old.lessonId !== lessonId) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
      }
      const a = id ? await tx.assessment.update({ where: { id }, data: { content: json(c), kind: body.kind as string, draftRequired: body.required as boolean } }) : await tx.assessment.create({ data: { lessonId, content: json(c), kind: body.kind as string, required: body.required as boolean, draftRequired: body.required as boolean } });
      await tx.auditEvent.create({ data: { actorUserId: actor, action: 'ASSESSMENT_SAVE', entityType: 'Assessment', entityId: a.id } });
      return a;
    }),
  );
}
export async function publishAssessment(db: PrismaClient, actor: string, id: string, action: 'PUBLISH' | 'ARCHIVE') {
  const a = await db.assessment.findUnique({ where: { id } }); if (!a) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
  const owner = await adminLesson(db, a.lessonId);
  return withEntityLocks([`assessment:${id}`], () =>
    withCourseLock(db, owner.section.courseId, async (tx) => {
      const lesson = await tx.lesson.findUniqueOrThrow({ where: { id: a.lessonId }, include: { section: true } });
      const course = await tx.course.findUniqueOrThrow({ where: { id: lesson.section.courseId } });
      if (course.deletionRequestedAt) throw new ApiError(409, 'DELETION_PENDING', 'Content deletion is pending.');
      ensureMutable(course, 'Assessment edit');
      const current = await tx.assessment.findUniqueOrThrow({ where: { id } });
      if (action === 'ARCHIVE') {
        const archived = await tx.assessment.update({ where: { id }, data: { status: 'ARCHIVED' } });
        await auditBestEffort(tx, {
          actorUserId: actor,
          action: 'ASSESSMENT_ARCHIVE',
          entityType: 'Assessment',
          entityId: id,
        });
        return archived;
      }
      let c = content(current.content); const version = current.version + 1;
      requireAvailableAssessment(c);
      if (c.questions.some((q) => q.type === 'PROGRAM')) {
        const prepared = await tx.assessmentPreparation.findUnique({ where: { assessmentId_contentHash: { assessmentId: id, contentHash: preparationHash(c) } } });
        if (!prepared || prepared.state !== 'READY') throw new ApiError(409, 'TESTS_NOT_READY', 'Prepare and review tests for the current draft before publishing.');
        c = freezePrograms(c, prepared.result);
      }
      if (typeof tx.assessmentVersion.upsert === 'function') {
        await tx.assessmentVersion.upsert({
          where: { assessmentId_version: { assessmentId: id, version } },
          create: { assessmentId: id, version, content: json(c) },
          update: { content: json(c) },
        });
      } else {
        await tx.assessmentVersion.create({ data: { assessmentId: id, version, content: json(c) } });
      }
      let published;
      try {
        published = await tx.assessment.update({ where: { id }, data: { status: 'PUBLISHED', version, required: current.draftRequired ?? current.required } });
      } catch (err) {
        if (typeof tx.assessmentVersion.deleteMany === 'function') {
          await tx.assessmentVersion.deleteMany({ where: { assessmentId: id, version } }).catch(() => undefined);
        }
        throw err;
      }
      await auditBestEffort(tx, {
        actorUserId: actor,
        action: 'ASSESSMENT_PUBLISH',
        entityType: 'Assessment',
        entityId: id,
        metadata: { version },
      });
      return published;
    }),
  );
}
function deterministicShuffle<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  return [...items].sort((a, b) => {
    const ha = createHash('sha256').update(`${seed}:${a.id}`).digest('hex');
    const hb = createHash('sha256').update(`${seed}:${b.id}`).digest('hex');
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });
}

export async function studentAssessment(db: PrismaClient, studentId: string, id: string, now: number) {
  const a = await assessmentAccess(db, studentId, id, now);
  const [v, pass, initialDraft, latestSubmission] = await Promise.all([
    db.assessmentVersion.findUniqueOrThrow({ where: { assessmentId_version: { assessmentId: id, version: a.version } } }),
    db.assessmentPass.findUnique({ where: { studentId_assessmentId: { studentId, assessmentId: id } } }),
    db.assessmentDraft.findUnique({ where: { studentId_context: { studentId, context: id } } }),
    db.assessmentSubmission.findFirst({
      where: { studentId, assessmentId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, state: true, result: true, answers: true, createdAt: true, startedAt: true },
    }),
  ]);
  const rawContent = v.content as unknown as Content;
  let draft = initialDraft;
  let startedAt: Date | null = draft?.startedAt ?? null;
  if (rawContent.timeLimitMinutes && !pass && !startedAt) {
    startedAt = new Date(now);
    draft = await db.assessmentDraft
      .upsert({
        where: { studentId_context: { studentId, context: id } },
        create: {
          studentId,
          context: id,
          assessmentId: id,
          content: { answers: [] },
          revision: 1,
          startedAt,
        },
        update: { startedAt },
      })
      .catch(() => draft);
  }
  const deadlineAt =
    rawContent.timeLimitMinutes && startedAt
      ? new Date(startedAt.getTime() + rawContent.timeLimitMinutes * 60_000).toISOString()
      : null;
  const seed = `${studentId}:${id}:${v.version}`;
  const safeContent = publicContent(rawContent, seed);
  const contentPayload = rawContent.shuffleQuestions
    ? {
        ...safeContent,
        questions: deterministicShuffle(safeContent.questions, seed),
      }
    : safeContent;
  return {
    id,
    lessonId: a.lessonId,
    courseId: a.lesson.section.courseId,
    kind: a.kind,
    required: a.required,
    version: v.version,
    content: contentPayload,
    passed: !!pass,
    startedAt: startedAt ? startedAt.toISOString() : null,
    deadlineAt,
    draft,
    latestSubmission,
  };
}
export async function submitAssessment(
  db: PrismaClient,
  studentId: string,
  id: string,
  body: Record<string, unknown>,
  now: number,
  storage?: StorageClient | null,
) {
  const a = await assessmentAccess(db, studentId, id, now);
  if (typeof body.idempotencyKey !== 'string' || !/^[\w-]{8,100}$/.test(body.idempotencyKey)) throw new ApiError(400, 'VALIDATION_ERROR', 'Submission key is invalid.');
  if (!Number.isInteger(body.version) || (body.version as number) < 1) throw new ApiError(400, 'VALIDATION_ERROR', 'Assessment version is invalid.');
  const version = await db.assessmentVersion.findUnique({ where: { assessmentId_version: { assessmentId: id, version: body.version as number } } });
  if (!version) throw new ApiError(409, 'ASSESSMENT_CHANGED', 'Reload the current assessment before submitting.');
  requireAvailableAssessment(version.content);
  const parsedContent = version.content as unknown as Content;
  const seed = `${studentId}:${id}:${version.version}`;
  const input = answers(body.answers, parsedContent, false, essayStoragePrefix(studentId, id), seed);
  const hash = createHash('sha256').update(JSON.stringify({ id, version: version.id, input })).digest('hex');
  return withEntityLocks([`user:${studentId}`, `assessment:${id}`], () =>
    db.$transaction(async (tx) => {
      const prior = await tx.assessmentSubmission.findUnique({ where: { studentId_idempotencyKey: { studentId, idempotencyKey: body.idempotencyKey as string } } });
      if (prior) {
        if (prior.inputHash !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Submission key belongs to another answer.');
        // Idempotent repair: ensure essay images are committed and CORRECT pass exists
        // in case a prior non-transactional D1 write was interrupted after submission.create.
        const replayImageKeys = [...new Set(input.map((a) => a.image?.storageKey).filter((k): k is string => Boolean(k)))];
        if (replayImageKeys.length) {
          await tx.materialObject.updateMany({ where: { storageKey: { in: replayImageKeys }, state: 'PENDING' }, data: { state: 'COMMITTED' } });
        }
        if (prior.state === 'CORRECT') {
          await tx.assessmentPass.upsert({
            where: { studentId_assessmentId: { studentId, assessmentId: id } },
            create: { studentId, assessmentId: id, passedVersion: version.version },
            update: {},
          });
        }
        return { id: prior.id, state: prior.state, result: prior.result, duplicate: true };
      }
      const current = await tx.assessment.findUnique({ where: { id } });
      if (!current || current.status !== 'PUBLISHED' || current.version !== version.version) throw new ApiError(409, 'ASSESSMENT_CHANGED', 'Reload the current assessment before submitting.');
      const essay = hasEssay(parsedContent);
      const inline = !codingIdeEnabled() && choiceOnly(parsedContent);
      if (!inline && !essay) {
        const pending = await tx.assessmentSubmission.findFirst({ where: { studentId, state: { in: ['PENDING', 'RUNNING'] } }, select: { id: true } });
        if (pending) throw new ApiError(429, 'CHECKING_IN_PROGRESS', 'Wait for the current check before submitting again.');
      }
      const essayResult = essay
        ? {
            correct: false,
            pendingReview: true,
            questions: parsedContent.questions.some(
              (q) => q.type !== 'ESSAY' && q.type !== 'CODING' && q.type !== 'PROGRAM',
            )
              ? gradeChoices(parsedContent, input, seed).questions
              : [],
          }
        : null;
      const result = inline ? gradeChoices(parsedContent, input, seed) : essayResult;
      const stateOverride = essay ? 'PENDING_REVIEW' : result ? (result.correct ? 'CORRECT' : 'INCORRECT') : undefined;
      const priorSubmissions = await tx.assessmentSubmission.count({ where: { studentId, assessmentId: id } });
      const existingDraft =
        typeof tx.assessmentDraft?.findUnique === 'function'
          ? await tx.assessmentDraft
              .findUnique({
                where: { studentId_context: { studentId, context: id } },
                select: { startedAt: true },
              })
              .catch(() => null)
          : null;
      const startedAt = existingDraft?.startedAt ?? null;
      const timedOut =
        parsedContent.timeLimitMinutes && startedAt
          ? now > startedAt.getTime() + parsedContent.timeLimitMinutes * 60_000 + 60_000
          : false;
      if (timedOut) {
        throw new ApiError(
          409,
          'ASSESSMENT_TIME_EXPIRED',
          'The time limit for this assessment has expired.',
        );
      }
      const uniqueImageKeys = [...new Set(input.map((a) => a.image?.storageKey).filter((k): k is string => Boolean(k)))];
      let pendingKeys: string[] = [];
      if (uniqueImageKeys.length) {
        const objects = await tx.materialObject.findMany({
          where: { storageKey: { in: uniqueImageKeys }, state: { in: ['PENDING', 'COMMITTED'] } },
          select: { storageKey: true, state: true },
        });
        if (objects.length !== uniqueImageKeys.length) {
          throw new ApiError(400, 'IMAGE_EXPIRED', 'One or more uploaded images expired before submission. Please re-upload and try again.');
        }
        pendingKeys = objects.filter((o) => o.state === 'PENDING').map((o) => o.storageKey);
        if (pendingKeys.length) {
          // Verify actual R2 object existence & 5 MiB ceiling even if a client skipped /essay-image/finalize.
          if (storage) {
            const mimeByKey = new Map(
              input
                .map((a) => (a.image?.storageKey ? [a.image.storageKey, a.image.mime.toLowerCase()] as const : null))
                .filter((entry): entry is readonly [string, string] => entry !== null),
            );
            for (const pKey of pendingKeys) {
              const head = await storage.headObject(pKey).catch(() => null);
              const expectedMime = mimeByKey.get(pKey) ?? '';
              const headMime = head?.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
              if (
                !head ||
                head.contentLength <= 0 ||
                head.contentLength > MAX_ESSAY_IMAGE_BYTES ||
                !headMime ||
                (expectedMime && headMime !== expectedMime)
              ) {
                await tx.materialObject
                  .updateMany({ where: { storageKey: pKey, state: 'PENDING' }, data: { state: 'DELETE' } })
                  .catch(() => undefined);
                throw new ApiError(
                  400,
                  'VALIDATION_ERROR',
                  !head || head.contentLength <= 0
                    ? 'One or more solution images failed to upload. Please re-upload and try again.'
                    : 'Invalid solution image: file exceeds the 5 MiB limit or content type mismatch.',
                );
              }
            }
          }
          // Claim PENDING -> COMMITTED after validating time limits and right before creating
          // submission so non-atomic D1 never orphans COMMITTED R2 objects on timeout/validation errors.
          const committed = await tx.materialObject.updateMany({
            where: { storageKey: { in: pendingKeys }, state: 'PENDING' },
            data: { state: 'COMMITTED' },
          });
          if (committed.count !== pendingKeys.length) {
            throw new ApiError(400, 'IMAGE_EXPIRED', 'One or more uploaded images expired before submission. Please re-upload and try again.');
          }
        }
      }
      const finalResult = result;
      let submission;
      try {
        submission = await tx.assessmentSubmission.create({
          data: {
            studentId,
            assessmentId: id,
            versionId: version.id,
            idempotencyKey: body.idempotencyKey as string,
            inputHash: hash,
            answers: json(input),
            ...(startedAt ? { startedAt } : {}),
            ...(stateOverride ? { state: stateOverride } : {}),
            ...(finalResult ? { result: json(finalResult) } : {}),
          },
        });
      } catch (err) {
        if (pendingKeys.length) {
          await tx.materialObject.updateMany({ where: { storageKey: { in: pendingKeys }, state: 'COMMITTED' }, data: { state: 'PENDING' } }).catch(() => undefined);
        }
        throw err;
      }
      if (essay) {
        await tx.assessmentDraft.deleteMany({ where: { studentId, context: id } });
      }
      if (!essay && result?.correct) await tx.assessmentPass.upsert({ where: { studentId_assessmentId: { studentId, assessmentId: id } }, create: { studentId, assessmentId: id, passedVersion: version.version }, update: {} });
      return { id: submission.id, state: submission.state, result: submission.result, duplicate: false, notifyAdmin: essay, resubmission: priorSubmissions > 0 };
    }),
  ).then(async (res) => {
    if (!res.duplicate && 'notifyAdmin' in res && res.notifyAdmin) {
      await recordAssessmentSubmitted(
        db,
        res.id,
        a.lesson.section.courseId,
        new Date(now),
        'resubmission' in res && res.resubmission,
      ).catch(() => undefined);
    }
    return { id: res.id, state: res.state, result: res.result, duplicate: res.duplicate };
  }).catch((error: unknown) => {
    if (String((error as Error)?.message).includes('M9_QUEUE_BUSY')) throw new ApiError(503, 'CHECKING_BUSY', 'Checking is busy. Your answer has not been accepted; please retry.');
    throw error;
  });
}

export async function createEssayImageUploadIntent(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  studentId: string,
  assessmentId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ storageKey: string; uploadUrl: string; contentType: string; maxBytes: number }> {
  const a = await assessmentAccess(db, studentId, assessmentId, now);
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const version = await db.assessmentVersion.findUniqueOrThrow({
    where: { assessmentId_version: { assessmentId, version: a.version } },
  });
  const parsedContent = version.content as unknown as Content;
  const question = parsedContent.questions.find((q) => q.id === body.questionId && q.type === 'ESSAY');
  if (!question) throw new ApiError(400, 'VALIDATION_ERROR', 'Essay question not found.');
  const meta = validateEssayImageMeta(body.filename, body.mime, body.byteSize);
  const storageKey = `${essayStoragePrefix(studentId, assessmentId)}${randomUUID()}.${meta.ext}`;
  await db.materialObject.create({ data: { storageKey, state: 'PENDING' } });
  const uploadUrl = storage.presign('PUT', storageKey, 600, meta.mime);
  return { storageKey, uploadUrl, contentType: meta.mime, maxBytes: MAX_ESSAY_IMAGE_BYTES };
}

export async function finalizeEssayImageUpload(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  studentId: string,
  assessmentId: string,
  body: Record<string, unknown>,
  now: number,
): Promise<{ storageKey: string; filename: string; mime: string; size: number }> {
  await assessmentAccess(db, studentId, assessmentId, now);
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const storageKey = typeof body.storageKey === 'string' ? body.storageKey.trim() : '';
  if (!isValidEssayStorageKey(storageKey) || !storageKey.startsWith(essayStoragePrefix(studentId, assessmentId))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid solution image storage key.');
  }
  const meta = validateEssayImageMeta(body.filename, body.mime, 1);
  if (!storageKey.toLowerCase().endsWith(`.${meta.ext}`)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Solution image extension does not match uploaded key.');
  }
  const pending = await db.materialObject.findUnique({
    where: { storageKey },
    select: { state: true },
  });
  if (!pending || pending.state !== 'PENDING') {
    throw new ApiError(400, 'IMAGE_EXPIRED', 'Uploaded image expired. Please retry.');
  }
  const head = await storage.headObject(storageKey).catch(() => null);
  if (
    !head ||
    head.contentLength <= 0 ||
    head.contentLength > MAX_ESSAY_IMAGE_BYTES ||
    !head.contentType ||
    head.contentType.split(';')[0]?.trim().toLowerCase() !== meta.mime
  ) {
    await db.materialObject
      .updateMany({ where: { storageKey, state: 'PENDING' }, data: { state: 'DELETE' } })
      .catch(() => undefined);
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      !head || head.contentLength <= 0
        ? 'Image upload did not complete. Please retry.'
        : 'Image exceeds the 5 MiB limit.',
    );
  }
  return { storageKey, filename: meta.filename, mime: meta.mime, size: head.contentLength };
}

export async function uploadEssayImage(
  db: PrismaClient,
  storage: StorageClient | null | undefined,
  studentId: string,
  assessmentId: string,
  body: Record<string, unknown>,
  now: number,
) {
  const a = await assessmentAccess(db, studentId, assessmentId, now);
  if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
  const version = await db.assessmentVersion.findUniqueOrThrow({ where: { assessmentId_version: { assessmentId, version: a.version } } });
  const parsedContent = version.content as unknown as Content;
  const question = parsedContent.questions.find((q) => q.id === body.questionId && q.type === 'ESSAY');
  if (!question) throw new ApiError(400, 'VALIDATION_ERROR', 'Essay question not found.');
  const img = validateEssayImage(body.filename, body.mime, body.base64);
  const storageKey = `${essayStoragePrefix(studentId, assessmentId)}${randomUUID()}.${img.ext}`;
  await db.materialObject.create({ data: { storageKey, state: 'PENDING' } });
  try {
    await storage.putObject(storageKey, Uint8Array.from(img.bytes), img.mime);
  } catch (err) {
    await db.materialObject.updateMany({ where: { storageKey, state: 'PENDING' }, data: { state: 'DELETE' } }).catch(() => {});
    throw err;
  }
  return { storageKey, filename: img.filename, mime: img.mime, size: img.size };
}

export const REVIEW_CLAIM_TTL_MS = 10 * 60 * 1000;

export interface ReviewClaimInfo {
  adminId: string;
  adminName: string;
  expiresAt: string;
}

export function formatReviewClaim(
  row: {
    reviewClaimedById: string | null;
    reviewClaimExpiresAt: Date | null;
    reviewClaimedBy?: { id: string; displayName: string } | null;
  },
  nowMs: number,
): ReviewClaimInfo | null {
  if (!row.reviewClaimedById || !row.reviewClaimExpiresAt) return null;
  if (row.reviewClaimExpiresAt.getTime() <= nowMs) return null;
  return {
    adminId: row.reviewClaimedById,
    adminName: row.reviewClaimedBy?.displayName ?? 'Admin',
    expiresAt: row.reviewClaimExpiresAt.toISOString(),
  };
}

export async function claimSubmissionReview(
  db: PrismaClient,
  actorId: string,
  assessmentId: string,
  submissionId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  const takeover = body.takeover === true;
  if (body.takeover !== undefined && typeof body.takeover !== 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'takeover must be a boolean.');
  }
  return withEntityLocks([`submission:${submissionId}`], () =>
    db.$transaction(async (tx) => {
      const sub = await tx.assessmentSubmission.findFirst({
        where: { id: submissionId, assessmentId },
        select: {
          id: true,
          state: true,
          reviewVersion: true,
          reviewClaimedById: true,
          reviewClaimExpiresAt: true,
          reviewClaimedBy: { select: { id: true, displayName: true } },
        },
      });
      if (!sub) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
      const activeClaim = formatReviewClaim(sub, nowMs);
      if (activeClaim && activeClaim.adminId !== actorId && !takeover) {
        throw new ApiError(
          409,
          'REVIEW_CLAIMED',
          'Another administrator is currently reviewing this submission.',
          { reviewVersion: sub.reviewVersion, reviewClaim: activeClaim },
        );
      }
      const expiresAt = new Date(nowMs + REVIEW_CLAIM_TTL_MS);
      const updated = await tx.assessmentSubmission.update({
        where: { id: submissionId },
        data: { reviewClaimedById: actorId, reviewClaimExpiresAt: expiresAt },
        select: {
          id: true,
          reviewVersion: true,
          reviewClaimedById: true,
          reviewClaimExpiresAt: true,
          reviewClaimedBy: { select: { id: true, displayName: true } },
        },
      });
      return {
        submissionId: updated.id,
        reviewVersion: updated.reviewVersion,
        reviewClaim: formatReviewClaim(updated, nowMs),
      };
    }),
  );
}

export async function releaseSubmissionReviewClaim(
  db: PrismaClient,
  actorId: string,
  assessmentId: string,
  submissionId: string,
) {
  return withEntityLocks([`submission:${submissionId}`], async () => {
    const exists = await db.assessmentSubmission.findFirst({
      where: { id: submissionId, assessmentId },
      select: { id: true },
    });
    if (!exists) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
    const released = await db.assessmentSubmission.updateMany({
      where: { id: submissionId, reviewClaimedById: actorId },
      data: { reviewClaimedById: null, reviewClaimExpiresAt: null },
    });
    return { released: released.count > 0 };
  });
}

export async function reviewEssaySubmission(
  db: PrismaClient,
  actorId: string,
  assessmentId: string,
  submissionId: string,
  body: Record<string, unknown>,
  nowMs: number = Date.now(),
) {
  const decision = body.decision;
  if (decision !== 'CORRECT' && decision !== 'INCORRECT') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Decision must be CORRECT or INCORRECT.');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'expectedVersion must be a non-negative integer.');
  }
  const feedback =
    body.feedback === undefined || body.feedback === null
      ? ''
      : typeof body.feedback === 'string' && body.feedback.length <= 2000
        ? body.feedback.trim()
        : (() => { throw new ApiError(400, 'VALIDATION_ERROR', 'Feedback is invalid.'); })();

  return withEntityLocks([`assessment:${assessmentId}`, `submission:${submissionId}`], () =>
    db.$transaction(async (tx) => {
      const [sub, actor] = await Promise.all([
        tx.assessmentSubmission.findFirst({
          where: { id: submissionId, assessmentId },
          include: {
            version: true,
            student: { select: { displayName: true, email: true } },
            reviewClaimedBy: { select: { id: true, displayName: true } },
            assessment: { select: { lesson: { select: { section: { select: { courseId: true } } } } } },
          },
        }),
        tx.user.findUnique({ where: { id: actorId }, select: { displayName: true } }),
      ]);
      if (!sub) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
      const activeClaim = formatReviewClaim(sub, nowMs);
      if (activeClaim && activeClaim.adminId !== actorId) {
        throw new ApiError(
          409,
          'REVIEW_CLAIMED',
          'Another administrator is currently reviewing this submission.',
          { reviewVersion: sub.reviewVersion, reviewClaim: activeClaim },
        );
      }
      if (sub.reviewVersion !== expectedVersion) {
        throw new ApiError(
          409,
          'REVIEW_CONFLICT',
          'This submission was already updated by another administrator. Reload before saving.',
          {
            reviewVersion: sub.reviewVersion,
            state: sub.state,
            result: sub.result,
            reviewClaim: activeClaim,
          },
        );
      }
      const existingResult = (sub.result && typeof sub.result === 'object' && !Array.isArray(sub.result)
        ? sub.result
        : {}) as Record<string, unknown>;
      const { feedback: _previousFeedback, ...restResult } = existingResult;
      const nextResult = {
        ...restResult,
        correct: decision === 'CORRECT',
        pendingReview: false,
        ...(feedback ? { feedback } : {}),
        reviewedBy: actorId,
        ...(actor?.displayName ? { reviewedByName: actor.displayName } : {}),
        reviewedAt: new Date(nowMs).toISOString(),
      };
      const nextReviewVersion = expectedVersion + 1;
      // CAS FIRST under non-atomic D1 so a conflict never mutates AssessmentPass or AuditEvent.
      const changed = await tx.assessmentSubmission.updateMany({
        where: { id: submissionId, reviewVersion: expectedVersion },
        data: {
          state: decision,
          result: json(nextResult),
          reviewVersion: { increment: 1 },
          reviewClaimedById: null,
          reviewClaimExpiresAt: null,
          leasedUntil: null,
          leaseToken: null,
        },
      });
      if (changed.count !== 1) {
        throw new ApiError(
          409,
          'REVIEW_CONFLICT',
          'This submission was already updated by another administrator. Reload before saving.',
        );
      }
      const syncAssessmentPass = async (): Promise<void> => {
        if (decision === 'CORRECT') {
          await tx.assessmentPass.upsert({
            where: { studentId_assessmentId: { studentId: sub.studentId, assessmentId } },
            create: { studentId: sub.studentId, assessmentId, passedVersion: sub.version.version },
            update: {},
          });
        } else {
          const remainingCorrect = await tx.assessmentSubmission.count({
            where: { id: { not: submissionId }, studentId: sub.studentId, assessmentId, state: 'CORRECT' },
          });
          if (remainingCorrect === 0) {
            await tx.assessmentPass.deleteMany({
              where: { studentId: sub.studentId, assessmentId },
            });
          }
        }
      };
      try {
        await syncAssessmentPass();
      } catch (firstErr) {
        try {
          await syncAssessmentPass();
        } catch (retryErr) {
          console.error(
            JSON.stringify({
              level: 'error',
              msg: 'AssessmentPass sync failed after submission review CAS',
              submissionId,
              assessmentId,
              decision,
              firstErr: firstErr instanceof Error ? firstErr.message : String(firstErr),
              retryErr: retryErr instanceof Error ? retryErr.message : String(retryErr),
            }),
          );
          throw retryErr;
        }
      }
      await auditBestEffort(tx, {
        actorUserId: actorId,
        action: 'ASSESSMENT_SUBMISSION_REVIEWED',
        entityType: 'AssessmentSubmission',
        entityId: submissionId,
        metadata: { assessmentId, decision, reviewVersion: nextReviewVersion },
      });
      const updated = await tx.assessmentSubmission.findUniqueOrThrow({
        where: { id: submissionId },
        select: {
          id: true,
          studentId: true,
          state: true,
          reviewVersion: true,
          reviewClaimedById: true,
          reviewClaimExpiresAt: true,
          reviewClaimedBy: { select: { id: true, displayName: true } },
          answers: true,
          result: true,
          createdAt: true,
          student: { select: { displayName: true, email: true } },
          version: { select: { version: true } },
        },
      });
      return {
        updated: {
          id: updated.id,
          studentId: updated.studentId,
          state: updated.state,
          reviewVersion: updated.reviewVersion,
          reviewClaim: formatReviewClaim(updated, nowMs),
          answers: updated.answers,
          result: updated.result,
          createdAt: updated.createdAt,
          student: updated.student,
          version: updated.version,
        },
        courseId: sub.assessment.lesson.section.courseId,
      };
    }),
  ).then(async ({ updated, courseId }) => {
    await recordAssessmentReviewed(db, submissionId, updated.studentId, courseId, decision, new Date(nowMs)).catch(() => undefined);
    return updated;
  });
}

export function findAnswerImage(rawAnswers: unknown, questionId: string) {
  if (!Array.isArray(rawAnswers)) return null;
  const entry = (rawAnswers as Answer[]).find((a) => a && typeof a === 'object' && a.questionId === questionId);
  return entry?.image ?? null;
}
export async function saveDraft(db: PrismaClient, studentId: string, context: string, data: unknown, revision: unknown) {
  if (context.startsWith('practice')) requireCodingIde();
  if (!Number.isInteger(revision) || (revision as number) < 0 || Buffer.byteLength(JSON.stringify(data)) > 200_000) throw new ApiError(400, 'VALIDATION_ERROR', 'Draft is invalid.');
  return withEntityLocks([`user:${studentId}`], () =>
    db.$transaction(async (tx) => {
      const old = await tx.assessmentDraft.findUnique({ where: { studentId_context: { studentId, context } } });
      if ((old?.revision ?? 0) !== revision) throw new ApiError(409, 'DRAFT_CONFLICT', 'A newer draft exists. Reload before saving.');
      const saved = old
        ? await tx.assessmentDraft.update({ where: { id: old.id }, data: { content: json(data), revision: { increment: 1 } } })
        : await tx.assessmentDraft.create({ data: { studentId, context, assessmentId: ['practice', 'practice:web', 'practice:python'].includes(context) ? null : context, content: json(data) } });
      // Refresh PENDING MaterialObject timestamps for essay images referenced in active drafts
      // so the 1h stale-PENDING cleaner does not delete images while a student is still writing.
      if (Array.isArray(data)) {
        const prefix = essayStoragePrefix(studentId, context);
        const draftImageKeys = [...new Set(
          (data as Array<{ image?: { storageKey?: unknown } }>)
            .map((entry) => entry?.image?.storageKey)
            .filter((k): k is string => typeof k === 'string' && k.startsWith(prefix)),
        )];
        if (draftImageKeys.length > 0) {
          await tx.materialObject
            .updateMany({
              where: { storageKey: { in: draftImageKeys }, state: 'PENDING' },
              data: { updatedAt: new Date() },
            })
            .catch(() => undefined);
        }
      }
      return saved;
    }),
  );
}

export async function completePendingChoice(db: PrismaClient, id: string): Promise<void> {
  if (codingIdeEnabled()) return;
  await withEntityLocks([`submission:${id}`], () =>
    db.$transaction(async (tx) => {
      const s = await tx.assessmentSubmission.findUnique({ where: { id }, include: { version: true } });
      if (!s || !['PENDING', 'RUNNING'].includes(s.state) || !choiceOnly(s.version.content)) return;
      const result = gradeChoices(
        s.version.content,
        s.answers as unknown as import('./contracts.js').Answer[],
        `${s.studentId}:${s.assessmentId}:${s.version.version}`,
      );
      if (result.correct) await tx.assessmentPass.upsert({ where: { studentId_assessmentId: { studentId: s.studentId, assessmentId: s.assessmentId } }, create: { studentId: s.studentId, assessmentId: s.assessmentId, passedVersion: s.version.version }, update: {} });
      await tx.assessmentSubmission.update({ where: { id }, data: { state: result.correct ? 'CORRECT' : 'INCORRECT', result: json(result), leasedUntil: null, leaseToken: null } });
    }),
  );
}
