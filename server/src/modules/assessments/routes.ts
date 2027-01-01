import { Router, type Request, type Response, type NextFunction } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError, ok } from '../identity/errors.js';
import { rateLimit, requireAdmin, requireAuth, requireAdminPermission, requireOrigin, requireSessionCsrf } from '../identity/middleware.js';
import { resolveCourse } from '../learning/access/service.js';
import { assertLessonUnlocked } from './progression.js';
import { key, object, files, invalid, answers, ideMode, type Content } from './contracts.js';
import { parseAssessmentJsonImport } from './json-import.js';
import { essayStoragePrefix, isValidEssayStorageKey } from './essay-image.js';
import { requestPythonRun } from './python-runs.js';
import {
  adminLesson,
  assessmentAccess,
  publishAssessment,
  saveAssessment,
  saveDraft,
  studentAssessment,
  submitAssessment,
  completePendingChoice,
  createEssayImageUploadIntent,
  finalizeEssayImageUpload,
  uploadEssayImage,
  reviewEssaySubmission,
  claimSubmissionReview,
  releaseSubmissionReviewClaim,
  formatReviewClaim,
  findAnswerImage,
} from './service.js';
import { practiceEligible, readQuota, reserveRun, adjustQuota } from './quota.js';
import { LearningError } from '../learning/errors.js';
import { getLogger } from '../../logger.js';
import { parseListPage, pageInfo } from '../../list-pagination.js';
import { requestPreparation, preparationStatus } from './preparation.js';
import { codingIdeEnabled, availableWithoutIde, requireCodingIde, requireAvailableAssessment } from './availability.js';
import { hasAdminPermission } from '../identity/permissions.js';

const uuid = (v: unknown): string => { if (typeof v !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)) return invalid(); return v; };
const asyncRoute = (f: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction): void => {
  void f(req, res).catch((error: unknown) => {
    if (error instanceof ApiError || error instanceof LearningError) return next(error);
    // Prisma diagnostics can contain source/private test parameters. Never log them.
    getLogger().error({ requestId: req.requestId }, 'assessment persistence unavailable');
    next(new ApiError(500, 'CHECKING_UNAVAILABLE', 'Assessment service is unavailable.'));
  });
};
const student = (req: Request): string => { if (req.auth?.role !== 'STUDENT') throw new ApiError(403, 'FORBIDDEN', 'Student access required.'); return req.auth.userId; };
async function fetchEssayImage(storage: StorageClient, storageKey: string) {
  try {
    return await storage.getObject(storageKey);
  } catch (err) {
    const e = err as { code?: string; status?: number; name?: string };
    if (
      e?.code === 'STORAGE_NOT_FOUND' ||
      e?.code === 'NoSuchKey' ||
      e?.code === 'NOT_FOUND' ||
      e?.name === 'NoSuchKey' ||
      e?.status === 404
    ) {
      throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
    }
    throw err;
  }
}
export function assessmentRouters(db: PrismaClient, now: () => number = Date.now, storage?: StorageClient | null) {
  const r = Router(); const admin = Router();
  r.use(requireAuth); admin.use(requireAuth, requireAdmin);
  const canQuota = requireAdminPermission('students.manage');
  const canCourseAssessmentsRead = requireAdminPermission('courses.manage', 'grading.review');
  const canCourseAssessmentsWrite = requireAdminPermission('courses.manage');
  const canGrading = requireAdminPermission('grading.review');
  const codingOnly = (_req: Request, _res: Response, next: NextFunction): void => { try { requireCodingIde(); next(); } catch (e) { next(e); } };
  r.use(['/practice', '/python'], codingOnly);
  admin.use(['/students', '/:id/prepare', '/:id/preparation'], codingOnly);
  const writes = [requireOrigin, requireSessionCsrf];
  r.get('/practice', asyncRoute(async (req, res) => {
    const id = student(req); await practiceEligible(db, id, now());
    const mode = ideMode(req.query.mode); const context = mode === 'javascript' ? 'practice' : `practice:${mode}`;
    const [quota, draft] = await Promise.all([readQuota(db, id, now()), db.assessmentDraft.findUnique({ where: { studentId_context: { studentId: id, context } } })]);
    res.json(ok({ quota, draft }));
  }));
  r.post('/practice/run', ...writes, asyncRoute(async (req, res) => {
    res.json(ok(await reserveRun(db, student(req), key(object(req.body).idempotencyKey), now())));
  }));
  r.put('/practice/draft', ...writes, asyncRoute(async (req, res) => {
    const id = student(req); await practiceEligible(db, id, now()); const b = object(req.body);
    const mode = ideMode(req.query.mode); const context = mode === 'javascript' ? 'practice' : `practice:${mode}`;
    res.json(ok(await saveDraft(db, id, context, files(b.content), b.revision)));
  }));
  r.post('/python/run', ...writes, asyncRoute(async (req, res) => {
    const canAdminPreview = hasAdminPermission(req.auth, ['courses.manage', 'grading.review']);
    res.status(202).json(ok(await requestPythonRun(db, req.auth!.userId, req.auth!.role, req.body, now(), canAdminPreview)));
  }));
  r.get('/python/runs/:id', asyncRoute(async (req, res) => {
    const job = await db.pythonRun.findFirst({ where: { id: uuid(req.params.id), userId: req.auth!.userId }, select: { id: true, state: true, output: true, error: true } });
    if (!job) throw new ApiError(404, 'NOT_FOUND', 'Run not found.');
    res.json(ok(job));
  }));
  r.get('/my-gradebook', asyncRoute(async (req, res) => {
    const studentId = student(req);
    const submissions = await db.assessmentSubmission.findMany({
      where: {
        studentId,
        state: { in: ['CORRECT', 'INCORRECT', 'PASSED', 'FAILED', 'PENDING_REVIEW'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true,
        assessmentId: true,
        state: true,
        result: true,
        createdAt: true,
        assessment: {
          select: {
            kind: true,
            lessonId: true,
            content: true,
            lesson: {
              select: {
                titleAr: true,
                titleEn: true,
                section: {
                  select: {
                    course: { select: { id: true, slug: true, titleAr: true, titleEn: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const items = submissions.map((s) => {
      const content = (s.assessment.content ?? {}) as Record<string, unknown>;
      const result = (s.result ?? {}) as Record<string, unknown>;
      const passed = s.state === 'CORRECT' || s.state === 'PASSED' || result['passed'] === true;
      const scorePercent =
        typeof result['scorePercent'] === 'number'
          ? result['scorePercent']
          : s.state === 'CORRECT' || s.state === 'PASSED'
            ? 100
            : s.state === 'INCORRECT' || s.state === 'FAILED'
              ? 0
              : null;
      return {
        id: s.id,
        assessmentId: s.assessmentId,
        lessonId: s.assessment.lessonId,
        courseSlug: s.assessment.lesson.section.course.slug,
        courseTitleAr: s.assessment.lesson.section.course.titleAr,
        courseTitleEn: s.assessment.lesson.section.course.titleEn,
        lessonTitleAr: s.assessment.lesson.titleAr,
        lessonTitleEn: s.assessment.lesson.titleEn,
        assessmentTitleAr:
          typeof content['titleAr'] === 'string' ? content['titleAr'] : s.assessment.lesson.titleAr,
        assessmentTitleEn:
          typeof content['titleEn'] === 'string' ? content['titleEn'] : s.assessment.lesson.titleEn,
        kind: s.assessment.kind,
        state: s.state,
        passed,
        scorePercent,
        submittedAt: s.createdAt.toISOString(),
      };
    });
    const graded = items.filter((i) => i.scorePercent !== null);
    const averageScore =
      graded.length > 0
        ? Math.round(graded.reduce((acc, i) => acc + (i.scorePercent ?? 0), 0) / graded.length)
        : null;
    const weakLessonsMap = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      if (!item.passed && item.state !== 'PENDING_REVIEW' && !weakLessonsMap.has(item.lessonId)) {
        weakLessonsMap.set(item.lessonId, item);
      }
    }
    res.json(
      ok({
        averageScore,
        totalSubmissions: items.length,
        passedCount: items.filter((i) => i.passed).length,
        items: items.slice(0, 20),
        weakLessons: [...weakLessonsMap.values()].slice(0, 5),
      }),
    );
  }));
  r.get('/lessons/:lessonId', asyncRoute(async (req, res) => {
    const studentId = student(req); const lessonId = uuid(req.params.lessonId);
    const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { section: true } });
    if (!lesson) throw new ApiError(404, 'LESSON_NOT_FOUND', 'Lesson not found.');
    await resolveCourse({ prisma: db, studentId, courseRef: lesson.section.courseId, nowMs: now() });
    await assertLessonUnlocked(db, studentId, lesson.section.courseId, lessonId);
    const list = await db.assessment.findMany({ where: { lessonId, status: 'PUBLISHED' }, orderBy: { createdAt: 'asc' } });
    const passes = new Set((await db.assessmentPass.findMany({ where: { studentId, assessmentId: { in: list.map((a) => a.id) } } })).map((p) => p.assessmentId));
    const versionById = new Map(list.map((a) => [a.id, a.version]));
    const rawVersions = list.length
      ? await db.assessmentVersion.findMany({
          where: { assessmentId: { in: list.map((a) => a.id) } },
          select: { assessmentId: true, version: true, content: true },
        })
      : [];
    const versions = rawVersions.filter((v) => versionById.get(v.assessmentId) === v.version);
    const published = new Map(versions.map((v) => [v.assessmentId, v.content as unknown as Content]));
    res.json(ok({ assessments: list.filter((a) => published.has(a.id) && (codingIdeEnabled() || availableWithoutIde(published.get(a.id)))).map((a) => { const c = published.get(a.id)!; return { id: a.id, ide: c.ide ?? 'javascript', kind: a.kind, required: a.required, titleAr: c.titleAr, titleEn: c.titleEn, passed: passes.has(a.id) }; }) }));
  }));
  r.get('/submissions/:id', asyncRoute(async (req, res) => {
    const found = await db.assessmentSubmission.findFirst({ where: { id: uuid(req.params.id), studentId: student(req) }, select: { id: true, assessmentId: true, state: true, result: true, createdAt: true, answers: true } });
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
    if (!codingIdeEnabled()) {
      const submission = await db.assessmentSubmission.findUniqueOrThrow({ where: { id: found.id }, include: { version: true } });
      requireAvailableAssessment(submission.version.content);
    }
    if (!codingIdeEnabled() && ['PENDING', 'RUNNING'].includes(found.state)) {
      await completePendingChoice(db, found.id);
      res.json(ok(await db.assessmentSubmission.findUniqueOrThrow({ where: { id: found.id }, select: { id: true, assessmentId: true, state: true, result: true, createdAt: true, answers: true } })));
    } else res.json(ok(found));
  }));
  r.get('/submissions/:id/images/:questionId', asyncRoute(async (req, res) => {
    if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
    const studentId = student(req);
    const found = await db.assessmentSubmission.findFirst({ where: { id: uuid(req.params.id), studentId }, select: { assessmentId: true, answers: true } });
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
    await assessmentAccess(db, studentId, found.assessmentId, now());
    const img = findAnswerImage(found.answers, key(req.params.questionId));
    if (!img || !isValidEssayStorageKey(img.storageKey)) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
    const obj = await fetchEssayImage(storage, img.storageKey);
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(obj.body));
  }));
  r.get('/:id/essay-image', asyncRoute(async (req, res) => {
    if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
    const assessmentId = uuid(req.params.id);
    const studentId = student(req);
    await assessmentAccess(db, studentId, assessmentId, now());
    const storageKey = typeof req.query.key === 'string' ? req.query.key : '';
    if (!isValidEssayStorageKey(storageKey) || !storageKey.startsWith(essayStoragePrefix(studentId, assessmentId))) {
      throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
    }
    const obj = await fetchEssayImage(storage, storageKey);
    res.setHeader('Content-Type', obj.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(obj.body));
  }));
  r.post('/:id/essay-image/intent', ...writes, rateLimit('essay-image-upload', { windowSec: 60, max: 30 }), asyncRoute(async (req, res) => {
    res.status(201).json(ok(await createEssayImageUploadIntent(db, storage, student(req), uuid(req.params.id), object(req.body), now())));
  }));
  r.post('/:id/essay-image/finalize', ...writes, rateLimit('essay-image-upload', { windowSec: 60, max: 30 }), asyncRoute(async (req, res) => {
    res.status(200).json(ok(await finalizeEssayImageUpload(db, storage, student(req), uuid(req.params.id), object(req.body), now())));
  }));
  r.post('/:id/essay-image', ...writes, rateLimit('essay-image-upload', { windowSec: 60, max: 30 }), asyncRoute(async (req, res) => {
    res.status(201).json(ok(await uploadEssayImage(db, storage, student(req), uuid(req.params.id), object(req.body), now())));
  }));
  r.get('/:id/history', asyncRoute(async (req, res) => {
    const where = { studentId: student(req), assessmentId: uuid(req.params.id) }, input = parseListPage(req.query);
    if (!codingIdeEnabled()) await assessmentAccess(db, where.studentId, where.assessmentId, now());
    const pagination = input ? pageInfo(input, await db.assessmentSubmission.count({ where })) : undefined;
    const list = await db.assessmentSubmission.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: pagination?.pageSize ?? 30, skip: pagination ? (pagination.page - 1) * pagination.pageSize : 0, select: { id: true, state: true, result: true, createdAt: true } });
    res.set('Cache-Control', 'no-store').json(ok({ submissions: list, ...(pagination ? { pagination } : {}) }));
  }));
  r.get('/:id', asyncRoute(async (req, res) => { res.json(ok(await studentAssessment(db, student(req), uuid(req.params.id), now()))); }));
  r.put('/:id/draft', ...writes, rateLimit('assessment-draft', { windowSec: 60, max: 60 }), asyncRoute(async (req, res) => {
    const id = uuid(req.params.id); const user = student(req); const a = await assessmentAccess(db, user, id, now()); const b = object(req.body);
    if (b.version !== a.version) throw new ApiError(409, 'ASSESSMENT_CHANGED', 'Reload the current assessment.');
    // Incomplete choice selection is valid in a draft, but stored source and
    // question bindings still need validation before the editor receives them.
    const version = await db.assessmentVersion.findUniqueOrThrow({ where: { assessmentId_version: { assessmentId: id, version: a.version } } });
    res.json(ok(await saveDraft(db, user, id, answers(b.content, version.content as unknown as Content, true, essayStoragePrefix(user, id), `${user}:${id}:${version.version}`), b.revision)));
  }));
  r.post('/:id/submit', ...writes, rateLimit('assessment-submit', { windowSec: 60, max: 20 }), asyncRoute(async (req, res) => { res.status(202).json(ok(await submitAssessment(db, student(req), uuid(req.params.id), object(req.body), now(), storage))); }));

  admin.get('/students', canQuota, asyncRoute(async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    const where = { role: 'STUDENT' as const, ...(search ? { OR: [{ email: { contains: search } }, { displayName: { contains: search } }, { phone: { contains: search } }] } : {}) }, input = parseListPage(req.query);
    const pagination = input ? pageInfo(input, await db.user.count({ where })) : undefined;
    const users = await db.user.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: pagination?.pageSize ?? 30, skip: pagination ? (pagination.page - 1) * pagination.pageSize : 0, select: { id: true, displayName: true, email: true } });
    res.set('Cache-Control', 'no-store').json(ok({ students: users, ...(pagination ? { pagination } : {}) }));
  }));
  admin.get('/students/:studentId/quota', canQuota, asyncRoute(async (req, res) => {
    const id = uuid(req.params.studentId); if (!await db.user.findFirst({ where: { id, role: 'STUDENT' } })) throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
    res.json(ok(await readQuota(db, id, now())));
  }));
  const adminWrites = [...writes, rateLimit('admin-assessment-write', { windowSec: 60, max: 60 })];
  admin.post('/students/:studentId/quota', canQuota, ...adminWrites, asyncRoute(async (req, res) => {
    const b = object(req.body); if (b.action !== 'LIMIT' && b.action !== 'RESET') return invalid();
    if (b.action === 'LIMIT' && b.limit !== null && typeof b.limit !== 'number') return invalid();
    res.json(ok(await adjustQuota(db, req.auth!.userId, uuid(req.params.studentId), b.action, b.action === 'LIMIT' ? b.limit as number | null : null, now(), key(b.idempotencyKey))));
  }));
  admin.get('/lessons/:lessonId', canCourseAssessmentsRead, asyncRoute(async (req, res) => {
    const id = uuid(req.params.lessonId); await adminLesson(db, id);
    res.json(ok({ assessments: await db.assessment.findMany({ where: { lessonId: id }, orderBy: { createdAt: 'asc' } }) }));
  }));
  admin.post('/lessons/:lessonId', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => {
    res.status(201).json(ok(await saveAssessment(db, req.auth!.userId, uuid(req.params.lessonId), null, object(req.body))));
  }));
  admin.post('/lessons/:lessonId/import-json', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => {
    const imported = parseAssessmentJsonImport(req.body);
    res.status(201).json(ok(await saveAssessment(db, req.auth!.userId, uuid(req.params.lessonId), null, { ...imported })));
  }));
  admin.put('/:id', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => {
    const id = uuid(req.params.id); const a = await db.assessment.findUnique({ where: { id } }); if (!a) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
    res.json(ok(await saveAssessment(db, req.auth!.userId, a.lessonId, id, object(req.body))));
  }));
  admin.post('/:id/publish', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => { res.json(ok(await publishAssessment(db, req.auth!.userId, uuid(req.params.id), 'PUBLISH'))); }));
  admin.post('/:id/prepare', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => {
    const id = uuid(req.params.id); const a = await db.assessment.findUnique({ where: { id } }); if (!a) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
    await adminLesson(db, a.lessonId);
    res.status(202).json(ok(await requestPreparation(db, req.auth!.userId, id)));
  }));
  admin.get('/:id/preparation', canCourseAssessmentsRead, asyncRoute(async (req, res) => { res.json(ok(await preparationStatus(db, uuid(req.params.id)))); }));
  admin.post('/:id/archive', canCourseAssessmentsWrite, ...adminWrites, asyncRoute(async (req, res) => { res.json(ok(await publishAssessment(db, req.auth!.userId, uuid(req.params.id), 'ARCHIVE'))); }));
  admin.get('/pending-reviews', canGrading, asyncRoute(async (req, res) => {
    const nowMs = now();
    const courseId =
      typeof req.query.courseId === 'string' && req.query.courseId.trim()
        ? uuid(req.query.courseId.trim())
        : undefined;
    const lessonId =
      typeof req.query.lessonId === 'string' && req.query.lessonId.trim()
        ? uuid(req.query.lessonId.trim())
        : undefined;
    const studentId =
      typeof req.query.studentId === 'string' && req.query.studentId.trim()
        ? uuid(req.query.studentId.trim())
        : undefined;
    const q =
      typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const where = {
      state: 'PENDING_REVIEW' as const,
      ...(studentId ? { studentId } : {}),
      ...(lessonId || courseId
        ? {
            assessment: {
              ...(lessonId ? { lessonId } : {}),
              ...(courseId ? { lesson: { section: { courseId } } } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { student: { displayName: { contains: q } } },
              { student: { email: { contains: q } } },
              { assessment: { lesson: { titleAr: { contains: q } } } },
              { assessment: { lesson: { titleEn: { contains: q } } } },
              { assessment: { lesson: { section: { course: { titleAr: { contains: q } } } } } },
              { assessment: { lesson: { section: { course: { titleEn: { contains: q } } } } } },
            ],
          }
        : {}),
    };
    const paging = parseListPage(req.query);
    const pagination = paging
      ? pageInfo(paging, await db.assessmentSubmission.count({ where }))
      : undefined;
    const rows = await db.assessmentSubmission.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: pagination?.pageSize ?? 100,
      skip: pagination ? (pagination.page - 1) * pagination.pageSize : 0,
      select: {
        id: true,
        createdAt: true,
        reviewVersion: true,
        reviewClaimedById: true,
        reviewClaimExpiresAt: true,
        reviewClaimedBy: { select: { id: true, displayName: true } },
        student: { select: { displayName: true, email: true } },
        assessment: {
          select: {
            id: true,
            content: true,
            lesson: {
              select: {
                id: true,
                titleAr: true,
                titleEn: true,
                section: {
                  select: {
                    id: true,
                    course: { select: { id: true, titleAr: true, titleEn: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const reviews = rows.map((row) => {
      const content = row.assessment.content as { titleAr?: string; titleEn?: string };
      return {
        submissionId: row.id,
        createdAt: row.createdAt.toISOString(),
        reviewVersion: row.reviewVersion,
        reviewClaim: formatReviewClaim(row, nowMs),
        studentName: row.student.displayName,
        studentEmail: row.student.email,
        assessmentId: row.assessment.id,
        assessmentTitleAr: content.titleAr ?? '',
        assessmentTitleEn: content.titleEn ?? '',
        lessonId: row.assessment.lesson.id,
        lessonTitleAr: row.assessment.lesson.titleAr,
        lessonTitleEn: row.assessment.lesson.titleEn,
        sectionId: row.assessment.lesson.section.id,
        courseId: row.assessment.lesson.section.course.id,
        courseTitleAr: row.assessment.lesson.section.course.titleAr,
        courseTitleEn: row.assessment.lesson.section.course.titleEn,
      };
    });
    res.set('Cache-Control', 'no-store').json(ok({ reviews, ...(pagination ? { pagination } : {}) }));
  }));
  admin.get('/:id/submissions', canGrading, asyncRoute(async (req, res) => {
    const nowMs = now();
    const assessmentId = uuid(req.params.id);
    if (!await db.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } })) throw new ApiError(404, 'NOT_FOUND', 'Assessment not found.');
    const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) return invalid();
    const cursor = req.query.cursor === undefined ? null : await db.assessmentSubmission.findFirst({ where: { id: uuid(req.query.cursor), assessmentId }, select: { id: true, createdAt: true } });
    if (req.query.cursor !== undefined && !cursor) return invalid();
    const rows = await db.assessmentSubmission.findMany({
      where: { assessmentId, ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1,
      select: {
        id: true,
        studentId: true,
        state: true,
        reviewVersion: true,
        reviewClaimedById: true,
        reviewClaimExpiresAt: true,
        reviewClaimedBy: { select: { id: true, displayName: true } },
        createdAt: true,
        student: { select: { displayName: true, email: true } },
        version: { select: { version: true, content: true } },
      },
    });
    const submissions = rows.slice(0, limit).map((row) => ({
      id: row.id,
      studentId: row.studentId,
      state: row.state,
      reviewVersion: row.reviewVersion,
      reviewClaim: formatReviewClaim(row, nowMs),
      createdAt: row.createdAt,
      student: row.student,
      version: row.version,
    }));
    res.json(ok({ submissions, nextCursor: rows.length > limit ? submissions.at(-1)!.id : null }));
  }));
  admin.get('/:id/submissions/:submissionId', canGrading, asyncRoute(async (req, res) => {
    const nowMs = now();
    const found = await db.assessmentSubmission.findFirst({
      where: { id: uuid(req.params.submissionId), assessmentId: uuid(req.params.id) },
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
        version: { select: { version: true, content: true } },
      },
    });
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
    res.json(ok({
      id: found.id,
      studentId: found.studentId,
      state: found.state,
      reviewVersion: found.reviewVersion,
      reviewClaim: formatReviewClaim(found, nowMs),
      answers: found.answers,
      result: found.result,
      createdAt: found.createdAt,
      student: found.student,
      version: found.version,
    }));
  }));
  admin.get('/:id/submissions/:submissionId/images/:questionId', canGrading, asyncRoute(async (req, res) => {
    if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Image storage is not configured.');
    const found = await db.assessmentSubmission.findFirst({ where: { id: uuid(req.params.submissionId), assessmentId: uuid(req.params.id) }, select: { answers: true } });
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Submission not found.');
    const img = findAnswerImage(found.answers, key(req.params.questionId));
    if (!img || !isValidEssayStorageKey(img.storageKey)) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
    const obj = await fetchEssayImage(storage, img.storageKey);
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(obj.body));
  }));
  admin.post('/:id/submissions/:submissionId/claim', canGrading, ...adminWrites, asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};
    res.json(ok(await claimSubmissionReview(db, req.auth!.userId, uuid(req.params.id), uuid(req.params.submissionId), body, now())));
  }));
  admin.delete('/:id/submissions/:submissionId/claim', canGrading, ...adminWrites, asyncRoute(async (req, res) => {
    res.json(ok(await releaseSubmissionReviewClaim(db, req.auth!.userId, uuid(req.params.id), uuid(req.params.submissionId))));
  }));
  admin.post('/:id/submissions/:submissionId/review', canGrading, ...adminWrites, asyncRoute(async (req, res) => {
    res.json(ok(await reviewEssaySubmission(db, req.auth!.userId, uuid(req.params.id), uuid(req.params.submissionId), object(req.body), now())));
  }));
  return { studentRouter: r, adminRouter: admin };
}
