-- Forward-only additive D1 migration: Standalone Comprehensive Exams (الامتحانات الشاملة)
-- Supports 7 question types (SINGLE_CHOICE, TRUE_FALSE, MULTI_SELECT, SHORT_ANSWER, ORDERING, MATCHING, ESSAY),
-- rich stimuli (passages, code snippets, R2 images), triple-timing (startsAt, endsAt, durationMinutes),
-- auto-submit, delayed results, flexible access/pricing (OPEN_FOR_GRADE, LINKED_COURSES, LINKED_PACKAGES, HYBRID),
-- wallet/coupon entitlements, and Admin-only / toggleable Honor Roll (leaderboardPublic default false).

CREATE TABLE IF NOT EXISTS "ComprehensiveExam" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "titleAr" TEXT NOT NULL,
  "titleEn" TEXT NOT NULL,
  "descriptionAr" TEXT NOT NULL,
  "descriptionEn" TEXT NOT NULL,
  "instructionsAr" TEXT NOT NULL DEFAULT '',
  "instructionsEn" TEXT NOT NULL DEFAULT '',
  "coverStorageKey" TEXT,
  "coverMime" TEXT,
  "coverUpdatedAt" DATETIME,
  "subjectId" TEXT,
  "teacherId" TEXT,
  "grade" TEXT,
  "term" INTEGER,
  "academicYear" TEXT,
  "requireGradeMatch" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "startsAt" DATETIME NOT NULL,
  "endsAt" DATETIME NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "maxAttempts" INTEGER NOT NULL DEFAULT 1,
  "passingScorePercent" INTEGER NOT NULL DEFAULT 50,
  "shuffleQuestions" BOOLEAN NOT NULL DEFAULT false,
  "shuffleChoices" BOOLEAN NOT NULL DEFAULT false,
  "resultReleaseMode" TEXT NOT NULL DEFAULT 'AFTER_END',
  "resultsReleaseAt" DATETIME,
  "showCorrectAnswers" BOOLEAN NOT NULL DEFAULT true,
  "showExplanations" BOOLEAN NOT NULL DEFAULT true,
  "leaderboardPublic" BOOLEAN NOT NULL DEFAULT false,
  "leaderboardLimit" INTEGER NOT NULL DEFAULT 10,
  "accessMode" TEXT NOT NULL DEFAULT 'OPEN_FOR_GRADE',
  "pricingMode" TEXT NOT NULL DEFAULT 'FREE',
  "pricePiastres" INTEGER NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 0,
  "content" TEXT NOT NULL DEFAULT '{}',
  "publishedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComprehensiveExam_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExam_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExam_slug_key" ON "ComprehensiveExam"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExam_coverStorageKey_key" ON "ComprehensiveExam"("coverStorageKey");
CREATE INDEX IF NOT EXISTS "ComprehensiveExam_status_startsAt_endsAt_idx" ON "ComprehensiveExam"("status", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "ComprehensiveExam_grade_status_idx" ON "ComprehensiveExam"("grade", "status");
CREATE INDEX IF NOT EXISTS "ComprehensiveExam_subjectId_status_idx" ON "ComprehensiveExam"("subjectId", "status");
CREATE INDEX IF NOT EXISTS "ComprehensiveExam_teacherId_status_idx" ON "ComprehensiveExam"("teacherId", "status");

CREATE TABLE IF NOT EXISTS "ComprehensiveExamCourseLink" (
  "examId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("examId", "courseId"),
  CONSTRAINT "ComprehensiveExamCourseLink_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ComprehensiveExam" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExamCourseLink_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ComprehensiveExamCourseLink_courseId_idx" ON "ComprehensiveExamCourseLink"("courseId");

CREATE TABLE IF NOT EXISTS "ComprehensiveExamPackageLink" (
  "examId" TEXT NOT NULL,
  "packageId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("examId", "packageId"),
  CONSTRAINT "ComprehensiveExamPackageLink_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ComprehensiveExam" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExamPackageLink_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "CoursePackage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ComprehensiveExamPackageLink_packageId_idx" ON "ComprehensiveExamPackageLink"("packageId");

CREATE TABLE IF NOT EXISTS "ComprehensiveExamVersion" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "examId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "totalPoints" INTEGER NOT NULL,
  "questionCount" INTEGER NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComprehensiveExamVersion_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ComprehensiveExam" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExamVersion_examId_version_key" ON "ComprehensiveExamVersion"("examId", "version");

CREATE TABLE IF NOT EXISTS "ComprehensiveExamEntitlement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "examId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "pricePiastres" INTEGER NOT NULL,
  "couponCode" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "grantedByUserId" TEXT,
  "revokedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComprehensiveExamEntitlement_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ComprehensiveExam" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExamEntitlement_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExamEntitlement_studentId_idempotencyKey_key" ON "ComprehensiveExamEntitlement"("studentId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "ComprehensiveExamEntitlement_examId_studentId_revokedAt_idx" ON "ComprehensiveExamEntitlement"("examId", "studentId", "revokedAt");
CREATE INDEX IF NOT EXISTS "ComprehensiveExamEntitlement_studentId_createdAt_idx" ON "ComprehensiveExamEntitlement"("studentId", "createdAt");

CREATE TABLE IF NOT EXISTS "ComprehensiveExamAttempt" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "examId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  "startedAt" DATETIME NOT NULL,
  "effectiveDeadlineAt" DATETIME NOT NULL,
  "submittedAt" DATETIME,
  "autoSubmitted" BOOLEAN NOT NULL DEFAULT false,
  "timeSpentSeconds" INTEGER,
  "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
  "draftRevision" INTEGER NOT NULL DEFAULT 1,
  "answers" TEXT NOT NULL DEFAULT '[]',
  "result" TEXT,
  "earnedPoints" REAL,
  "totalPoints" INTEGER NOT NULL,
  "scorePercent" INTEGER,
  "passed" BOOLEAN,
  "submitIdempotencyKey" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComprehensiveExamAttempt_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ComprehensiveExam" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExamAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ComprehensiveExamAttempt_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ComprehensiveExamVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExamAttempt_examId_studentId_attemptNumber_key" ON "ComprehensiveExamAttempt"("examId", "studentId", "attemptNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "ComprehensiveExamAttempt_studentId_submitIdempotencyKey_key" ON "ComprehensiveExamAttempt"("studentId", "submitIdempotencyKey");
CREATE INDEX IF NOT EXISTS "ComprehensiveExamAttempt_state_effectiveDeadlineAt_idx" ON "ComprehensiveExamAttempt"("state", "effectiveDeadlineAt");
CREATE INDEX IF NOT EXISTS "ComprehensiveExamAttempt_examId_state_attemptNumber_scorePercent_timeSpentSeconds_idx" ON "ComprehensiveExamAttempt"("examId", "state", "attemptNumber", "scorePercent", "timeSpentSeconds");
CREATE INDEX IF NOT EXISTS "ComprehensiveExamAttempt_studentId_examId_createdAt_idx" ON "ComprehensiveExamAttempt"("studentId", "examId", "createdAt");
