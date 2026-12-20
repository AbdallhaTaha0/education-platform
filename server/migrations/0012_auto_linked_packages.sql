-- Auto-Linked 3-Month Course Packages (T-017)
-- Forward-only D1 migration.
-- SAFETY:
--   1. CoursePackage and PackagePurchase use additive ALTER TABLE only (NEVER rebuilt),
--      preserving Subscription.packagePurchaseId ON DELETE CASCADE rows.
--   2. PackageMember and PackagePurchaseItem are leaf tables rebuilt to change PKs to
--      (packageId, position) and (purchaseId, position) with nullable courseId.
--   3. Timestamps use ISO-8601 UTC format per 0009_d1_hardening.sql (D1-05).

PRAGMA foreign_keys = OFF;

-- ============================================================================
-- 1. Additive columns on CoursePackage (NO table rebuild)
-- ============================================================================
ALTER TABLE "CoursePackage" ADD COLUMN "grade" TEXT;
ALTER TABLE "CoursePackage" ADD COLUMN "subjectId" TEXT REFERENCES "Subject" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CoursePackage" ADD COLUMN "teacherId" TEXT REFERENCES "Teacher" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CoursePackage" ADD COLUMN "academicYear" TEXT;
ALTER TABLE "CoursePackage" ADD COLUMN "term" INTEGER;
ALTER TABLE "CoursePackage" ADD COLUMN "mixedScope" BOOLEAN NOT NULL DEFAULT false;

-- ============================================================================
-- 2. Additive completion marker on PackagePurchase (Option B; NO table rebuild)
-- ============================================================================
ALTER TABLE "PackagePurchase" ADD COLUMN "completedAt" DATETIME;

-- ============================================================================
-- 3. Minimal cron cursor table
-- ============================================================================
CREATE TABLE IF NOT EXISTS "ReconcileState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- ============================================================================
-- 4. Backfill CoursePackage scope from earliest-month PackageMember course
-- ============================================================================
UPDATE "CoursePackage"
SET
    "grade" = (
        SELECT c."grade"
        FROM "PackageMember" pm
        JOIN "Course" c ON c."id" = pm."courseId"
        WHERE pm."packageId" = "CoursePackage"."id"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
        LIMIT 1
    ),
    "subjectId" = (
        SELECT c."subjectId"
        FROM "PackageMember" pm
        JOIN "Course" c ON c."id" = pm."courseId"
        WHERE pm."packageId" = "CoursePackage"."id"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
        LIMIT 1
    ),
    "teacherId" = (
        SELECT c."teacherId"
        FROM "PackageMember" pm
        JOIN "Course" c ON c."id" = pm."courseId"
        WHERE pm."packageId" = "CoursePackage"."id"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
        LIMIT 1
    ),
    "academicYear" = (
        SELECT c."academicYear"
        FROM "PackageMember" pm
        JOIN "Course" c ON c."id" = pm."courseId"
        WHERE pm."packageId" = "CoursePackage"."id"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
        LIMIT 1
    ),
    "term" = (
        SELECT c."term"
        FROM "PackageMember" pm
        JOIN "Course" c ON c."id" = pm."courseId"
        WHERE pm."packageId" = "CoursePackage"."id"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
        LIMIT 1
    ),
    "mixedScope" = CASE
        WHEN (
            SELECT COUNT(DISTINCT COALESCE(c."academicYear", '') || '|' || COALESCE(CAST(c."term" AS TEXT), ''))
            FROM "PackageMember" pm
            JOIN "Course" c ON c."id" = pm."courseId"
            WHERE pm."packageId" = "CoursePackage"."id"
        ) > 1 THEN 1
        ELSE 0
    END;

-- ============================================================================
-- 5. Backfill PackagePurchase.completedAt for all existing legacy purchases
-- ============================================================================
UPDATE "PackagePurchase"
SET "completedAt" = CASE
    WHEN instr("createdAt", ' ') = 11 THEN replace("createdAt", ' ', 'T') || '.000+00:00'
    ELSE "createdAt"
END
WHERE "completedAt" IS NULL;

-- ============================================================================
-- 6. Rebuild PackageMember (leaf table)
--    PK (packageId, courseId) -> (packageId, position)
--    courseId nullable with ON DELETE SET NULL
-- ============================================================================
CREATE TABLE "PackageMember_new" (
    "packageId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "teachingMonth" TEXT NOT NULL,
    "courseId" TEXT,
    "bindingMode" TEXT NOT NULL DEFAULT 'AUTO',
    "scopeException" BOOLEAN NOT NULL DEFAULT false,
    "legacyGrade" TEXT,
    "legacySubjectId" TEXT,
    "legacyTeacherId" TEXT,
    "legacyAcademicYear" TEXT,
    "legacyTerm" INTEGER,
    "boundAt" DATETIME,

    PRIMARY KEY ("packageId", "position"),
    CONSTRAINT "PackageMember_packageId_fkey"
        FOREIGN KEY ("packageId") REFERENCES "CoursePackage" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PackageMember_courseId_fkey"
        FOREIGN KEY ("courseId") REFERENCES "Course" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "PackageMember_new" (
    "packageId",
    "position",
    "teachingMonth",
    "courseId",
    "bindingMode",
    "scopeException",
    "legacyGrade",
    "legacySubjectId",
    "legacyTeacherId",
    "legacyAcademicYear",
    "legacyTerm",
    "boundAt"
)
SELECT
    pm."packageId",
    ROW_NUMBER() OVER (
        PARTITION BY pm."packageId"
        ORDER BY c."teachingMonth" ASC, pm."position" ASC
    ) AS "position",
    c."teachingMonth",
    pm."courseId",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN 'MANUAL'
        WHEN pm."courseId" = (
            SELECT c2."id"
            FROM "Course" c2
            WHERE c2."courseKind" = 'MONTHLY_EXPLANATION'
              AND c2."status" = 'PUBLISHED'
              AND c2."historical" = 0
              AND c2."revisionOwnerId" IS NULL
              AND c2."archivedAt" IS NULL
              AND c2."deletionRequestedAt" IS NULL
              AND c2."grade" = cp."grade"
              AND c2."subjectId" = cp."subjectId"
              AND c2."teacherId" = cp."teacherId"
              AND c2."academicYear" = cp."academicYear"
              AND c2."term" = cp."term"
              AND c2."teachingMonth" = c."teachingMonth"
            ORDER BY
              COALESCE(c2."firstPublicationAt", c2."publishedAt", c2."createdAt") ASC,
              (c2."publishedAt" IS NULL) ASC,
              c2."publishedAt" ASC,
              c2."createdAt" ASC,
              c2."id" ASC
            LIMIT 1
        ) THEN 'AUTO'
        ELSE 'MANUAL'
    END AS "bindingMode",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN 1
        ELSE 0
    END AS "scopeException",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN c."grade"
        ELSE NULL
    END AS "legacyGrade",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN c."subjectId"
        ELSE NULL
    END AS "legacySubjectId",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN c."teacherId"
        ELSE NULL
    END AS "legacyTeacherId",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN c."academicYear"
        ELSE NULL
    END AS "legacyAcademicYear",
    CASE
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN c."term"
        ELSE NULL
    END AS "legacyTerm",
    strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now') AS "boundAt"
FROM "PackageMember" pm
JOIN "CoursePackage" cp ON cp."id" = pm."packageId"
JOIN "Course" c ON c."id" = pm."courseId";

DROP TABLE "PackageMember";
ALTER TABLE "PackageMember_new" RENAME TO "PackageMember";

CREATE UNIQUE INDEX "PackageMember_packageId_teachingMonth_key"
    ON "PackageMember"("packageId", "teachingMonth");

CREATE UNIQUE INDEX "PackageMember_packageId_courseId_key"
    ON "PackageMember"("packageId", "courseId")
    WHERE "courseId" IS NOT NULL;

CREATE INDEX "PackageMember_teachingMonth_courseId_idx"
    ON "PackageMember"("teachingMonth", "courseId");

CREATE INDEX "PackageMember_courseId_idx"
    ON "PackageMember"("courseId");

-- ============================================================================
-- 7. Rebuild PackagePurchaseItem (leaf table)
--    PK (purchaseId, courseId) -> (purchaseId, position)
--    nullable courseId, titleAr, titleEn, immutable tuple snapshot, fulfilledAt, skipReason
-- ============================================================================
CREATE TABLE "PackagePurchaseItem_new" (
    "purchaseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "courseId" TEXT,
    "titleAr" TEXT,
    "titleEn" TEXT,
    "grade" TEXT,
    "subjectId" TEXT,
    "subjectNameAr" TEXT,
    "subjectNameEn" TEXT,
    "teacherId" TEXT,
    "teacherNameAr" TEXT,
    "teacherNameEn" TEXT,
    "academicYear" TEXT,
    "term" INTEGER,
    "teachingMonth" TEXT,
    "fulfilledAt" DATETIME,
    "skipReason" TEXT,

    PRIMARY KEY ("purchaseId", "position"),
    CONSTRAINT "PackagePurchaseItem_purchaseId_fkey"
        FOREIGN KEY ("purchaseId") REFERENCES "PackagePurchase" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "PackagePurchaseItem_new" (
    "purchaseId",
    "position",
    "courseId",
    "titleAr",
    "titleEn",
    "grade",
    "subjectId",
    "subjectNameAr",
    "subjectNameEn",
    "teacherId",
    "teacherNameAr",
    "teacherNameEn",
    "academicYear",
    "term",
    "teachingMonth",
    "fulfilledAt",
    "skipReason"
)
SELECT
    ppi."purchaseId",
    ppi."position",
    ppi."courseId",
    ppi."titleAr",
    ppi."titleEn",
    c."grade",
    COALESCE(ppi."subjectId", c."subjectId"),
    ppi."subjectNameAr",
    ppi."subjectNameEn",
    COALESCE(ppi."teacherId", c."teacherId"),
    ppi."teacherNameAr",
    ppi."teacherNameEn",
    c."academicYear",
    c."term",
    c."teachingMonth",
    CASE
        WHEN instr(pp."createdAt", ' ') = 11 THEN replace(pp."createdAt", ' ', 'T') || '.000+00:00'
        ELSE pp."createdAt"
    END AS "fulfilledAt",
    NULL AS "skipReason"
FROM "PackagePurchaseItem" ppi
JOIN "PackagePurchase" pp ON pp."id" = ppi."purchaseId"
LEFT JOIN "Course" c ON c."id" = ppi."courseId";

DROP TABLE "PackagePurchaseItem";
ALTER TABLE "PackagePurchaseItem_new" RENAME TO "PackagePurchaseItem";

CREATE UNIQUE INDEX "PackagePurchaseItem_purchaseId_teachingMonth_key"
    ON "PackagePurchaseItem"("purchaseId", "teachingMonth");

CREATE UNIQUE INDEX "PackagePurchaseItem_purchaseId_courseId_key"
    ON "PackagePurchaseItem"("purchaseId", "courseId")
    WHERE "courseId" IS NOT NULL;

CREATE INDEX "PackagePurchaseItem_fulfill_scan_idx"
    ON "PackagePurchaseItem"("grade", "subjectId", "teacherId", "academicYear", "term", "teachingMonth", "purchaseId", "position")
    WHERE "courseId" IS NULL AND "skipReason" IS NULL;

CREATE INDEX "PackagePurchaseItem_bound_unfulfilled_idx"
    ON "PackagePurchaseItem"("purchaseId", "position")
    WHERE "courseId" IS NOT NULL AND "fulfilledAt" IS NULL AND "skipReason" IS NULL;

-- ============================================================================
-- 8. New indexes on CoursePackage & PackagePurchase
-- ============================================================================
CREATE INDEX IF NOT EXISTS "CoursePackage_scope_status_idx"
    ON "CoursePackage"("grade", "subjectId", "teacherId", "academicYear", "term", "status");

CREATE INDEX IF NOT EXISTS "PackagePurchase_incomplete_createdAt_idx"
    ON "PackagePurchase"("createdAt")
    WHERE "completedAt" IS NULL;

-- ============================================================================
-- 9. Re-enable foreign keys and run integrity check
-- ============================================================================
PRAGMA foreign_key_check;
PRAGMA foreign_keys = ON;
