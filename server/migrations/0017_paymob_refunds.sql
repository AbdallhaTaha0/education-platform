-- Forward-only additive D1 migration for Paymob full refund & void tracking (D-021 / T-032).
-- Never rebuilds PaymobPayment, Purchase, PackagePurchase, or Subscription.

ALTER TABLE "PaymobPayment" ADD COLUMN "refundedAt" DATETIME;
ALTER TABLE "PaymobPayment" ADD COLUMN "refundedAmountPiastres" INTEGER;
ALTER TABLE "PaymobPayment" ADD COLUMN "refundTransactionId" TEXT;
ALTER TABLE "PaymobPayment" ADD COLUMN "refundReason" TEXT;
ALTER TABLE "PaymobPayment" ADD COLUMN "refundedByUserId" TEXT;
