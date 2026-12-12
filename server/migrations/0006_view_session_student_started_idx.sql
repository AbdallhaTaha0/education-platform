-- Additive index for dashboard view-session queries filtered by studentId and ordered/bounded by startedAt
CREATE INDEX IF NOT EXISTS "M10VideoViewSession_studentId_startedAt_idx"
  ON "M10VideoViewSession"("studentId", "startedAt");
