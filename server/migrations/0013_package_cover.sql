-- Add optional custom cover photo support to CoursePackage, reusing CourseCover (R2/bytes).
ALTER TABLE "CoursePackage" ADD COLUMN "coverId" TEXT REFERENCES "CourseCover"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "CoursePackage_coverId_idx" ON "CoursePackage"("coverId");
