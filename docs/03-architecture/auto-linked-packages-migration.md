---
owner: role-data-engineer
status: review
inputs:
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/04-risk/auto-linked-packages-risk.md
  - server/prisma/schema.prisma
  - server/migrations/0009_d1_hardening.sql
  - server/migrations/0011_subscription_revocation.sql
version: 1.0
date: 2026-12-20
---

# Database & D1 Migration Plan: Auto-Linked 3-Month Course Packages (`T-016`)

## 1. Scope & Governance Gate

This document specifies the Prisma schema changes, forward-only Cloudflare D1 (SQLite) migration (`0012_auto_linked_packages.sql`), pre-flight anomaly checks, post-migration verification suite, and backup/restore rollback plan for Auto-Linked 3-Month Course Packages (`docs/02-specs/auto-linked-packages-spec.md` v1.1, `docs/04-risk/auto-linked-packages-risk.md` v1.1).

- **Tier 2 Gate (Design / Schema Approval):** Production schema changes and Tier 2 Option B (`PackagePurchase.completedAt`) require explicit Owner approval before editing `server/prisma/schema.prisma` or creating `server/migrations/0012_auto_linked_packages.sql`.
- **Tier 3 Gate (Production Apply):** Applying `0012_auto_linked_packages.sql` to production D1 requires a completed staging backup + restore rehearsal (`APK-13`) and explicit Owner approval in that session.
- **No code or migration files are modified by this deliverable.**

### 1.1 Safety & Foreign-Key Cascade Analysis

| Table | Change Type | Child FKs Referencing This Table | Cascade Risk & Safeguard |
| :--- | :--- | :--- | :--- |
| `CoursePackage` | **Additive `ALTER TABLE ADD COLUMN` only** (NO rebuild) | `PackageMember.packageId` (`ON DELETE CASCADE`) | Zero cascade risk; table is never dropped. |
| `PackagePurchase` | **Additive `ALTER TABLE ADD COLUMN` only** (NO rebuild) | `Subscription.packagePurchaseId` (`ON DELETE CASCADE`), `PackagePurchaseItem.purchaseId` (`ON DELETE CASCADE`) | **CRITICAL:** `PackagePurchase` MUST NEVER be table-rebuilt, or `DROP TABLE` could cascade-delete active `Subscription` rows. |
| `PackageMember` | **Table rebuild** (PK `(packageId, courseId)` -> `(packageId, position)`) | **None (leaf table)** | Zero child cascades. `courseId` FK changes from `ON DELETE CASCADE` to `ON DELETE SET NULL` so hard-deleting a `Course` preserves the 3-slot invariant (AC-03, AC-26). |
| `PackagePurchaseItem` | **Table rebuild** (PK `(purchaseId, courseId)` -> `(purchaseId, position)`) | **None (leaf table)** | Zero child cascades. Plain-string `courseId` snapshot (no FK to `Course`). |
| `Subscription` | **Unchanged** | None | `courseId` stays `NOT NULL`; `@@unique([packagePurchaseId, courseId])` already exists. |
| `ReconcileState` | **New table** (`CREATE TABLE IF NOT EXISTS`) | None | Tiny key/value cursor store for `*/15` cron sweeps; cursor loss is harmless. |

### 1.2 PII & Data Retention Classification

- **Zero new PII columns:** All added columns store academic catalog identifiers (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`), binding/fulfillment state (`bindingMode`, `scopeException`, `mixedScope`, `boundAt`, `completedAt`, `fulfilledAt`, `skipReason`), or cron cursor keys (`ReconcileState`).
- **Financial retention:** `PackagePurchase` and `PackagePurchaseItem` remain retained after student anonymization per `anonymizeStudent` (`User` is de-identified; `PackagePurchase.studentId` is an opaque UUID; no student name, email, phone, or national ID is duplicated onto package tables).

---

## 2. Exact Prisma Schema Changes (`server/prisma/schema.prisma`)

> **Prisma vs. SQLite partial index note:** Prisma's SQLite schema DSL does not natively express `WHERE ...` partial index predicates. Partial unique indexes and partial scan indexes are defined in `0012_auto_linked_packages.sql` and documented inline in `schema.prisma` comments (consistent with existing D1 hardening indexes in `0009_d1_hardening.sql`).
>
> **Additive nullable scope columns on `CoursePackage`:** Matching the existing `Course` model (`grade String?`, `subjectId String?`, `teacherId String?`, `academicYear String?`, `term Int?`), `CoursePackage` adds these 5 columns as nullable in SQLite DDL so `ALTER TABLE ADD COLUMN` works without rebuilding `CoursePackage` or violating FK constraints with dummy defaults. The migration backfills 100% of existing rows, post-migration verification asserts zero NULLs, and API/service validation requires all 5 fields on every create/update.

### 2.1 `Subject` & `Teacher` (reverse relations)

Add `packages CoursePackage[]` to both `Subject` and `Teacher`:

```prisma
model Subject {
  // ...existing fields unchanged...
  courses   Course[]
  packages  CoursePackage[]

  @@index([active, position])
}

model Teacher {
  // ...existing fields unchanged...
  courses   Course[]
  packages  CoursePackage[]

  @@index([active, position])
}
```

### 2.2 `CoursePackage` (additive columns & scope index)

```prisma
model CoursePackage {
  id            String          @id @default(uuid())
  titleAr       String
  titleEn       String
  descriptionAr String
  descriptionEn String
  grade         String?
  subjectId     String?
  subject       Subject?        @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  teacherId     String?
  teacher       Teacher?        @relation(fields: [teacherId], references: [id], onDelete: Restrict)
  academicYear  String?
  term          Int?
  mixedScope    Boolean         @default(false)
  status        String          @default("DRAFT")
  pricePiastres Int
  endsAt        DateTime
  version       Int             @default(1)
  createdAt     DateTime        @default(now())
  updatedAt     DateTime        @updatedAt
  members       PackageMember[]

  @@index([status, createdAt])
  @@index([grade, subjectId, teacherId, academicYear, term, status], map: "CoursePackage_scope_status_idx")
}
```

### 2.3 `PackageMember` (PK rebuild, nullable `courseId`, `onDelete: SetNull`)

Existing `@@id([packageId, courseId])` and `@@unique([packageId, position])` are replaced by `@@id([packageId, position])` (eliminating the redundant unique index) plus `@@unique([packageId, teachingMonth])` and a D1 partial unique index on `(packageId, courseId) WHERE courseId IS NOT NULL`.

```prisma
/// One monthly slot (position 1..3) inside a 3-month CoursePackage.
/// SQLite partial unique index in 0012_auto_linked_packages.sql:
///   UNIQUE("packageId", "courseId") WHERE "courseId" IS NOT NULL
model PackageMember {
  packageId          String
  package            CoursePackage @relation(fields: [packageId], references: [id], onDelete: Cascade)
  position           Int
  teachingMonth      String
  courseId           String?
  course             Course?       @relation(fields: [courseId], references: [id], onDelete: SetNull)
  bindingMode        String        @default("AUTO")
  scopeException     Boolean       @default(false)
  legacyGrade        String?
  legacySubjectId    String?
  legacyTeacherId    String?
  legacyAcademicYear String?
  legacyTerm         Int?
  boundAt            DateTime?

  @@id([packageId, position])
  @@unique([packageId, teachingMonth])
  @@index([teachingMonth, courseId])
  @@index([courseId])
}
```

### 2.4 `PackagePurchase` (additive `completedAt` only — NEVER rebuild)

```prisma
// Historical snapshots intentionally have no live package/course foreign keys.
// NEVER table-rebuild PackagePurchase: Subscription.packagePurchaseId has ON DELETE CASCADE.
// SQLite partial index in 0012_auto_linked_packages.sql (Option B):
//   INDEX "PackagePurchase_incomplete_createdAt_idx" ON "PackagePurchase"("createdAt") WHERE "completedAt" IS NULL
model PackagePurchase {
  id             String                @id @default(uuid())
  studentId      String
  student        User                  @relation(fields: [studentId], references: [id], onDelete: Cascade)
  packageId      String
  version        Int
  titleAr        String
  titleEn        String
  pricePiastres  Int
  endsAt         DateTime
  idempotencyKey String
  completedAt    DateTime?
  createdAt      DateTime              @default(now())
  items          PackagePurchaseItem[]
  subscriptions  Subscription[]

  @@unique([studentId, idempotencyKey])
  @@index([studentId, createdAt])
}
```

> **Tier 2 Option A fallback (Spec 16.1(c), Risk 7.3):** If the Owner chooses Option A (no `completedAt` column), omit `completedAt DateTime?`, its `ALTER TABLE` + backfill `UPDATE`, and `PackagePurchase_incomplete_createdAt_idx`.

### 2.5 `PackagePurchaseItem` (PK rebuild, nullable `courseId`/`titleAr`/`titleEn`, immutable tuple snapshot, `fulfilledAt`, `skipReason`)

- **`titleAr` / `titleEn` nullability policy:** Nullable (`String?`). `NULL` while a slot is unbound (`COMING_SOON` / `PENDING`), stamped with the bound course's localized `titleAr`/`titleEn` at purchase time (if already bound) or at fulfillment time (when bound). Never populated with synthetic placeholder strings.
- **`skipReason` terminal skip marker:** Nullable (`String?`), values `'ANONYMIZED'` or `'EXPIRED'` (or `NULL` when active/pending/temporarily frozen). Excluding `skipReason IS NOT NULL` from the partial fulfillment index prevents the `*/15` cron from re-scanning terminally skipped items indefinitely while still allowing temporarily frozen buyers (`User.disabledAt IS NOT NULL`, `skipReason IS NULL`) to be fulfilled if unfrozen before `PackagePurchase.endsAt`.
- **Immutable tuple columns (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`):** Nullable in DDL solely to preserve historical rows if a legacy item's `Course` was hard-deleted prior to migration (such legacy rows already have `fulfilledAt = purchase.createdAt` and never enter presale fulfillment). Application code MUST write non-null values for all 6 tuple fields on every new purchase and NEVER update them afterward (`APK-09`).

```prisma
/// Immutable 3-slot purchase snapshot. No live FK to Course.
/// SQLite partial indexes in 0012_auto_linked_packages.sql:
///   UNIQUE("purchaseId", "courseId") WHERE "courseId" IS NOT NULL
///   INDEX "PackagePurchaseItem_fulfill_scan_idx" ON ("courseId", "grade", "subjectId", "teacherId", "academicYear", "term", "teachingMonth") WHERE "courseId" IS NULL AND "skipReason" IS NULL
///   INDEX "PackagePurchaseItem_bound_unfulfilled_idx" ON ("purchaseId", "position") WHERE "courseId" IS NOT NULL AND "fulfilledAt" IS NULL AND "skipReason" IS NULL
model PackagePurchaseItem {
  purchaseId    String
  purchase      PackagePurchase @relation(fields: [purchaseId], references: [id], onDelete: Cascade)
  position      Int
  courseId      String?
  titleAr       String?
  titleEn       String?
  grade         String?
  subjectId     String?
  subjectNameAr String?
  subjectNameEn String?
  teacherId     String?
  teacherNameAr String?
  teacherNameEn String?
  academicYear  String?
  term          Int?
  teachingMonth String?
  fulfilledAt   DateTime?
  skipReason    String?

  @@id([purchaseId, position])
  @@unique([purchaseId, teachingMonth])
}
```

### 2.6 `ReconcileState` (new cursor table for `*/15` cron sweeps)

```prisma
/// Minimal key/value cursor store for */15 package reconciliation sweeps
/// (keys: "pkg.slotSweep", "pkg.fulfillSweep", "pkg.incompletePurchaseSweep").
/// Cursor loss is harmless: sweeps restart cleanly from the beginning.
model ReconcileState {
  key       String   @id
  value     String
  updatedAt DateTime @updatedAt
}
```

### 2.7 Required Prisma Query Identifier Updates (Code Gate Checklist)

Because the composite primary keys change, all existing Prisma queries referencing the old compound key names MUST be updated in the same release:
- `PackageMember`: `packageId_courseId` -> `packageId_position` (or `packageId_teachingMonth`)
- `PackagePurchaseItem`: `purchaseId_courseId` -> `purchaseId_position` (or `purchaseId_teachingMonth`)

---

## 3. Forward-Only D1 Migration Draft (`server/migrations/0012_auto_linked_packages.sql`)

**D1 execution conventions followed:**
- No explicit `BEGIN TRANSACTION` / `COMMIT` statements (Cloudflare D1 wraps each migration file automatically and rejects explicit transaction control in migration SQL).
- ISO-8601 UTC timestamps via `strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')` per `0009_d1_hardening.sql` (never bare `CURRENT_TIMESTAMP` in `INSERT`/`UPDATE`).
- `PRAGMA foreign_keys = OFF` before leaf-table rebuilds, `PRAGMA foreign_key_check` + `PRAGMA foreign_keys = ON` at completion.
- All batch queries at runtime stay within `<= 80` bound parameters (`d1-chunk.ts`, `APK-08`).

```sql
-- Auto-Linked 3-Month Course Packages (T-016)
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
        -- Legacy mixed-scope exception slots are always pinned MANUAL
        WHEN cp."mixedScope" = 1 AND (
            c."grade" IS NOT cp."grade"
            OR c."subjectId" IS NOT cp."subjectId"
            OR c."teacherId" IS NOT cp."teacherId"
            OR c."academicYear" IS NOT cp."academicYear"
            OR c."term" IS NOT cp."term"
        ) THEN 'MANUAL'
        -- Non-exception slot: AUTO iff current courseId equals deterministic RESOLVE(T(slot)), else MANUAL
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
--    nullable courseId, titleAr, titleEn; immutable tuple snapshot; fulfilledAt; skipReason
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
    ON "PackagePurchaseItem"("courseId", "grade", "subjectId", "teacherId", "academicYear", "term", "teachingMonth")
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
```

---

## 4. Pre-Flight Production Anomaly Queries (Read-Only)

Run these read-only queries against staging (and production immediately prior to the Tier 3 maintenance window). Every **BLOCKER** query MUST return `0` rows before applying `0012_auto_linked_packages.sql`.

```sql
-- PF-01 [BLOCKER]: Legacy CoursePackage rows without exactly 3 PackageMember rows
SELECT cp."id" AS "packageId", cp."status", COUNT(pm."courseId") AS "memberCount"
FROM "CoursePackage" cp
LEFT JOIN "PackageMember" pm ON pm."packageId" = cp."id"
GROUP BY cp."id", cp."status"
HAVING COUNT(pm."courseId") != 3;

-- PF-02 [BLOCKER]: PackageMember rows referencing missing Course or NULL tuple fields
SELECT pm."packageId", pm."position", pm."courseId",
       c."id" AS "foundCourseId", c."grade", c."subjectId", c."teacherId",
       c."academicYear", c."term", c."teachingMonth"
FROM "PackageMember" pm
LEFT JOIN "Course" c ON c."id" = pm."courseId"
WHERE c."id" IS NULL
   OR c."grade" IS NULL
   OR c."subjectId" IS NULL
   OR c."teacherId" IS NULL
   OR c."academicYear" IS NULL
   OR c."term" IS NULL
   OR c."teachingMonth" IS NULL;

-- PF-03 [BLOCKER]: Legacy packages whose members disagree on grade/subjectId/teacherId
--                  OR share duplicate teachingMonth values (would fail UNIQUE(packageId, teachingMonth))
SELECT pm."packageId",
       COUNT(DISTINCT c."grade") AS "distinctGrades",
       COUNT(DISTINCT c."subjectId") AS "distinctSubjects",
       COUNT(DISTINCT c."teacherId") AS "distinctTeachers",
       COUNT(DISTINCT c."teachingMonth") AS "distinctMonths"
FROM "PackageMember" pm
JOIN "Course" c ON c."id" = pm."courseId"
GROUP BY pm."packageId"
HAVING COUNT(DISTINCT c."grade") > 1
    OR COUNT(DISTINCT c."subjectId") > 1
    OR COUNT(DISTINCT c."teacherId") > 1
    OR COUNT(DISTINCT c."teachingMonth") != 3;

-- PF-04 [INFO — NOT A BLOCKER]: Legacy packages spanning differing academicYear/term
--                               (will be flagged mixedScope = true with scopeException slots)
SELECT pm."packageId",
       COUNT(DISTINCT c."academicYear") AS "distinctYears",
       COUNT(DISTINCT c."term") AS "distinctTerms"
FROM "PackageMember" pm
JOIN "Course" c ON c."id" = pm."courseId"
GROUP BY pm."packageId"
HAVING COUNT(DISTINCT c."academicYear") > 1
    OR COUNT(DISTINCT c."term") > 1;

-- PF-05 [BLOCKER]: Legacy PackagePurchaseItem rows with duplicate non-null teachingMonth
--                  within the same purchaseId (would fail UNIQUE(purchaseId, teachingMonth))
SELECT ppi."purchaseId", c."teachingMonth", COUNT(*) AS "dupCount"
FROM "PackagePurchaseItem" ppi
JOIN "Course" c ON c."id" = ppi."courseId"
WHERE c."teachingMonth" IS NOT NULL
GROUP BY ppi."purchaseId", c."teachingMonth"
HAVING COUNT(*) > 1;

-- PF-06 [INFO]: Legacy PackagePurchaseItem rows whose Course was already hard-deleted
--               (retained via LEFT JOIN with teachingMonth = NULL and fulfilledAt = purchase.createdAt)
SELECT ppi."purchaseId", ppi."position", ppi."courseId", ppi."titleEn"
FROM "PackagePurchaseItem" ppi
LEFT JOIN "Course" c ON c."id" = ppi."courseId"
WHERE c."id" IS NULL;

-- PF-07 [BASELINE COUNTS]: Record exact pre-migration counts for post-migration parity
SELECT 'CoursePackage' AS "tableName", COUNT(*) AS "rowCount" FROM "CoursePackage"
UNION ALL SELECT 'PackageMember', COUNT(*) FROM "PackageMember"
UNION ALL SELECT 'PackagePurchase', COUNT(*) FROM "PackagePurchase"
UNION ALL SELECT 'PackagePurchaseItem', COUNT(*) FROM "PackagePurchaseItem"
UNION ALL SELECT 'Subscription', COUNT(*) FROM "Subscription";
```

---

## 5. Post-Migration Verification Queries

Run immediately after `0012_auto_linked_packages.sql` completes (in staging rehearsal and production). Every assertion below must pass.

```sql
-- V-01 [PARITY]: Exact row count match against PF-07 (especially Subscription!)
SELECT 'CoursePackage' AS "tableName", COUNT(*) AS "rowCount" FROM "CoursePackage"
UNION ALL SELECT 'PackageMember', COUNT(*) FROM "PackageMember"
UNION ALL SELECT 'PackagePurchase', COUNT(*) FROM "PackagePurchase"
UNION ALL SELECT 'PackagePurchaseItem', COUNT(*) FROM "PackagePurchaseItem"
UNION ALL SELECT 'Subscription', COUNT(*) FROM "Subscription"
UNION ALL SELECT 'ReconcileState', COUNT(*) FROM "ReconcileState";

-- V-02 [3-SLOT INVARIANT]: Expect 0 rows (every package has exactly 3 slots at positions 1, 2, 3)
SELECT cp."id" AS "packageId", COUNT(pm."position") AS "slotCount",
       MIN(pm."position") AS "minPos", MAX(pm."position") AS "maxPos"
FROM "CoursePackage" cp
LEFT JOIN "PackageMember" pm ON pm."packageId" = cp."id"
GROUP BY cp."id"
HAVING COUNT(pm."position") != 3 OR MIN(pm."position") != 1 OR MAX(pm."position") != 3;

-- V-03 [BACKFILL COMPLETENESS]: Expect 0 rows across all checks
SELECT 'CoursePackage_null_scope' AS "checkName", COUNT(*) AS "badRows"
FROM "CoursePackage"
WHERE "grade" IS NULL OR "subjectId" IS NULL OR "teacherId" IS NULL
   OR "academicYear" IS NULL OR "term" IS NULL
UNION ALL
SELECT 'PackagePurchase_null_completedAt', COUNT(*)
FROM "PackagePurchase"
WHERE "completedAt" IS NULL
UNION ALL
SELECT 'PackageMember_null_month_or_mode', COUNT(*)
FROM "PackageMember"
WHERE "teachingMonth" IS NULL OR "bindingMode" NOT IN ('AUTO', 'MANUAL')
UNION ALL
SELECT 'PackageMember_scopeException_inconsistent', COUNT(*)
FROM "PackageMember"
WHERE ("scopeException" = 1 AND ("bindingMode" != 'MANUAL' OR "legacyAcademicYear" IS NULL OR "legacyTerm" IS NULL))
   OR ("scopeException" = 0 AND ("legacyGrade" IS NOT NULL OR "legacyAcademicYear" IS NOT NULL))
UNION ALL
SELECT 'PackagePurchaseItem_null_fulfilledAt', COUNT(*)
FROM "PackagePurchaseItem"
WHERE "fulfilledAt" IS NULL;

-- V-04 [FOREIGN KEY INTEGRITY]: Expect 0 rows returned
PRAGMA foreign_key_check;

-- V-05 [INDEX PRESENCE]: Expect all 10 expected indexes present
SELECT "name", "tbl_name", "sql"
FROM "sqlite_master"
WHERE "type" = 'index'
  AND "name" IN (
      'CoursePackage_scope_status_idx',
      'PackageMember_packageId_teachingMonth_key',
      'PackageMember_packageId_courseId_key',
      'PackageMember_teachingMonth_courseId_idx',
      'PackageMember_courseId_idx',
      'PackagePurchase_incomplete_createdAt_idx',
      'PackagePurchaseItem_purchaseId_teachingMonth_key',
      'PackagePurchaseItem_purchaseId_courseId_key',
      'PackagePurchaseItem_fulfill_scan_idx',
      'PackagePurchaseItem_bound_unfulfilled_idx'
  )
ORDER BY "tbl_name", "name";

-- V-06 [QUERY PLAN SPOT-CHECKS]: Verify indexed SEARCH (no full table SCAN)
EXPLAIN QUERY PLAN
SELECT "purchaseId", "position"
FROM "PackagePurchaseItem"
WHERE "courseId" IS NULL AND "skipReason" IS NULL
  AND "grade" = 'FIRST_SECONDARY' AND "subjectId" = 'sub-1' AND "teacherId" = 'tch-1'
  AND "academicYear" = '2026/2027' AND "term" = 1 AND "teachingMonth" = '2026-10'
ORDER BY "purchaseId" ASC, "position" ASC
LIMIT 25;

EXPLAIN QUERY PLAN
SELECT "packageId", "position"
FROM "PackageMember"
WHERE "courseId" = 'course-1';

EXPLAIN QUERY PLAN
SELECT "id"
FROM "PackagePurchase"
WHERE "completedAt" IS NULL AND "createdAt" < '2026-12-20T00:00:00.000+00:00'
LIMIT 25;
```

---

## 6. Rollback & Backup/Restore Rehearsal Plan (`APK-13`)

### 6.1 Honest Rollback Statement

- **In-place down-migration is NOT possible.** Changing the primary keys of `PackageMember` and `PackagePurchaseItem` and making `courseId` nullable is non-reversible in place once any unbound slot (`courseId IS NULL`) or presale purchase exists.
- **Previous Worker release is NOT backward-compatible** after `0012_auto_linked_packages.sql` applies (old Prisma client queries `packageId_courseId` / `purchaseId_courseId` and assumes non-null `courseId`).
- **Rollback mechanism = Cloudflare D1 Time Travel restore (or encrypted SQL backup restore) + redeploying the previous Worker bundle.** Any writes occurring between migration apply and rollback are lost on restore; therefore, production cutover MUST run during a brief coordinated maintenance window with immediate post-migration verification before reopening student/admin traffic.

### 6.2 Mandatory Pre-Production Staging Rehearsal (Blocks Tier 3 Production Approval)

`APK-13` residual risk remains **High** until all 6 rehearsal steps below are executed in staging and logged by `role-devops-sre` / `role-data-engineer`:

1. **Snapshot & Bookmark:** Capture a fresh encrypted D1 export (`wrangler d1 export <staging-db> --remote --output <encrypted-path>`) and record the pre-migration Cloudflare D1 Time Travel bookmark (`wrangler d1 time-travel info <staging-db>`).
2. **Pre-Flight Check:** Execute `PF-01` through `PF-07` against staging; confirm zero blockers and record baseline counts.
3. **Forward Apply:** Apply `0012_auto_linked_packages.sql` via `wrangler d1 migrations apply <staging-db> --remote`.
4. **Post-Migration Verification:** Execute `V-01` through `V-06`; verify exact `Subscription` count parity, 0 `PRAGMA foreign_key_check` rows, 0 backfill errors, all 10 indexes present, and indexed `EXPLAIN QUERY PLAN` output.
5. **Rollback Rehearsal:** Restore the staging D1 database to the pre-migration bookmark (`wrangler d1 time-travel restore <staging-db> --bookmark=<bookmark>`), re-run `PF-07` + `PRAGMA foreign_key_check`, and verify full pre-migration parity and restore duration (RTO).
6. **Re-Apply & Record Evidence:** Re-apply `0012_auto_linked_packages.sql` to staging for QA/integration testing, and attach the rehearsal log (bookmarks, counts, restore duration, query plans) to the Tier 3 production approval request.

### 6.3 Production Cutover Sequence (After Tier 3 Owner Approval)

1. Take fresh encrypted production D1 export + record D1 Time Travel bookmark.
2. Run `PF-01`..`PF-07` on production (abort if any blocker > 0).
3. Enter brief maintenance window (pause mutating traffic / cron).
4. Apply `0012_auto_linked_packages.sql` to production D1.
5. Run `V-01`..`V-06` (if any check fails, immediately execute D1 Time Travel restore to step 1 bookmark and keep previous Worker live).
6. Deploy new Worker bundle containing the updated Prisma client and auto-linked packages code.
7. Exit maintenance window and monitor `audit_write_failed`, `5xx`, and cron reconcile telemetry.
