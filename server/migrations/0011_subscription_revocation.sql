-- Additive migration: admin subscription revocation state on Subscription.
-- Revoked rows are preserved for financial/audit history but excluded from
-- every student-facing dashboard, entitlement, playback, quota, announcement,
-- parent-report, and wallet subscriptions query.
ALTER TABLE "Subscription" ADD COLUMN "revokedAt" DATETIME;
ALTER TABLE "Subscription" ADD COLUMN "revokedByUserId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "revokedReason" TEXT;

CREATE INDEX IF NOT EXISTS "Subscription_studentId_revokedAt_idx" ON "Subscription"("studentId", "revokedAt");
CREATE INDEX IF NOT EXISTS "Subscription_courseId_revokedAt_idx" ON "Subscription"("courseId", "revokedAt");
