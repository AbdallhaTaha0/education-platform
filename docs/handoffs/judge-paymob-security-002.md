---
owner: role-judge
status: rejected
inputs:
  - docs/status/BACKLOG.md
  - docs/status/STATUS.md
  - docs/03-architecture/adr-0002-paymob-checkout.md
  - docs/04-risk/threat-model.md
  - docs/handoffs/judge-paymob-checkout-001.md
version: 1.0
date: 2026-12-21
---

# Judge Security Audit Verdict: Payment Gate Post-Refactor (`T-030`)

## Verdict: **`REJECTED`**

- **Iteration:** `1` (post-refactor security audit following `D-017`–`D-019`)
- **Audited Target:** `main @ 0990d38` (live Worker Version ID `f03cd98a-e9ac-4bdf-b3e0-7706fe84f615`, `PAYMOB_ENABLED = "false"`)
- **Live Exposure Note:** Paymob live charges are currently gated off (`PAYMOB_ENABLED = "false"`, `PAYMOB_HMAC_SECRET` unset → webhook returns `503`), so there is **0 Blocker** live card-payment compromise. However, under Company OS `role-judge` rules (`0` Blockers **and** `0` Majors required for `ACCEPTED`), **3 Major** defects/gaps require rework before flipping `PAYMOB_ENABLED = "true"` or marking the payment gate fully hardened.
- **Blockers:** `0`
- **Majors:** `3` (`SEC-01`, `SEC-02`, `SEC-03`)
- **Minors (Non-Blocking):** `3` (`SEC-04`, `SEC-05`, `SEC-06`)

## Six-Dimension Rubric Assessment

| Dimension | Score / Status | Summary |
| :--- | :--- | :--- |
| 1. Best Practices & Standards Compliance | **Needs Rework** | Core Paymob module follows clean layering, rate-limit classification, and secret isolation, but `startPaymobCheckout` omits `rejectUnknownFields` used across `wallet` endpoints, and `CheckoutPage` mishandles the API error field name. |
| 2. Zero Unmitigated Risk | **Needs Rework** | PCI-DSS SAQ-A, HMAC-SHA512 (`timingSafeEqual`), CSP, CSRF/Origin, IDOR, amount/currency checks, secrets, and prod dependency audits are solid. However, dormant manual-recharge API routes (`POST /api/wallet/recharge-requests` with `8mb` body limit) remain reachable despite UI removal (`SEC-03`), and Paymob skips grade-mismatch and presale coverage guards (`SEC-02`). |
| 3. Zero Defects & Complete Verification | **Needs Rework** | All payment/security unit tests and D1 integration tests pass, **but** code inspection uncovered a real runtime bug in `CheckoutPage.tsx:355` (`targetGrade` vs `courseGrade`/`packageGrade`) that breaks `GradeMismatchConfirmDialog` (`SEC-01`). |
| 4. Zero Duplication (DRY) | **Pass (with note)** | Reuses `computeCouponDiscount`, `deterministicPurchaseId`, `loadPackageWithMembers`, `isSlotBindingValid`, `fulfillItem`, and `grantReferralRewardIfEligible`. `resolveDiscount` / package coverage logic should be aligned with `wallet/purchase/*`. |
| 5. Clean, Minimal Craftsmanship | **Pass** | Concise, readable modules; zero card-data bloat; dead manual-recharge API endpoints should be gated cleanly (`SEC-03`). |
| 6. Definition of Done & Traceability | **Needs Rework** | `T-030` evidence and YAML frontmatter complete; rework required for `SEC-01`–`SEC-03` before `ACCEPTED`. |

## Executed Verification Checks

| Command / Check | Exit Code | Result |
| :--- | :--- | :--- |
| `npx vitest run tests/unit/paymob-hmac.test.ts tests/unit/security-route-surface.test.ts tests/unit/rate-limit-scopes.test.ts tests/unit/seo-public.test.ts tests/unit/wp-p2-2-outline-and-google-login.test.ts` | `0` | **PASS** — `5/5` files, `472/472` tests (`security-route-surface` `392`, `seo-public` `61`, `wp-p2-2-outline-and-google-login` `10`, `paymob-hmac` `5`, `rate-limit-scopes` `4`) |
| `npx vitest run tests/integration/paymob-d1.test.ts tests/integration/coupon-d1.test.ts tests/integration/wallet-integrity.test.ts` | `1` (Postgres env missing for legacy file) | **PASS on D1 suites** — `paymob-d1.test.ts` `8/8` (`2296 ms`), `coupon-d1.test.ts` `5/5` (`35674 ms`). `wallet-integrity.test.ts` (`2` skipped) requires legacy PostgreSQL `DATABASE_URL` and is not a D1 suite. |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact server/src/modules/payments` | `0` | **PASS** — `no leaks found` (`35.17 KB`) |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact client/src/features/purchase` | `0` | **PASS** — `no leaks found` (`133.26 KB`) |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact server/src/modules/wallet` | `0` | **PASS** — `no leaks found` (`133.76 KB`) |
| `gitleaks git --config .gitleaks.toml --no-banner --redact --log-opts="HEAD~15..HEAD"` | `0` | **PASS** — `15 commits scanned`, `no leaks found` |
| `node scripts/audit-server-prod.mjs` | `0` | **PASS** — no unallowlisted High/Critical server prod vulns (only CLI-only `GHSA-7589-6fvf-x4pw` / `effect`, allowlisted until `2027-03-31`) |
| `npm --prefix client audit --omit=dev --audit-level=high` | `0` | **PASS** — `0 vulnerabilities` |

*(Note: Passing multiple positional paths to `gitleaks dir` caused it to fall back to scanning `.`, reporting 10 pre-existing untracked `.wrangler/tmp` `CLEARKEY_UUID` matches; scanning each directory individually and scanning git history all reported `0` leaks.)*

## Confirmed Strong Security Controls

- **PCI-DSS SAQ-A & Redirect Integrity:** `createPaymobIntention` (`server/src/modules/payments/client.ts:98-100`) constructs `checkoutUrl` strictly from server-configured `cfg.apiBase` (`https://accept.paymob.com`), never from response JSON. Zero card fields exist in UI, API, D1, or logs; strict `HTML_CSP` in `server/src/modules/seo/router.ts:112-113` is intact.
- **Webhook Authenticity & Amount Binding:** Canonical 20-field HMAC-SHA512 (`server/src/modules/payments/hmac.ts:4-72`) enforces 128-hex format and uses `crypto.timingSafeEqual`. `handlePaymobWebhook` fails closed (`503`) when `PAYMOB_HMAC_SECRET` is unset, returns `401 INVALID_PAYMOB_HMAC` before any DB write, and asserts `amount_cents === payment.amountPiastres && currency === payment.currency` (`service.ts:618-632`).
- **Auth, CSRF, Origin & IDOR Protection:** `POST /api/payments/paymob/intention` enforces `requireOrigin`, `requireAuth`, `requireStudent`, `requireSessionCsrf`, and `rateLimit('paymob-intention', 15/60s)` (`routes.ts:28, 46-49`). `GET /api/payments/paymob/status/:merchantOrderId` enforces `requireAuth`, `requireStudent`, and ownership (`payment.studentId !== studentId` → `404`, `service.ts:708-710`). `CheckoutResultPage.tsx` never trusts query params (`success=true`).
- **Crash-Safe Idempotency (`HIGH-1`):** `MutexDurableObject` lock (`paymob:<merchantOrderId>`), unique `merchantOrderId` & `paymobTransactionId`, `deterministicPurchaseId`, and `fulfillPaidPackage` leaving `completedAt: null` until all 3 `PackagePurchaseItem` rows exist (`service.ts:431-500`).
- **Rate Limits:** `paymob-intention` (`15/60s` DO) and `paymob-webhook` (`120/60s` DO) are explicitly classified and isolated in `server/src/infra/rate-limit-scopes.ts:48-55`.

## Severity-Ranked Findings

| ID | Severity | Location | Finding | Required / Suggested Fix |
| :--- | :--- | :--- | :--- | :--- |
| **`SEC-01`** | **Major** | `client/src/features/purchase/pages/CheckoutPage.tsx:354-355` vs `server/src/modules/wallet/purchase/service.ts:215` & `server/src/modules/wallet/purchase/packages.ts:516-517` | **Incomplete `HIGH-2` fix — broken `GradeMismatchConfirmDialog` trigger:** `CheckoutPage.tsx:355` reads `err.details?.['targetGrade']`, but `purchaseCourse` returns `courseGrade` and `purchasePackage` returns `packageGrade`. Neither returns `targetGrade`, so `tg` is always `null` and the confirmation dialog can never open on cross-grade free/wallet-credit checkout (falling through to a generic error). | Read `err.details?.['courseGrade'] ?? err.details?.['packageGrade'] ?? err.details?.['targetGrade']` in `CheckoutPage.tsx:355`, matching `PackagePage.tsx:196`. Add client tests asserting the dialog opens for both course and package `GRADE_MISMATCH_CONFIRMATION_REQUIRED` errors. |
| **`SEC-02`** | **Major** | `server/src/modules/payments/service.ts:75-252` & `client/src/features/purchase/api/paymob.ts:36-49` | **Missing validation & guard parity on `startPaymobCheckout`:** Unlike `purchaseCourse`/`purchasePackage`, `startPaymobCheckout` (1) does **not** call `rejectUnknownFields` on `req.body`, (2) does **not** enforce `checkGradeMismatch` / `GRADE_MISMATCH_CONFIRMATION_REQUIRED` server-side (students can pay real money via Paymob for a wrong-grade course/package with zero confirmation), and (3) does **not** check presale package coverage (`evaluateCoverage` / prior `PackagePurchaseItem` tuples) when upcoming slots exist, allowing duplicate Paymob purchases of the same presale package. | Add `rejectUnknownFields` (`targetType`, `targetId`, `couponCode`, `confirmGradeMismatch`), enforce `checkGradeMismatch` (forward `confirmGradeMismatch` from `CheckoutPage.tsx:346-350`), and check prior covering `PackagePurchase` rows for packages with upcoming slots. Add D1 integration tests for all three guards. |
| **`SEC-03`** | **Major** | `server/src/modules/wallet/routes/student.ts:36-38, 123-174` & `server/src/app.ts:107` | **Dormant manual-recharge API surface still active:** Student `#/wallet/recharge` UI routing was disabled (`302` → `/courses`) and manual-verification copy was removed (`D-017`/`D-018`), yet `POST /api/wallet/recharge-requests` (still granted the `8mb` JSON parser override in `app.ts:107`), `GET /api/wallet/instructions`, and `GET /api/wallet/payment-settings/instapay/qr` remain mounted. If `InstaPaySettings`/`VodafoneCashSettings` DB rows or legacy env channels are enabled, any authenticated student can bypass the UI and submit unmonitored manual recharge requests / upload 8 MB receipts. | Gate `POST /api/wallet/recharge-requests`, `GET /api/wallet/instructions`, and `GET /api/wallet/payment-settings/instapay/qr` behind an explicit server flag (default disabled → `410`/`503 MANUAL_RECHARGE_DISABLED`) and disable the `8mb` body-parser exemption for `/wallet/recharge-requests` when off (keep read-only `GET /recharge-requests` history if needed). Add a route test verifying fail-closed behavior. |
| **`SEC-04`** | **Minor** | `server/src/modules/payments/service.ts:53-55, 329-333, 470-493` | **Coupon cap race & retry double-increment risk:** Two concurrent Paymob checkouts for the final use of a capped coupon can both pass `startPaymobCheckout` and fulfill after capture. In `fulfillPaidCoursePlan` (`service.ts:329-331`), `UPDATE "Coupon" SET redeemedCount = redeemedCount + 1` executes before `purchase.create` without checking `existingRedemption`, risking a double-increment on webhook retry after a transient failure. Also, `discountPiastres` is recomputed from current plan/coupon rows rather than snapshotted on `PaymobPayment`. | Move the `Coupon` increment after `purchase.create` (matching `fulfillPaidPackage`), consider snapshotting `discountPiastres` on `PaymobPayment` in a future migration, and optionally reserve pending slots if strict hard caps are required. |
| **`SEC-05`** | **Minor** | `server/src/modules/payments/service.ts:527, 574-604` & `server/src/modules/payments/routes.ts:46-65` | **Post-paid refund/void deduplication, server policy check, and webhook drain doc:** Repeated refund/void webhooks write duplicate `PAYMOB_PAYMENT_REFUNDED_OR_VOIDED` `AuditEvent`s while leaving `status = 'PAID'` and access active pending manual admin review. `startPaymobCheckout` does not verify `acceptedPolicies === true` or `student.legalConsentAt` server-side. `handlePaymobWebhook` checks `!cfg.hmacSecret` (not `!cfg.enabled`), which is safe for in-flight draining once configured but undocumented in `threat-model.md`. | Deduplicate refund/void handling (record refund event / trigger admin notification), enforce `acceptedPolicies` or `legalConsentAt` in `startPaymobCheckout`, and document webhook drain behavior in `docs/04-risk/threat-model.md`. |
| **`SEC-06`** | **Minor** | `server/migrations/0016_paymob_payments.sql`, `.gitleaks.toml` | **Housekeeping:** `EXPIRED` status exists in client types but no cron job marks stale `PENDING` rows expired. `.gitleaks.toml` does not ignore untracked `.wrangler/tmp/`, causing false positives if `gitleaks dir` scans `.`. | Add `.wrangler/tmp/` to `.gitleaks.toml` allowlist paths and optionally expire abandoned `PENDING` `PaymobPayment` rows (e.g., > 24h old) on the existing cron. |

## Required Rework Before `ACCEPTED`

Return to `role-pm` to assign `T-031` fixing **`SEC-01`**, **`SEC-02`**, and **`SEC-03`** with regression tests, then re-submit to `role-judge` (Iteration `2`). Do **not** flip `PAYMOB_ENABLED = "true"` in production until `judge-paymob-security-002.md` (or successor) reaches **`ACCEPTED`**.
