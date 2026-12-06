-- Additive migration: free preview lessons, promo coupons, and custom admin announcements
ALTER TABLE "Lesson" ADD COLUMN "isFreePreview" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "NotificationEvent" ADD COLUMN "customTitleAr" TEXT;
ALTER TABLE "NotificationEvent" ADD COLUMN "customTitleEn" TEXT;
ALTER TABLE "NotificationEvent" ADD COLUMN "customBodyAr" TEXT;
ALTER TABLE "NotificationEvent" ADD COLUMN "customBodyEn" TEXT;

CREATE TABLE IF NOT EXISTS "Coupon" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "discountType" TEXT NOT NULL,
    "discountValue" INTEGER NOT NULL,
    "maxRedemptions" INTEGER,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "courseId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "Coupon_code_key" ON "Coupon"("code");
CREATE INDEX IF NOT EXISTS "Coupon_active_expiresAt_idx" ON "Coupon"("active", "expiresAt");

CREATE TABLE IF NOT EXISTS "CouponRedemption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "couponId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "purchaseId" TEXT,
    "discountPiastres" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CouponRedemption_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CouponRedemption_couponId_studentId_key" ON "CouponRedemption"("couponId", "studentId");
CREATE INDEX IF NOT EXISTS "CouponRedemption_studentId_idx" ON "CouponRedemption"("studentId");
