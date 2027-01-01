-- Expand migration: Granular Sub-Admin & Super-Admin RBAC
-- Owner requirement: all existing ADMIN accounts become Super Admins with full access.

ALTER TABLE "User" ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "adminPreset" TEXT;
ALTER TABLE "User" ADD COLUMN "adminTitle" TEXT;
ALTER TABLE "User" ADD COLUMN "createdByUserId" TEXT;

CREATE TABLE "AdminPermissionGrant" (
    "userId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "grantedByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("userId", "permission"),
    CONSTRAINT "AdminPermissionGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AdminPermissionGrant_userId_idx" ON "AdminPermissionGrant"("userId");

UPDATE "User"
SET "isSuperAdmin" = true, "adminPreset" = 'SUPER_ADMIN'
WHERE "role" = 'ADMIN';
