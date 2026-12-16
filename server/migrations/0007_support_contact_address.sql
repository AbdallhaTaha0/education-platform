-- Additive migration: public Egyptian address for CBE / payment-gateway compliance
ALTER TABLE "SupportContact" ADD COLUMN "addressAr" TEXT;
ALTER TABLE "SupportContact" ADD COLUMN "addressEn" TEXT;
