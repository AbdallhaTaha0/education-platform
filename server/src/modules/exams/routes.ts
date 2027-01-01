import { Router, type Request, type Response, type NextFunction } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../infra/storage.js';
import { ApiError, ok } from '../identity/errors.js';
import {
  rateLimit,
  requireAdminPermission,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
} from '../identity/middleware.js';
import { hasAdminPermission } from '../identity/permissions.js';
import { verifyAccessToken } from '../identity/tokens.js';
import { ACCESS_COOKIE, parseCookies } from '../identity/cookies.js';
import { getLogger } from '../../logger.js';
import { asObject, isValidExamStorageKey } from './contracts.js';
import { parseExamJsonImport } from './json-import.js';
import { purchaseComprehensiveExam } from './purchase.js';
import {
  assertCanReadExamQuestionImage,
  adminDeleteExam,
  adminExportExamAttempts,
  adminGetExam,
  adminGetExamAttemptDetail,
  adminListExamAttempts,
  adminListExams,
  adminPublishExam,
  adminReviewExamAttempt,
  adminSaveExam,
  adminToggleLeaderboard,
  formatAttemptsCsv,
  getExamAttempt,
  getExamLeaderboard,
  getPublicExamBySlug,
  listPublicExams,
  saveExamDraft,
  startExamAttempt,
  submitExamAttempt,
  uploadExamCover,
  uploadExamEssayImage,
  uploadExamQuestionImage,
} from './service.js';

const uuid = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid identifier.');
  }
  return v;
};

const asyncRoute =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    void fn(req, res).catch((err: unknown) => {
      if (err instanceof ApiError) return next(err);
      getLogger().error({ requestId: req.requestId, err: String(err) }, 'exam route error');
      next(new ApiError(500, 'EXAM_UNAVAILABLE', 'Exam service is temporarily unavailable.'));
    });
  };

const requireStudent = (req: Request): string => {
  if (req.auth?.role !== 'STUDENT') {
    throw new ApiError(403, 'FORBIDDEN', 'Student access required.');
  }
  return req.auth.userId;
};

function tryReadOptionalStudentId(req: Request): string | null {
  try {
    const identity = req.app.get('identity') as
      | { auth?: { secret: string; previousSecret?: string; issuer: string; audience: string } }
      | undefined;
    if (!identity?.auth) return null;
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[ACCESS_COOKIE];
    if (!token) return null;
    const payload = verifyAccessToken(token, {
      secret: identity.auth.secret,
      ...(identity.auth.previousSecret ? { previousSecret: identity.auth.previousSecret } : {}),
      issuer: identity.auth.issuer,
      audience: identity.auth.audience,
    });
    return payload.role === 'STUDENT' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function createExamRouters(
  db: PrismaClient,
  now: () => number = Date.now,
  storage?: StorageClient | null,
) {
  const publicRouter = Router();
  const studentRouter = Router();
  const adminRouter = Router();

  // ---- Public Catalog Routes (/catalog/exams) ----
  const publicExamReadLimit = rateLimit('exams-public-read', { windowSec: 60, max: 60 });

  publicRouter.get(
    '/',
    publicExamReadLimit,
    asyncRoute(async (_req, res) => {
      const exams = await listPublicExams(db, now());
      res.set('Cache-Control', 'public, max-age=30, s-maxage=60').json(ok({ exams }));
    }),
  );

  publicRouter.get(
    '/:id/cover',
    publicExamReadLimit,
    asyncRoute(async (req, res) => {
      if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Storage is not configured.');
      const exam = await db.comprehensiveExam.findUnique({
        where: { id: uuid(req.params.id) },
        select: { status: true, coverStorageKey: true, coverMime: true },
      });
      if (!exam || exam.status !== 'PUBLISHED' || !exam.coverStorageKey) {
        throw new ApiError(404, 'NOT_FOUND', 'Cover not found.');
      }
      const obj = await storage.getObject(exam.coverStorageKey).catch(() => null);
      if (!obj) throw new ApiError(404, 'NOT_FOUND', 'Cover not found.');
      const hasVersion = typeof req.query['v'] === 'string' && req.query['v'].trim().length > 0;
      res.setHeader('Content-Type', exam.coverMime || obj.contentType || 'image/webp');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader(
        'Cache-Control',
        hasVersion ? 'public, max-age=86400, immutable' : 'public, max-age=300',
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(Buffer.from(obj.body));
    }),
  );

  publicRouter.get(
    '/:slug/leaderboard',
    publicExamReadLimit,
    asyncRoute(async (req, res) => {
      const slug = String(req.params.slug ?? '').trim();
      const exam = await db.comprehensiveExam.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      const studentId = tryReadOptionalStudentId(req);
      const leaderboard = await getExamLeaderboard(db, exam.id, now(), {
        isAdmin: false,
        studentId,
      });
      res.set('Cache-Control', 'no-store').json(ok({ leaderboard }));
    }),
  );

  publicRouter.get(
    '/:slug',
    publicExamReadLimit,
    asyncRoute(async (req, res) => {
      const slug = String(req.params.slug ?? '').trim();
      const studentId = tryReadOptionalStudentId(req);
      const exam = await getPublicExamBySlug(db, slug, now(), studentId);
      if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      res.set('Cache-Control', 'no-store').json(ok({ exam }));
    }),
  );

  // ---- Student Routes (/exams) ----
  studentRouter.use(requireAuth);
  const writes = [requireOrigin, requireSessionCsrf];

  studentRouter.get(
    '/:id/question-image',
    publicExamReadLimit,
    asyncRoute(async (req, res) => {
      if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Storage is not configured.');
      const examId = uuid(req.params.id);
      const storageKey = typeof req.query.key === 'string' ? req.query.key : '';
      if (!isValidExamStorageKey(storageKey) || !storageKey.startsWith(`exam-questions/${examId}/`)) {
        throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      }
      if (!req.auth) throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required.');
      await assertCanReadExamQuestionImage(db, req.auth, examId, now());
      const obj = await storage.getObject(storageKey).catch(() => null);
      if (!obj) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      res.setHeader('Content-Type', obj.contentType || 'image/webp');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(Buffer.from(obj.body));
    }),
  );

  studentRouter.get(
    '/:id/essay-image',
    asyncRoute(async (req, res) => {
      if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Storage is not configured.');
      const examId = uuid(req.params.id);
      const storageKey = typeof req.query.key === 'string' ? req.query.key : '';
      if (!isValidExamStorageKey(storageKey)) {
        throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      }
      const isAdmin = hasAdminPermission(req.auth, ['exams.manage', 'grading.review']);
      if (!isAdmin) {
        const studentId = requireStudent(req);
        if (!storageKey.startsWith(`exam-essays/${examId}/${studentId}/`)) {
          throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
        }
      } else if (!storageKey.startsWith(`exam-essays/${examId}/`)) {
        throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      }
      const obj = await storage.getObject(storageKey).catch(() => null);
      if (!obj) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
      res.setHeader('Content-Type', obj.contentType || 'image/webp');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(obj.body));
    }),
  );

  studentRouter.post(
    '/:id/essay-image',
    ...writes,
    rateLimit('essay-image-upload', { windowSec: 60, max: 30 }),
    asyncRoute(async (req, res) => {
      const ref = await uploadExamEssayImage(
        db,
        storage,
        requireStudent(req),
        uuid(req.params.id),
        asObject(req.body),
      );
      res.status(201).json(ok(ref));
    }),
  );

  studentRouter.post(
    '/:id/purchase',
    ...writes,
    rateLimit('exam-purchase', { windowSec: 60, max: 15 }),
    asyncRoute(async (req, res) => {
      const body = asObject(req.body);
      const result = await purchaseComprehensiveExam(
        db,
        requireStudent(req),
        uuid(req.params.id),
        { idempotencyKey: body.idempotencyKey, couponCode: body.couponCode },
        now(),
      );
      res.status(result.duplicate ? 200 : 201).json(ok(result));
    }),
  );

  studentRouter.post(
    '/:id/start',
    ...writes,
    rateLimit('exam-start', { windowSec: 60, max: 20 }),
    asyncRoute(async (req, res) => {
      const attempt = await startExamAttempt(db, requireStudent(req), uuid(req.params.id), now());
      res.status(201).json(ok({ attempt }));
    }),
  );

  studentRouter.get(
    '/:id/attempts/:attemptId',
    asyncRoute(async (req, res) => {
      const attempt = await getExamAttempt(
        db,
        requireStudent(req),
        uuid(req.params.id),
        uuid(req.params.attemptId),
        now(),
      );
      res.set('Cache-Control', 'no-store').json(ok({ attempt }));
    }),
  );

  studentRouter.put(
    '/:id/attempts/:attemptId/draft',
    ...writes,
    rateLimit('exam-draft', { windowSec: 60, max: 90 }),
    asyncRoute(async (req, res) => {
      const saved = await saveExamDraft(
        db,
        requireStudent(req),
        uuid(req.params.id),
        uuid(req.params.attemptId),
        asObject(req.body),
        now(),
      );
      res.json(ok(saved));
    }),
  );

  studentRouter.post(
    '/:id/attempts/:attemptId/submit',
    ...writes,
    rateLimit('exam-submit', { windowSec: 60, max: 20 }),
    asyncRoute(async (req, res) => {
      const result = await submitExamAttempt(
        db,
        requireStudent(req),
        uuid(req.params.id),
        uuid(req.params.attemptId),
        asObject(req.body),
        now(),
        storage,
      );
      res.json(ok(result));
    }),
  );

  studentRouter.get(
    '/:id/leaderboard',
    asyncRoute(async (req, res) => {
      const leaderboard = await getExamLeaderboard(db, uuid(req.params.id), now(), {
        isAdmin: false,
        studentId: requireStudent(req),
      });
      res.set('Cache-Control', 'no-store').json(ok({ leaderboard }));
    }),
  );

  // ---- Admin Routes (/admin/exams) ----
  adminRouter.use(requireAuth);
  const canExamManage = requireAdminPermission('exams.manage');
  const canExamRead = requireAdminPermission('exams.manage', 'grading.review');
  const canExamGrade = requireAdminPermission('grading.review', 'exams.manage');
  const adminWrites = [...writes, rateLimit('admin-exam-write', { windowSec: 60, max: 60 })];

  adminRouter.get(
    '/',
    canExamRead,
    asyncRoute(async (_req, res) => {
      const exams = await adminListExams(db, now());
      res.set('Cache-Control', 'no-store').json(ok({ exams }));
    }),
  );

  adminRouter.post(
    '/import-json',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const parsed = parseExamJsonImport(req.body);
      res.json(ok({ content: parsed, questionCount: parsed.questions.length }));
    }),
  );

  adminRouter.post(
    '/',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const exam = await adminSaveExam(db, req.auth!.userId, null, asObject(req.body), now());
      res.status(201).json(ok({ exam }));
    }),
  );

  adminRouter.get(
    '/:id',
    canExamRead,
    asyncRoute(async (req, res) => {
      const exam = await adminGetExam(db, uuid(req.params.id), now());
      res.set('Cache-Control', 'no-store').json(ok({ exam }));
    }),
  );

  adminRouter.put(
    '/:id',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const exam = await adminSaveExam(db, req.auth!.userId, uuid(req.params.id), asObject(req.body), now());
      res.json(ok({ exam }));
    }),
  );

  adminRouter.delete(
    '/:id',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const out = await adminDeleteExam(db, req.auth!.userId, uuid(req.params.id));
      res.json(ok(out));
    }),
  );

  adminRouter.post(
    '/:id/publish',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const exam = await adminPublishExam(db, req.auth!.userId, uuid(req.params.id), 'PUBLISH', now());
      res.json(ok({ exam }));
    }),
  );

  adminRouter.post(
    '/:id/archive',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const exam = await adminPublishExam(db, req.auth!.userId, uuid(req.params.id), 'ARCHIVE', now());
      res.json(ok({ exam }));
    }),
  );

  adminRouter.patch(
    '/:id/leaderboard',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const exam = await adminToggleLeaderboard(
        db,
        req.auth!.userId,
        uuid(req.params.id),
        asObject(req.body),
        now(),
      );
      res.json(ok({ exam }));
    }),
  );

  adminRouter.post(
    '/:id/cover',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const out = await uploadExamCover(db, storage, req.auth!.userId, uuid(req.params.id), asObject(req.body));
      res.json(ok(out));
    }),
  );

  adminRouter.post(
    '/:id/question-image',
    canExamManage,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const ref = await uploadExamQuestionImage(db, storage, uuid(req.params.id), asObject(req.body));
      res.status(201).json(ok(ref));
    }),
  );

  adminRouter.get(
    '/:id/leaderboard',
    canExamRead,
    asyncRoute(async (req, res) => {
      const leaderboard = await getExamLeaderboard(db, uuid(req.params.id), now(), { isAdmin: true });
      res.set('Cache-Control', 'no-store').json(ok({ leaderboard }));
    }),
  );

  adminRouter.get(
    '/:id/attempts',
    canExamGrade,
    asyncRoute(async (req, res) => {
      const state = typeof req.query.state === 'string' ? req.query.state : undefined;
      const data = await adminListExamAttempts(db, uuid(req.params.id), now(), state);
      res.set('Cache-Control', 'no-store').json(ok(data));
    }),
  );

  adminRouter.get(
    '/:id/attempts/:attemptId',
    canExamGrade,
    asyncRoute(async (req, res) => {
      const attempt = await adminGetExamAttemptDetail(
        db,
        uuid(req.params.id),
        uuid(req.params.attemptId),
      );
      res.set('Cache-Control', 'no-store').json(ok({ attempt }));
    }),
  );

  adminRouter.post(
    '/:id/attempts/:attemptId/review',
    canExamGrade,
    ...adminWrites,
    asyncRoute(async (req, res) => {
      const attempt = await adminReviewExamAttempt(
        db,
        req.auth!.userId,
        uuid(req.params.id),
        uuid(req.params.attemptId),
        asObject(req.body),
        now(),
      );
      res.json(ok({ attempt }));
    }),
  );

  adminRouter.get(
    '/:id/export.csv',
    canExamManage,
    rateLimit('admin-export-csv', { windowSec: 60, max: 20 }),
    asyncRoute(async (req, res) => {
      const { attempts, truncated } = await adminExportExamAttempts(db, uuid(req.params.id), now());
      const csv = formatAttemptsCsv(attempts);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="exam-${req.params.id}-results.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      if (truncated) {
        res.setHeader('X-Export-Truncated', 'true');
      }
      res.send(csv);
    }),
  );

  return { publicRouter, studentRouter, adminRouter };
}
