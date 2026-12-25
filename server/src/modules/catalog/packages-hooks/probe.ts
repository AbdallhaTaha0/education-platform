import { Prisma, type PrismaClient } from '@prisma/client';
import { INCOMPLETE_PURCHASE_GRACE_MS } from './shared.js';

/**
 * Canonical SQL probe fragment shared between worker.ts and hasPendingPackageReconcileWork (CR-07).
 * Includes scopeException legacy* tuple matching, bound-course tuple drift detection,
 * and excludes temporarily frozen buyers from the bound-unfulfilled probe (CR-02).
 */
export function packageReconcileProbeSql(now: Date, incompleteCutoff: Date): Prisma.Sql {
  return Prisma.sql`
    EXISTS(
      SELECT 1 FROM "PackageMember" pm
      JOIN "CoursePackage" cp ON cp."id" = pm."packageId"
      LEFT JOIN "Course" c ON c."id" = pm."courseId"
      WHERE cp."status" != 'ARCHIVED'
        AND (
          (pm."courseId" IS NULL AND pm."bindingMode" = 'MANUAL')
          OR (
            pm."courseId" IS NULL AND pm."bindingMode" = 'AUTO'
            AND EXISTS(
              SELECT 1 FROM "Course" c2
              WHERE c2."courseKind" = 'MONTHLY_EXPLANATION'
                AND c2."status" = 'PUBLISHED'
                AND c2."historical" = 0
                AND c2."revisionOwnerId" IS NULL
                AND c2."archivedAt" IS NULL
                AND c2."deletionRequestedAt" IS NULL
                AND c2."grade" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyGrade" ELSE cp."grade" END
                AND c2."subjectId" = CASE WHEN pm."scopeException" = 1 THEN pm."legacySubjectId" ELSE cp."subjectId" END
                AND c2."teacherId" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyTeacherId" ELSE cp."teacherId" END
                AND c2."academicYear" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyAcademicYear" ELSE cp."academicYear" END
                AND c2."term" = CASE WHEN pm."scopeException" = 1 THEN pm."legacyTerm" ELSE cp."term" END
                AND c2."teachingMonth" = pm."teachingMonth"
            )
          )
          OR (
            pm."courseId" IS NOT NULL AND (
              c."id" IS NULL
              OR c."courseKind" != 'MONTHLY_EXPLANATION'
              OR c."status" != 'PUBLISHED'
              OR c."historical" != 0
              OR c."revisionOwnerId" IS NOT NULL
              OR c."archivedAt" IS NOT NULL
              OR c."deletionRequestedAt" IS NOT NULL
              OR c."grade" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyGrade" ELSE cp."grade" END
              OR c."subjectId" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacySubjectId" ELSE cp."subjectId" END
              OR c."teacherId" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyTeacherId" ELSE cp."teacherId" END
              OR c."academicYear" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyAcademicYear" ELSE cp."academicYear" END
              OR c."term" IS NOT CASE WHEN pm."scopeException" = 1 THEN pm."legacyTerm" ELSE cp."term" END
              OR c."teachingMonth" IS NOT pm."teachingMonth"
            )
          )
        )
      LIMIT 1
    ) AS hasUnboundOrStalePkgSlot,
    EXISTS(
      SELECT 1 FROM "PackagePurchaseItem" ppi
      JOIN "PackagePurchase" pp ON pp."id" = ppi."purchaseId"
      WHERE pp."completedAt" IS NOT NULL
        AND ppi."skipReason" IS NULL
        AND (
          (
            ppi."courseId" IS NOT NULL
            AND ppi."fulfilledAt" IS NULL
            AND EXISTS(
              SELECT 1 FROM "User" u2
              WHERE u2."id" = pp."studentId"
                AND (
                  u2."disabledAt" IS NULL
                  OR pp."endsAt" <= ${now}
                  OR u2."disabledReason" = 'anonymized'
                  OR u2."email" LIKE '%@anonymized.invalid'
                )
            )
          )
          OR (
            ppi."courseId" IS NULL AND (
              pp."endsAt" <= ${now}
              OR EXISTS(
                SELECT 1 FROM "User" u
                WHERE u."id" = pp."studentId"
                  AND u."disabledAt" IS NOT NULL
                  AND (u."disabledReason" = 'anonymized' OR u."email" LIKE '%@anonymized.invalid')
              )
              OR EXISTS(
                SELECT 1 FROM "Course" c3
                WHERE c3."courseKind" = 'MONTHLY_EXPLANATION'
                  AND c3."status" = 'PUBLISHED'
                  AND c3."historical" = 0
                  AND c3."revisionOwnerId" IS NULL
                  AND c3."archivedAt" IS NULL
                  AND c3."deletionRequestedAt" IS NULL
                  AND c3."grade" = ppi."grade"
                  AND c3."subjectId" = ppi."subjectId"
                  AND c3."teacherId" = ppi."teacherId"
                  AND c3."academicYear" = ppi."academicYear"
                  AND c3."term" = ppi."term"
                  AND c3."teachingMonth" = ppi."teachingMonth"
              )
            )
          )
        )
      LIMIT 1
    ) AS hasPendingPkgFulfillment,
    EXISTS(
      SELECT 1 FROM "PackagePurchase"
      WHERE "completedAt" IS NULL AND "createdAt" < ${incompleteCutoff}
      LIMIT 1
    ) AS hasIncompletePkgPurchase
  `;
}

/**
 * Single D1 EXISTS(...) probe flags for the worker.ts 15-minute cost guard.
 * Zero DO calls occur when all three flags are 0.
 */
export async function hasPendingPackageReconcileWork(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<{
  hasUnboundOrStalePkgSlot: boolean;
  hasPendingPkgFulfillment: boolean;
  hasIncompletePkgPurchase: boolean;
}> {
  const incompleteCutoff = new Date(now.getTime() - INCOMPLETE_PURCHASE_GRACE_MS);
  const [row] = await prisma.$queryRaw<
    Array<{
      hasUnboundOrStalePkgSlot: number | bigint;
      hasPendingPkgFulfillment: number | bigint;
      hasIncompletePkgPurchase: number | bigint;
    }>
  >(Prisma.sql`SELECT ${packageReconcileProbeSql(now, incompleteCutoff)}`);
  return {
    hasUnboundOrStalePkgSlot: Number(row?.hasUnboundOrStalePkgSlot ?? 0) > 0,
    hasPendingPkgFulfillment: Number(row?.hasPendingPkgFulfillment ?? 0) > 0,
    hasIncompletePkgPurchase: Number(row?.hasIncompletePkgPurchase ?? 0) > 0,
  };
}
