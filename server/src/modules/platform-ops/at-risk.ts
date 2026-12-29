import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { adminRead } from './shared.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeEgyptPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('20') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `2${digits}`;
  if (digits.length >= 10) return digits;
  return null;
}

export function createAtRiskRouter(prisma: PrismaClient): Router {
  const router = Router();

  /**
   * Read-only admin radar listing active paid students who have 0 video view
   * sessions in the last `inactiveDays` OR an unpassed rejected/failed assessment.
   */
  router.get('/admin/ops/at-risk-students', ...adminRead, async (req, res, next) => {
    try {
      const rawDays = req.query['inactiveDays'];
      const inactiveDays =
        typeof rawDays === 'string' && /^\d+$/.test(rawDays)
          ? Math.max(3, Math.min(60, Number(rawDays)))
          : 7;
      const rawLimit = req.query['limit'];
      const limit =
        typeof rawLimit === 'string' && /^\d+$/.test(rawLimit)
          ? Math.max(1, Math.min(100, Number(rawLimit)))
          : 50;
      const rawPage = req.query['page'];
      const page =
        typeof rawPage === 'string' && /^\d+$/.test(rawPage)
          ? Math.max(1, Math.min(1000, Number(rawPage)))
          : 1;
      const offset = (page - 1) * limit;
      const rawCourseId = req.query['courseId'];
      let courseId: string | undefined;
      if (rawCourseId !== undefined && rawCourseId !== '') {
        if (typeof rawCourseId !== 'string' || !UUID_RE.test(rawCourseId)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid courseId.');
        }
        courseId = rawCourseId;
      }

      const now = new Date();
      const cutoff = new Date(now.getTime() - inactiveDays * 86_400_000);

      // Fast SQL path for real D1/SQLite: evaluates ALL active subscriptions (no 400-row silent cap)
      // using indexed NOT EXISTS + correlated counts and returns exact total + paginated slice.
      if (typeof prisma.$queryRaw === 'function') {
        const nowIso = now.toISOString();
        const cutoffIso = cutoff.toISOString();
        const courseFilterSql = courseId
          ? Prisma.sql`AND s."courseId" = ${courseId}`
          : Prisma.empty;

        type AtRiskSqlRow = {
          studentId: string;
          displayName: string;
          schoolYear: string | null;
          parentPhone: string | null;
          courseId: string;
          courseTitleAr: string | null;
          courseTitleEn: string | null;
          expiresAt: string | Date | number | null;
          isInactive: number | bigint;
          failedCount: number | bigint;
        };

        const baseCte = Prisma.sql`
          WITH active_pairs AS (
            SELECT
              s."studentId",
              s."courseId",
              MIN(s."startsAt") AS "startsAt",
              MAX(s."expiresAt") AS "expiresAt"
            FROM "Subscription" s
            INNER JOIN "User" u ON u."id" = s."studentId"
            WHERE s."revokedAt" IS NULL
              AND s."startsAt" <= ${nowIso}
              AND (s."expiresAt" IS NULL OR s."expiresAt" > ${nowIso})
              AND u."role" = 'STUDENT'
              AND u."disabledAt" IS NULL
              ${courseFilterSql}
            GROUP BY s."studentId", s."courseId"
          ),
          scored AS (
            SELECT
              ap."studentId",
              ap."courseId",
              ap."expiresAt",
              CASE
                WHEN ap."startsAt" <= ${cutoffIso}
                  AND NOT EXISTS (
                    SELECT 1 FROM "M10VideoViewSession" v
                    WHERE v."studentId" = ap."studentId"
                      AND v."courseId" = ap."courseId"
                      AND v."startedAt" >= ${cutoffIso}
                  )
                THEN 1 ELSE 0
              END AS "isInactive",
              (
                SELECT CAST(COUNT(*) AS INTEGER)
                FROM "AssessmentSubmission" sub
                INNER JOIN "Assessment" a ON a."id" = sub."assessmentId"
                INNER JOIN "Lesson" l ON l."id" = a."lessonId"
                INNER JOIN "CourseSection" cs ON cs."id" = l."sectionId"
                WHERE sub."studentId" = ap."studentId"
                  AND cs."courseId" = ap."courseId"
                  AND sub."state" IN ('INCORRECT', 'FAILED', 'REJECTED')
                  AND NOT EXISTS (
                    SELECT 1 FROM "AssessmentPass" p
                    WHERE p."studentId" = sub."studentId"
                      AND p."assessmentId" = sub."assessmentId"
                  )
              ) AS "failedCount"
            FROM active_pairs ap
          ),
          flagged AS (
            SELECT * FROM scored WHERE "isInactive" = 1 OR "failedCount" > 0
          )
        `;

        const [countRows, pageRows] = await Promise.all([
          prisma.$queryRaw<Array<{ total: number | bigint }>>(
            Prisma.sql`${baseCte} SELECT CAST(COUNT(*) AS INTEGER) AS "total" FROM flagged`,
          ),
          prisma.$queryRaw<AtRiskSqlRow[]>(
            Prisma.sql`${baseCte}
              SELECT
                f."studentId",
                u."displayName",
                sp."schoolYear",
                sp."parentPhone",
                f."courseId",
                c."titleAr" AS "courseTitleAr",
                c."titleEn" AS "courseTitleEn",
                f."expiresAt",
                f."isInactive",
                f."failedCount"
              FROM flagged f
              INNER JOIN "User" u ON u."id" = f."studentId"
              LEFT JOIN "StudentProfile" sp ON sp."userId" = f."studentId"
              LEFT JOIN "Course" c ON c."id" = f."courseId"
              ORDER BY (f."isInactive" + CASE WHEN f."failedCount" > 0 THEN 1 ELSE 0 END) DESC,
                       f."failedCount" DESC,
                       f."studentId" ASC
              LIMIT ${limit} OFFSET ${offset}`,
          ),
        ]);

        const total = Number(countRows[0]?.total ?? 0);
        const items = pageRows.map((row) => {
          const inactive = Number(row.isInactive) === 1;
          const failedCount = Number(row.failedCount ?? 0);
          const reasons: Array<'INACTIVE' | 'FAILED_ASSESSMENT'> = [];
          if (inactive) reasons.push('INACTIVE');
          if (failedCount > 0) reasons.push('FAILED_ASSESSMENT');
          const reasonText =
            inactive && failedCount > 0
              ? `لم يتابع الدروس منذ أكثر من ${inactiveDays} أيام ولديه ${failedCount} محاولة اختبار/واجب تحتاج مراجعة`
              : inactive
                ? `لم يشاهد دروس الكورس منذ أكثر من ${inactiveDays} أيام`
                : `لديه ${failedCount} محاولة اختبار/واجب تحتاج مراجعة وإعادة حل`;
          const courseTitleAr = row.courseTitleAr ?? '';
          const courseTitleEn = row.courseTitleEn ?? '';
          const messageAr = `السلام عليكم ولي أمر الطالب/ة ${row.displayName}، نود الاطمئنان من منصة فائق (FAYQ) بخصوص كورس "${courseTitleAr}". نلاحظ أنه ${reasonText}. نسعد بمتابعتكم ومساعدته في أي وقت.`;
          const waDigits = normalizeEgyptPhone(row.parentPhone);
          const whatsappUrl = waDigits
            ? `https://wa.me/${waDigits}?text=${encodeURIComponent(messageAr)}`
            : null;
          const expiresDate =
            row.expiresAt === null || row.expiresAt === undefined
              ? null
              : row.expiresAt instanceof Date
                ? row.expiresAt
                : new Date(row.expiresAt);
          return {
            studentId: row.studentId,
            displayName: row.displayName,
            schoolYear: row.schoolYear ?? null,
            courseId: row.courseId,
            courseTitleAr,
            courseTitleEn,
            parentPhone: row.parentPhone ?? null,
            whatsappUrl,
            messageAr,
            reasons,
            failedCount,
            expiresAt: expiresDate && !Number.isNaN(expiresDate.getTime()) ? expiresDate.toISOString() : null,
          };
        });

        res.json(ok({ inactiveDays, page, limit, total, items }));
        return;
      }

      const activeSubs = await prisma.subscription.findMany({
        where: {
          revokedAt: null,
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          ...(courseId ? { courseId } : {}),
          student: { role: 'STUDENT', disabledAt: null },
        },
        select: {
          studentId: true,
          courseId: true,
          startsAt: true,
          expiresAt: true,
          student: {
            select: {
              id: true,
              displayName: true,
              email: true,
              phone: true,
              studentProfile: { select: { schoolYear: true, parentPhone: true } },
            },
          },
        },
        take: 400,
      });

      const courseIds = [...new Set(activeSubs.map((s) => s.courseId))];
      const courseMap = new Map<string, { titleAr: string; titleEn: string }>();
      for (const idChunk of chunkForIn(courseIds, 2)) {
        const foundCourses = await prisma.course.findMany({
          where: { id: { in: idChunk } },
          select: { id: true, titleAr: true, titleEn: true },
        });
        for (const c of foundCourses) {
          courseMap.set(c.id, { titleAr: c.titleAr, titleEn: c.titleEn });
        }
      }

      const studentIds = [...new Set(activeSubs.map((s) => s.studentId))];
      if (studentIds.length === 0) {
        res.json(ok({ inactiveDays, total: 0, items: [] }));
        return;
      }

      const recentViews = new Map<string, Date>();
      const failedByPair = new Map<string, number>();
      const passedAssessments = new Set<string>();

      for (const idChunk of chunkForIn(studentIds, 3)) {
        const [views, passes, failures] = await Promise.all([
          prisma.m10VideoViewSession.findMany({
            where: {
              studentId: { in: idChunk },
              startedAt: { gte: cutoff },
              ...(courseId ? { courseId } : {}),
            },
            select: { studentId: true, courseId: true, startedAt: true },
          }),
          prisma.assessmentPass.findMany({
            where: { studentId: { in: idChunk } },
            select: { studentId: true, assessmentId: true },
          }),
          prisma.assessmentSubmission.findMany({
            where: {
              studentId: { in: idChunk },
              state: { in: ['INCORRECT', 'FAILED', 'REJECTED'] },
            },
            select: {
              studentId: true,
              assessmentId: true,
              assessment: { select: { lesson: { select: { section: { select: { courseId: true } } } } } },
            },
          }),
        ]);

        for (const v of views) {
          const key = `${v.studentId}:${v.courseId}`;
          const prev = recentViews.get(key);
          if (!prev || v.startedAt > prev) recentViews.set(key, v.startedAt);
        }
        for (const p of passes) {
          passedAssessments.add(`${p.studentId}:${p.assessmentId}`);
        }
        for (const f of failures) {
          if (passedAssessments.has(`${f.studentId}:${f.assessmentId}`)) continue;
          const fCourseId = f.assessment.lesson.section.courseId;
          if (courseId && fCourseId !== courseId) continue;
          const key = `${f.studentId}:${fCourseId}`;
          failedByPair.set(key, (failedByPair.get(key) ?? 0) + 1);
        }
      }

      const seenPair = new Set<string>();
      const items: Array<{
        studentId: string;
        displayName: string;
        schoolYear: string | null;
        courseId: string;
        courseTitleAr: string;
        courseTitleEn: string;
        parentPhone: string | null;
        whatsappUrl: string | null;
        messageAr: string;
        reasons: Array<'INACTIVE' | 'FAILED_ASSESSMENT'>;
        failedCount: number;
        expiresAt: string | null;
      }> = [];

      for (const sub of activeSubs) {
        const pairKey = `${sub.studentId}:${sub.courseId}`;
        if (seenPair.has(pairKey)) continue;
        seenPair.add(pairKey);

        const isOldEnough = sub.startsAt <= cutoff;
        const inactive = isOldEnough && !recentViews.has(pairKey);
        const failedCount = failedByPair.get(pairKey) ?? 0;
        if (!inactive && failedCount === 0) continue;

        const reasons: Array<'INACTIVE' | 'FAILED_ASSESSMENT'> = [];
        if (inactive) reasons.push('INACTIVE');
        if (failedCount > 0) reasons.push('FAILED_ASSESSMENT');

        const reasonText =
          inactive && failedCount > 0
            ? `لم يتابع الدروس منذ أكثر من ${inactiveDays} أيام ولديه ${failedCount} محاولة اختبار/واجب تحتاج مراجعة`
            : inactive
              ? `لم يشاهد دروس الكورس منذ أكثر من ${inactiveDays} أيام`
              : `لديه ${failedCount} محاولة اختبار/واجب تحتاج مراجعة وإعادة حل`;

        const courseMeta = courseMap.get(sub.courseId) ?? { titleAr: '', titleEn: '' };
        const messageAr = `السلام عليكم ولي أمر الطالب/ة ${sub.student.displayName}، نود الاطمئنان من منصة فائق (FAYQ) بخصوص كورس "${courseMeta.titleAr}". نلاحظ أنه ${reasonText}. نسعد بمتابعتكم ومساعدته في أي وقت.`;
        const waDigits = normalizeEgyptPhone(sub.student.studentProfile?.parentPhone);
        const whatsappUrl = waDigits
          ? `https://wa.me/${waDigits}?text=${encodeURIComponent(messageAr)}`
          : null;

        items.push({
          studentId: sub.studentId,
          displayName: sub.student.displayName,
          schoolYear: sub.student.studentProfile?.schoolYear ?? null,
          courseId: sub.courseId,
          courseTitleAr: courseMeta.titleAr,
          courseTitleEn: courseMeta.titleEn,
          parentPhone: sub.student.studentProfile?.parentPhone ?? null,
          whatsappUrl,
          messageAr,
          reasons,
          failedCount,
          expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
        });
      }

      items.sort((a, b) => b.reasons.length - a.reasons.length || b.failedCount - a.failedCount);

      res.json(
        ok({
          inactiveDays,
          total: items.length,
          items: items.slice(0, limit),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
