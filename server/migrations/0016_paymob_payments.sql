-- Paymob Unified Checkout payments table (ADR-0002 / D-015)
-- Forward-only additive D1 migration. Never rebuilds Purchase, PackagePurchase, or Subscription.

CREATE TABLE IF NOT EXISTS "PaymobPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "merchantOrderId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "couponCode" TEXT,
    "amountPiastres" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "intentionId" TEXT,
    "paymobTransactionId" TEXT,
    "purchaseId" TEXT,
    "failureReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "paidAt" DATETIME,
    CONSTRAINT "PaymobPayment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymobPayment_merchantOrderId_key" ON "PaymobPayment"("merchantOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "PaymobPayment_paymobTransactionId_key" ON "PaymobPayment"("paymobTransactionId");
CREATE INDEX IF NOT EXISTS "PaymobPayment_studentId_createdAt_idx" ON "PaymobPayment"("studentId", "createdAt");
CREATE INDEX IF NOT EXISTS "PaymobPayment_status_createdAt_idx" ON "PaymobPayment"("status", "createdAt");
