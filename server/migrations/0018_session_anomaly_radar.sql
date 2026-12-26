-- Forward-only additive D1 migration: Session Anomaly Detection Radar
-- Adds privacy-safe session metadata columns to AuthSession and a
-- SessionAnomalyReview table for admin dismiss/warn/alert cooldown tracking.

ALTER TABLE "AuthSession" ADD COLUMN "deviceClass" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "deviceSignature" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "cfAsn" INTEGER;
ALTER TABLE "AuthSession" ADD COLUMN "cfCountry" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "cfCity" TEXT;

CREATE INDEX IF NOT EXISTS "AuthSession_userId_createdAt_idx" ON "AuthSession"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "SessionAnomalyReview" (
  "studentId" TEXT NOT NULL PRIMARY KEY,
  "dismissedUntil" DATETIME,
  "lastWarnedAt" DATETIME,
  "lastAlertedAt" DATETIME,
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SessionAnomalyReview_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SessionAnomalyReview_dismissedUntil_idx" ON "SessionAnomalyReview"("dismissedUntil");
