-- Batch 2 performance indexes for hot lookups and nightly retention/cleanup crons.
CREATE INDEX IF NOT EXISTS "Course_coverId_idx" ON "Course"("coverId");
CREATE INDEX IF NOT EXISTS "AuthSession_revokedAt_idx" ON "AuthSession"("revokedAt");
CREATE INDEX IF NOT EXISTS "PlaybackReference_status_endedAt_idx" ON "PlaybackReference"("status", "endedAt");
CREATE INDEX IF NOT EXISTS "WalletLedgerEntry_refType_createdAt_idx" ON "WalletLedgerEntry"("refType", "createdAt");
CREATE INDEX IF NOT EXISTS "MediaMapping_status_createdAt_idx" ON "MediaMapping"("status", "createdAt");
