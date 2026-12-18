-- D1 Hardening Migration (D1-05, D1-20, D1-23)
-- 1. Seed singleton NotificationRollout row so subscription-expiry notifications work on fresh D1 deploys (D1-23).
INSERT OR IGNORE INTO "NotificationRollout" ("id", "installedAt")
VALUES (1, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'));

-- 2. Normalize space-separated CURRENT_TIMESTAMP values from 0008_user_legal_consent.sql to ISO-8601 T format (D1-05).
UPDATE "User"
SET "legalConsentAt" = replace("legalConsentAt", ' ', 'T') || '.000+00:00'
WHERE "legalConsentAt" IS NOT NULL AND instr("legalConsentAt", ' ') = 11;

-- 3. Drop exact/strict-prefix duplicate indexes to reduce D1 write overhead (D1-20).
DROP INDEX IF EXISTS "CourseSection_courseId_position_idx";
DROP INDEX IF EXISTS "Lesson_sectionId_position_idx";
DROP INDEX IF EXISTS "MediaMapping_assetId_idx";
DROP INDEX IF EXISTS "M10VideoViewSession_studentId_courseId_idx";

-- 4. Add missing indexes for hot/cron/admin query patterns (D1-20).
CREATE INDEX IF NOT EXISTS "AuditEvent_entityId_action_createdAt_idx"
  ON "AuditEvent"("entityId", "action", "createdAt");

CREATE INDEX IF NOT EXISTS "RechargeRequest_createdAt_id_idx"
  ON "RechargeRequest"("createdAt", "id");

CREATE INDEX IF NOT EXISTS "RechargeRequest_transferDate_idx"
  ON "RechargeRequest"("transferDate");

CREATE INDEX IF NOT EXISTS "AssessmentSubmission_state_createdAt_id_idx"
  ON "AssessmentSubmission"("state", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "PlaybackReference_status_terminationStatus_nextTerminationAt_id_idx"
  ON "PlaybackReference"("status", "terminationStatus", "nextTerminationAt", "id");

CREATE INDEX IF NOT EXISTS "Purchase_studentId_createdAt_id_idx"
  ON "Purchase"("studentId", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "AuthSession_userId_revokedAt_idx"
  ON "AuthSession"("userId", "revokedAt");
