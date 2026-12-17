-- Additive migration: server-enforced legal consent timestamp for new student accounts
ALTER TABLE "User" ADD COLUMN "legalConsentAt" DATETIME;
UPDATE "User" SET "legalConsentAt" = CURRENT_TIMESTAMP WHERE "legalConsentAt" IS NULL;
