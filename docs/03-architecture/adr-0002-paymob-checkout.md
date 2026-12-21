---
owner: role-architect
status: approved
inputs:
  - docs/status/decision-log.md
  - docs/03-architecture/system-overview.md
  - docs/04-risk/threat-model.md
version: 1.0
date: 2026-12-21
---

# ADR-0002: Paymob Unified Checkout (Hosted Redirect) & Intention API

## Context
FAYQ (`fayqedu.com`) is onboarding with **Paymob Egypt** to accept online card (Visa, Mastercard, Meeza) and mobile wallet payments in EGP alongside its existing manual wallet recharge flow. The Owner approved **Option A** (`D-015`): implement compliance pages, a unified checkout page, and full backend Paymob integration behind a `PAYMOB_ENABLED` feature flag while Paymob completes initial website review.

## Decision
1. **Checkout Experience: Unified Checkout (Hosted Redirect)** via Paymob's modern Accept Intention API (`POST https://accept.paymob.com/v1/intention/`).
   - Server calls `/v1/intention/` with `Authorization: Token <PAYMOB_SECRET_KEY>`, server-computed integer `amount` in piastres, `currency: "EGP"`, `payment_methods` (configured integer integration IDs), `special_reference` (`merchantOrderId`), and `redirection_url` (`<APP_PUBLIC_URL>/#/checkout/result`).
   - Client redirects the browser to `https://accept.paymob.com/unifiedcheckout/?publicKey=<PAYMOB_PUBLIC_KEY>&clientSecret=<client_secret>`.
2. **PCI-DSS Scope: SAQ-A (Zero Card Data on FAYQ)**
   - FAYQ never collects, transmits, logs, or stores card PAN, expiry, or CVV.
   - Because checkout redirects to Paymob's hosted origin, existing strict `HTML_CSP` stays intact with zero external payment script/iframe relaxation.
3. **Source of Truth: HMAC-SHA512 Verified Webhook**
   - `POST /api/payments/paymob/webhook` is unauthenticated (no cookie/CSRF) and authenticated strictly by Paymob's canonical 20-field sorted concatenation HMAC-SHA512 (`crypto.timingSafeEqual`).
   - Browser redirect query parameters (`#/checkout/result`) are never trusted to grant entitlements; the result page polls `GET /api/payments/paymob/status/:merchantOrderId`.
4. **Concurrency & Crash-Safe Fulfillment (D1/SQLite)**
   - Forward-only additive migration `server/migrations/0016_paymob_payments.sql` creates `PaymobPayment` without rebuilding `Purchase`, `PackagePurchase`, or `Subscription`.
   - Webhook acquires `withEntityLocks(['paymob:' + merchantOrderId], ...)` via `MutexDurableObject`, asserts `amount_cents === payment.amountPiastres` and `currency === 'EGP'`, checks idempotency (`status === 'PAID'`), and fulfills `Purchase` + `Subscription` (for `COURSE_PLAN`) or `PackagePurchase` + `PackagePurchaseItem`s + `Subscription`s (for `PACKAGE`) using `deterministicPurchaseId`.
   - Zero synthetic wallet credit/debit ledger entries are created for external Paymob payments, keeping the manual wallet ledger strictly equal to real wallet balances.
5. **Rollout Gate**
   - `PAYMOB_ENABLED = "false"` in `wrangler.toml` until Paymob approves `fayqedu.com`, Sandbox tests pass, and secrets are set via `wrangler secret put`.

## Alternatives Considered
- **Paymob Pixel Embedded SDK (Rejected):** Requires relaxing `HTML_CSP` for third-party payment scripts/frames and increases client integration/maintenance surface before initial approval. Can be reconsidered later as an ADR amendment if inline checkout is needed.
- **Legacy Multi-Step Auth/Order/Payment-Key API (Rejected):** Superseded by Paymob's single-call Accept Intention API.

## Consequences
- **Positive:** Minimal PCI-DSS scope, unchanged CSP, safe feature-flagged deploy for immediate website audit, clean separation between wallet ledger and gateway payments.
- **Negative:** One redirect hop away from `fayqedu.com` during card entry; Paymob returns the user cleanly to `#/checkout/result`.
