-- Batch 3: Parent progress share links, synced lesson notes & bookmarks,
-- student referral loop, and timed-exam startedAt timestamps.

ALTER TABLE "AssessmentDraft" ADD COLUMN "startedAt" DATETIME;
ALTER TABLE "AssessmentSubmission" ADD COLUMN "startedAt" DATETIME;

CREATE TABLE IF NOT EXISTS "ParentReportToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "label" TEXT,
  "createdById" TEXT NOT NULL,
  "expiresAt" DATETIME NOT NULL,
  "revokedAt" DATETIME,
  "lastAccessedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ParentReportToken_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ParentReportToken_tokenHash_key" ON "ParentReportToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "ParentReportToken_studentId_revokedAt_expiresAt_idx" ON "ParentReportToken"("studentId", "revokedAt", "expiresAt");
CREATE INDEX IF NOT EXISTS "ParentReportToken_expiresAt_idx" ON "ParentReportToken"("expiresAt");

CREATE TABLE IF NOT EXISTS "LessonNote" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "timestampSeconds" INTEGER NOT NULL DEFAULT 0,
  "body" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LessonNote_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LessonNote_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LessonNote_studentId_lessonId_timestampSeconds_idx" ON "LessonNote"("studentId", "lessonId", "timestampSeconds");

CREATE TABLE IF NOT EXISTS "LessonBookmark" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LessonBookmark_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LessonBookmark_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LessonBookmark_studentId_lessonId_key" ON "LessonBookmark"("studentId", "lessonId");
CREATE INDEX IF NOT EXISTS "LessonBookmark_studentId_createdAt_idx" ON "LessonBookmark"("studentId", "createdAt");

CREATE TABLE IF NOT EXISTS "ReferralCode" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferralCode_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_studentId_key" ON "ReferralCode"("studentId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_code_key" ON "ReferralCode"("code");

CREATE TABLE IF NOT EXISTS "ReferralReward" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "referrerId" TEXT NOT NULL,
  "referredStudentId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "purchaseId" TEXT,
  "referrerRewardPiastres" INTEGER NOT NULL DEFAULT 0,
  "referredRewardPiastres" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "rewardedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferralReward_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralReward_referredStudentId_fkey" FOREIGN KEY ("referredStudentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralReward_referredStudentId_key" ON "ReferralReward"("referredStudentId");
CREATE INDEX IF NOT EXISTS "ReferralReward_referrerId_status_idx" ON "ReferralReward"("referrerId", "status");
CREATE INDEX IF NOT EXISTS "ReferralReward_referredStudentId_idx" ON "ReferralReward"("referredStudentId");
