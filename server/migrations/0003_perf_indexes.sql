-- Additive composite indexes for high-frequency queries and analytics on Cloudflare D1
CREATE INDEX IF NOT EXISTS "AssessmentSubmission_studentId_state_idx"
  ON "AssessmentSubmission"("studentId", "state");

CREATE INDEX IF NOT EXISTS "Subscription_courseId_expiresAt_idx"
  ON "Subscription"("courseId", "expiresAt");

CREATE INDEX IF NOT EXISTS "Subscription_expiresAt_idx"
  ON "Subscription"("expiresAt");

CREATE INDEX IF NOT EXISTS "LessonProgress_updatedAt_idx"
  ON "LessonProgress"("updatedAt");

CREATE INDEX IF NOT EXISTS "RechargeRequest_status_reviewedAt_idx"
  ON "RechargeRequest"("status", "reviewedAt");

CREATE INDEX IF NOT EXISTS "RechargeRequest_status_createdAt_idx"
  ON "RechargeRequest"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "RechargeRequest_studentId_createdAt_idx"
  ON "RechargeRequest"("studentId", "createdAt");

CREATE INDEX IF NOT EXISTS "CoursePackage_status_createdAt_idx"
  ON "CoursePackage"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "StudentProfile_schoolYear_idx"
  ON "StudentProfile"("schoolYear");

CREATE INDEX IF NOT EXISTS "NotificationAudience_eventId_materializedAt_idx"
  ON "NotificationAudience"("eventId", "materializedAt");

CREATE INDEX IF NOT EXISTS "NotificationInboxState_signalNextAttemptAt_idx"
  ON "NotificationInboxState"("signalNextAttemptAt");
