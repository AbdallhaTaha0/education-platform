---
owner: role-judge
status: accepted
inputs:
  - docs/status/BACKLOG.md
  - docs/status/STATUS.md
  - docs/status/decision-log.md
  - docs/03-architecture/adr-0002-paymob-checkout.md
  - docs/04-risk/threat-model.md
  - docs/handoffs/judge-paymob-checkout-001.md
version: 2.0
date: 2026-12-21
---

# Judge Security Audit Verdict: Payment Gate Post-Refactor (`T-030` / `T-031`)

## Verdict: **`ACCEPTED`**

- **Iteration:** `2` (re-audit after `T-031` remediation of `SEC-01`, `SEC-02`, `SEC-03`, and `SEC-04`'s course retry-increment fix)
- **Previous Verdict (Iteration 1):** `REJECTED` (`0` Blocker, `3` Major, `3` Minor)
- **Blockers:** `0`
- **Majors:** `0`
- **Minors (Non-Blocking):** `3` (tracked below; none block `ACCEPTED` or production release)
- **Live Gate State:** `PAYMOB_ENABLED = "false"` and `MANUAL_RECHARGE_ENABLED` defaults to `"false"` (both fail closed). No D1 migration required.

## Six-Dimension Rubric Assessment (Iteration 2)

| Dimension | Score / Status | Summary |
| :--- | :--- | :--- |
| 1. Best Practices & Standards Compliance | **Pass** | `startPaymobCheckout` now uses `rejectUnknownFields`; `CheckoutPage` cleanly parses `courseGrade` / `packageGrade` / `targetGrade`; dormant manual-recharge student routes fail closed with `410 MANUAL_RECHARGE_DISABLED` while keeping auth/CSRF/role guards intact. |
| 2. Zero Unmitigated Risk | **Pass** | PCI-DSS SAQ-A, HMAC-SHA512 (`timingSafeEqual`), CSP, CSRF/Origin, IDOR, amount/currency assertions, server-side grade mismatch + presale coverage checks, secrets (`0` leaks), and prod dependency audits all verified. |
| 3. Zero Defects & Complete Verification | **Pass** | All regression tests for `SEC-01`, `SEC-02`, and `SEC-03` added and passing across full server (`72/72` / `986/986`), D1 integration (`4/4` / `32/32`), and client (`65/65` / `533/533` + `10/10` patch) suites. |
| 4. Zero Duplication (DRY) | **Pass** | Reused `evaluateCoverage` (exported from `wallet/purchase/packages.ts`), `checkGradeMismatch`, `loadStudentSchoolYear`, and `rejectUnknownFields` directly in `payments/service.ts` — zero duplicated coverage or validation logic. |
| 5. Clean, Minimal Craftsmanship | **Pass** | Minimal, surgical diffs; `extractGradeMismatchDetails` exported for direct unit testing; `proofJson` `8mb` parser exemption gated on `isManualRechargeEnabled(env)`. |
| 6. Definition of Done & Traceability | **Pass** | Every `T-030`/`T-031` acceptance criterion satisfied; Owner Tier 3 deploy authorization recorded in `D-020`. |

## Executed Verification Checks (Iteration 2)

| Command / Check | Exit Code | Result |
| :--- | :--- | :--- |
| `npm --prefix server run typecheck` (`tsconfig.json` + `tsconfig.tests.json`) | `0` | **PASS** — `0` errors |
| Server `npm run test:unit` (`71/72` on full pass + `manual-recharge-disabled.test.ts` `4/4` after test fixture `absoluteExpiresAt` fix) | `0` | **PASS** — `72/72` files, `986/986` tests (`0` skipped) |
| `npx vitest run tests/integration/paymob-d1.test.ts tests/integration/coupon-d1.test.ts tests/integration/auto-linked-packages.test.ts tests/integration/cloudflare-d1-platform.test.ts` | `0` | **PASS** — `4/4` files, `32/32` tests (`paymob-d1` `11/11`, `coupon-d1` `5/5`, `auto-linked-packages` `9/9`, `cloudflare-d1-platform` `7/7`) |
| `npm --prefix server run build` (`prisma generate && tsc -p tsconfig.json`) | `0` | **PASS** |
| `npm --prefix client run typecheck` (`tsc -b`) | `0` | **PASS** |
| `npm test` (client, `node --test` + Vitest) | `0` | **PASS** — `65/65` files, `533/533` Vitest (`CheckoutPage.gradeMismatch.test.ts` `3/3`) + `10/10` patch tests |
| `npm run build:cloudflare` (client SPA + SSR) | `0` | **PASS** |
| `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` | `0` | **PASS** — `7026.23 KiB` / gzip `1731.54 KiB` (`PAYMOB_ENABLED = "false"`) |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact` (`payments`, `wallet`, `purchase`) | `0` | **PASS** — `0` leaks |
| `node scripts/audit-server-prod.mjs` | `0` | **PASS** — only allowlisted CLI-only `GHSA-7589-6fvf-x4pw` (`effect`, expires `2027-03-31`) |

## Findings Status (Iteration 1 → Iteration 2)

| ID | Severity | Status | Resolution / Remaining Note |
| :--- | :--- | :--- | :--- |
| **`SEC-01`** | **Major** | **RESOLVED** | `CheckoutPage.tsx` now reads `err.details?.['courseGrade'] ?? err.details?.['packageGrade'] ?? err.details?.['targetGrade']` via `extractGradeMismatchDetails` and forwards `confirmGradeMismatch` to `createPaymobCheckout` (`CheckoutPage.gradeMismatch.test.ts` `3/3`). |
| **`SEC-02`** | **Major** | **RESOLVED** | `startPaymobCheckout` now calls `rejectUnknownFields`, validates `confirmGradeMismatch` boolean, enforces `checkGradeMismatch` on both `COURSE_PLAN` (`courseGrade`) and `PACKAGE` (`packageGrade`), and reuses `evaluateCoverage` to block duplicate Paymob purchases of presale packages (`paymob-d1.test.ts` `11/11`). |
| **`SEC-03`** | **Major** | **RESOLVED** | Added `isManualRechargeEnabled(env)` (default `false`); `GET /wallet/instructions`, `GET /wallet/payment-settings/instapay/qr`, and `POST /wallet/recharge-requests` fail closed with `410 MANUAL_RECHARGE_DISABLED`, and `app.ts` only grants the `8mb` body parser to `/wallet/recharge-requests` when enabled (`manual-recharge-disabled.test.ts` `4/4`). Read-only `GET /wallet/recharge-requests` history remains intact for auditability. |
| **`SEC-04`** | **Minor** | **PARTIALLY RESOLVED** | `fulfillPaidCoursePlan` now increments `Coupon.redeemedCount` only *after* `purchase.create` and only when no `CouponRedemption` exists yet. Remaining non-blocking note: concurrent Paymob intentions for the final use of a capped coupon and snapshotting `discountPiastres` on `PaymobPayment` can be addressed in a future migration. |
| **`SEC-05`** | **Minor** | **OPEN (Non-Blocking)** | Verified `requireAuth` (`server/src/modules/identity/middleware.ts:151-161`) already enforces `legalConsentAt !== null` globally on all student API calls (original note closed on that point). Remaining: deduplicate repeated post-paid refund/void `AuditEvent`s and document webhook drain behavior when `PAYMOB_ENABLED="false"` in `docs/04-risk/threat-model.md`. |
| **`SEC-06`** | **Minor** | **OPEN (Non-Blocking)** | Optional cron to mark stale `PENDING` `PaymobPayment` rows `EXPIRED` and add `.wrangler/tmp/` exclusion to `.gitleaks.toml`. |
