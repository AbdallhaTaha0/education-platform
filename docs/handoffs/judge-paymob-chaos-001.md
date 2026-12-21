---
owner: role-judge
status: accepted
inputs:
  - docs/status/BACKLOG.md
  - docs/status/decision-log.md
  - docs/handoffs/judge-paymob-refunds-001.md
version: 1.0
date: 2026-12-21
---

# Judge Adversarial Chaos & Concurrency Audit: Student Manipulation Resilience (`T-036`)

## Verdict: **`ACCEPTED`**

- **Scenario Audited:** Multi-tab checkout, sudden tab closes, rapid button spamming, browser Back button (bfcache), and toggling internet off/on mid-checkout or mid-verification.
- **Decision Ref:** `D-024` (no D1 migration needed, `PAYMOB_ENABLED = "false"`).
- **Critical / High Remaining:** `0` (`CHAOS-1`, `CHAOS-2`, `CHAOS-3`, `CHAOS-4` resolved).
- **Minors (Non-Blocking):** `1`
  - If a student completes Paymob payment and closes the browser *before* returning to `#/checkout/result`, the server-to-server HMAC webhook still activates their subscription automatically; adding an optional background expiry job for abandoned `PENDING` rows (> 24h) remains a low-priority housekeeping task (`SEC-06`).

## Bugs Caught & Resolved

| ID | Severity | Location | Failure Under Student Manipulation | Fix Applied & Verified |
| :--- | :--- | :--- | :--- | :--- |
| **`CHAOS-1`** | **Critical** | `server/src/modules/payments/service.ts` + `client/src/features/purchase/pages/CheckoutPage.tsx` | Rapid button spam or two open tabs hitting `POST /api/payments/paymob/intention` concurrently could mint multiple active Paymob sessions for the same student & item. | Backend serializes `startPaymobCheckout` under `MutexDurableObject` lock (`paymob-checkout:<studentId>:<targetType>:<targetId>`), enforces a `20s` cooldown (`409 CHECKOUT_ALREADY_IN_PROGRESS`), and expires stale abandoned `PENDING` rows (`SUPERSEDED_BY_NEW_CHECKOUT`) so students who closed a tab can retry cleanly. Frontend adds synchronous `inFlightRef`, keeps the Pay button disabled while redirecting, and resets via `pageshow` on browser Back (bfcache). Verified in `paymob-d1.test.ts` (`CHAOS-1`). |
| **`CHAOS-2`** | **Critical** | `server/src/modules/payments/service.ts` + `client/src/features/wallet/components/AdminPaymobPaymentsPanel.tsx` | If two separate Paymob tabs captured payment for the same student & course/package, concurrent webhooks could create duplicate subscriptions and silently double-charge. | `handlePaymobWebhook` locks both `paymob:<merchantOrderId>` and `student-fulfill:<studentId>`, checks active ownership / `evaluateCoverage` before fulfilling, skips duplicate entitlement creation, marks the second row `PAID` with `failureReason = 'DUPLICATE_PAYMENT_NEEDS_REFUND'` (1-click refundable), logs `paymob_duplicate_payment_captured`, writes `PAYMOB_DUPLICATE_PAYMENT_CAPTURED` audit, and surfaces a red badge in Admin **Payments & Refunds**. Verified in `paymob-d1.test.ts` (`CHAOS-2`). |
| **`CHAOS-3`** | **High** | `client/src/features/purchase/pages/CheckoutResultPage.tsx` | A brief offline blip terminated status polling permanently with no retry button and no recovery when internet returned. | Retries transient/network/5xx errors up to 10 times with backoff (`2.5s` → `4s`), auto-rechecks on `window` `online` event, and shows a manual **Check status again / تحقّق من الحالة مجددًا** button on both `PENDING` and error views. |
| **`CHAOS-4`** | **High** | `client/src/features/purchase/pages/CheckoutPage.tsx` | `CHECKOUT_ALREADY_IN_PROGRESS` and offline/network drops showed generic errors, encouraging students to spam refresh or retry nervously. | Added clear bilingual AR/EN notices reassuring students that no duplicate charge occurred and explaining open-tab cooldowns. |

## Executed Verification Checks

| Command / Check | Exit Code | Result |
| :--- | :--- | :--- |
| `npm run typecheck` (server, `tsconfig.json` + `tsconfig.tests.json`) | `0` | **PASS** — `0` errors |
| `npm run test:unit` (server) | `0` | **PASS** — `72/72` files, `995/995` tests |
| `npx vitest run tests/integration/{paymob-d1,coupon-d1,auto-linked-packages,cloudflare-d1-platform}.test.ts` | `0` | **PASS** — `4/4` files, `36/36` tests (`paymob-d1` `15/15`, `coupon-d1` `5/5`, `auto-linked-packages` `9/9`, `cloudflare-d1-platform` `7/7`) |
| `npm run build` (server) | `0` | **PASS** |
| `npm run typecheck` + `npm test` + `npm run build:cloudflare` (client) | `0` | **PASS** — `66/66` files, `535/535` Vitest + `10/10` patch tests, SPA + SSR built |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact` (`payments`, `client/purchase`, `client/wallet`) | `0` | **PASS** — `0` leaks |
| `node scripts/audit-server-prod.mjs` | `0` | **PASS** — only allowlisted CLI-only `GHSA-7589-6fvf-x4pw` (`effect`, expires `2027-03-31`) |
| `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` | `0` | **PASS** — `7045.89 KiB` / gzip `1734.89 KiB` (`PAYMOB_ENABLED = "false"`) |
