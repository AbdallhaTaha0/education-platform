---
owner: role-judge
status: accepted
inputs:
  - docs/status/BACKLOG.md
  - docs/status/decision-log.md
  - docs/04-risk/threat-model.md
  - docs/handoffs/judge-paymob-security-002.md
version: 2.0
date: 2026-12-21
---

# Judge Audit Verdict: Paymob Full Refund & Revoke Flow (`T-032`–`T-035`)

## Verdict: **`ACCEPTED`**

- **Iteration:** `2` (deep post-deploy bug audit `T-035` caught & resolved **3 High** + **2 Medium** bugs)
- **Decision Ref:** `D-021`, `D-022`
- **Blockers / High:** `0` remaining (`BUG-1`, `BUG-2`, `BUG-3` resolved)
- **Majors / Medium:** `0` remaining (`BUG-4`, `BUG-5` resolved)
- **Minors (Non-Blocking):** `1`
  - Paymob Egypt's live `POST /api/acceptance/void_refund/refund` and `/void` response payload should be verified once in **Paymob Sandbox** after keys arrive and before flipping `PAYMOB_ENABLED = "true"`.
- **Deployment Status:** **Fixes NOT deployed yet** (pushed to private `origin/main`; awaits Owner Tier 3 deploy approval, **no D1 migration needed**).

## Bugs Caught & Resolved in `T-035`

| ID | Severity | File | Bug Found | Fix Applied & Verified |
| :--- | :--- | :--- | :--- | :--- |
| **`BUG-1`** | **High** | `server/src/modules/payments/service.ts` | `revokeRefundedEntitlements` only set `skipReason = 'REFUNDED'` on *unfulfilled* items, so already-fulfilled items stayed `skipReason = null` and `evaluateCoverage` permanently blocked the student from re-purchasing the package. | Count unfulfilled items first for `cancelledUpcomingSlotsCount`, then mark **all** `PackagePurchaseItem` rows (`skipReason: null`) for that `purchaseId` as `'REFUNDED'`. Verified in `paymob-d1.test.ts` (all 3 items marked `'REFUNDED'`, re-purchase succeeds). |
| **`BUG-2`** | **High** | `server/src/modules/payments/service.ts` | `handlePaymobWebhook` revoked subscriptions whenever `is_refunded: true` / `is_voided: true` arrived, even if `success !== true` or `error_occured === true`. | Gate revocation on `(isRefunded \|\| isVoided) && txObj['success'] === true && txObj['error_occured'] !== true`; otherwise log `paymob_failed_refund_or_void_ignored` and return `{ ok: true, ignored: true, status: 'PAID' }`. Record `refundedAmountPiastres` from validated positive `amount_cents`. Verified in `paymob-d1.test.ts`. |
| **`BUG-3`** | **High** | `server/src/modules/payments/service.ts` | Both `handlePaymobWebhook` and `adminRefundPaymobPayment` updated `PaymobPayment.status` to `REFUNDED`/`VOIDED` *before* calling `revokeRefundedEntitlements`, so a mid-flight D1 error would leave access active and short-circuit retries as `idempotent: true`. | Reordered both paths to call idempotent `revokeRefundedEntitlements` **before** updating `PaymobPayment.status`. |
| **`BUG-4`** | **Medium** | `client/src/features/purchase/pages/CheckoutResultPage.tsx` | `REFUNDED` and `VOIDED` fell through to the `PENDING` branch showing "Waiting for payment confirmation". | Added dedicated bilingual AR/EN `REFUNDED`/`VOIDED` screen with links to `#/purchases` and `#/courses`. |
| **`BUG-5`** | **Medium** | `server/src/modules/payments/client.ts` | Outbound Paymob `fetch` calls (`intention`, `refund`, `void`) had no timeout, risking indefinite `MutexDurableObject` lock holds if upstream hung. | Added `fetchWithTimeout` (`AbortController`, `15_000 ms`, `clearTimeout` in `finally`) and wired it into all 3 Paymob calls. |

## Executed Verification Checks (v2.0)

| Command / Check | Exit Code | Result |
| :--- | :--- | :--- |
| `npm run typecheck` (server, `tsconfig.json` + `tsconfig.tests.json`) | `0` | **PASS** — `0` errors |
| `npm run test:unit` (server) | `0` | **PASS** — `72/72` files, `995/995` tests |
| `npx vitest run tests/integration/{paymob-d1,coupon-d1,auto-linked-packages,cloudflare-d1-platform}.test.ts` | `0` | **PASS** — `4/4` files, `34/34` tests (`paymob-d1` `13/13`, `coupon-d1` `5/5`, `auto-linked-packages` `9/9`, `cloudflare-d1-platform` `7/7`) |
| `npm run build` (server) | `0` | **PASS** |
| `npm run typecheck` + `npm test` + `npm run build:cloudflare` (client) | `0` | **PASS** — `66/66` files, `535/535` Vitest + `10/10` patch tests, SPA + SSR built |
| `gitleaks dir --config .gitleaks.toml --no-banner --redact` (`payments`, `client/purchase`) | `0` | **PASS** — `0` leaks |
| `node scripts/audit-server-prod.mjs` | `0` | **PASS** — only allowlisted CLI-only `GHSA-7589-6fvf-x4pw` (`effect`, expires `2027-03-31`) |
| `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` | `0` | **PASS** — `7041.69 KiB` / gzip `1734.24 KiB` (`PAYMOB_ENABLED = "false"`) |
