-- Additive migration: optimistic concurrency version and soft claim lease for admin submission reviews
ALTER TABLE "AssessmentSubmission" ADD COLUMN "reviewVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AssessmentSubmission" ADD COLUMN "reviewClaimedById" TEXT;
ALTER TABLE "AssessmentSubmission" ADD COLUMN "reviewClaimExpiresAt" DATETIME;

CREATE INDEX IF NOT EXISTS "AssessmentSubmission_reviewClaimedById_reviewClaimExpiresAt_idx"
  ON "AssessmentSubmission"("reviewClaimedById", "reviewClaimExpiresAt");
