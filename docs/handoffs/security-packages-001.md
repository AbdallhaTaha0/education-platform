---
owner: role-security-risk
status: approved
inputs:
  - docs/04-risk/auto-linked-packages-risk.md
  - docs/handoffs/security-design-001.md
  - docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md
  - docs/03-architecture/auto-linked-packages-api.md
  - docs/03-architecture/auto-linked-packages-migration.md
version: 1.0
date: 2026-12-20
---

# Handoff: Code Gate Security Verification (`T-019` — Auto-Linked Presale Packages)

- **From:** `role-security-risk`
- **To:** `role-pm` and `role-judge` (Code Gate)
- **Branch:** `feat/auto-linked-packages` (`projects/education-platform`)
- **Verdict:** **`APPROVED`** (with 5 Minor non-blocking hardening findings; `APK-13` remains gated on staging backup/restore rehearsal before Tier 3 production cutover)
- **Artifacts Produced:** `docs/handoffs/security-packages-001.md`
- **Files Inspected (read-only; zero source edits):**
  - `server/migrations/0012_auto_linked_packages.sql`
  - `server/prisma/schema.prisma`
  - `server/src/modules/catalog/packages-eligibility.ts`
  - `server/src/modules/catalog/packages-public.ts`
  - `server/src/modules/catalog/packages-hooks.ts`
  - `server/src/modules/catalog/packages.ts`
  - `server/src/modules/catalog/audit.ts`
  - `server/src/modules/catalog/routes/packages.ts`, `guards.ts`, `public.ts`
  - `server/src/modules/catalog/courses/service.ts`, `lifecycle/service.ts`, `deletion/requestService.ts`, `deletion/finalizer.ts`
  - `server/src/modules/wallet/purchase/packages.ts`, `routes/student.ts`
  - `server/src/modules/learning/dashboard/service.ts`
  - `server/src/modules/notifications/presentation.ts`
  - `server/src/modules/seo/router.ts`
  - `server/src/modules/identity/profile.ts` (lock/anonymization parity check)
  - `server/src/infra/locks-do.ts`, `server/src/infra/d1-chunk.ts`, `server/src/worker.ts`
  - `client/src/features/academic/PackageCards.tsx`, `PackagePage.tsx`, `PackageReceiptItems.tsx`, `AdminPackagesPage.tsx`, `model.ts`
  - `client/src/features/learning/pages/DashboardPage.tsx`, `client/src/features/purchase/pages/PurchaseHistoryPage.tsx`
  - `server/tests/integration/auto-linked-packages.test.ts`
- **Definition of Done Evidence:**
  - Secret scan: `powershell -NoProfile -ExecutionPolicy Bypass -File "F:\Work\scripts\secret-scan.ps1" -TargetPath "projects/education-platform"` -> **exit 1** due to pre-existing noise, **0 findings in `feat/auto-linked-packages` files**:
    - `gitleaks` working tree scan: **0 leaks found** (`~7.78 MB` in `1.09s`).
    - `gitleaks` history scan (243 commits, `12.77 MB`): 6 **pre-existing** `generic-api-key` matches solely inside legacy markdown files under `reports-and-markdown-files/` (commits `f2066011`, `b04d84f8`, `d520dd79`).
    - PowerShell regex fallback: 130 total matches in `node_modules/` (wasm/base64/docs), `.env.example`, local `docker/` compose files, and pre-existing unit test fixtures (`audit-security-wallet.test.ts`, `config.test.ts`, `health.test.ts`, `logging.test.ts`, `platform-ops.test.ts`); **0** matches in any `feat/auto-linked-packages` file (`packages*`, `0012_*`, `PackageCards`/`PackagePage`/`PackageReceiptItems`, `dashboard/service.ts`, `seo/router.ts`, `wallet/routes/student.ts`).
  - Integration test: `vitest run tests/integration/auto-linked-packages.test.ts` (from `server/`) -> **PASS** (`5 passed (5)` in `3.04s`, including `0012` migration on seeded legacy rows + `PRAGMA foreign_key_check` = 0 issues).
  - Static boundary checks:
    - Confirmed zero HTTP routes expose `fulfillItem`, `fulfillTuple`, `reconcilePackages`, `reconcileSlot`, `onCoursePublished`, or `onCourseInvalidated`.
    - Confirmed `coupon:` lock string appears only in comments inside `packages-hooks.ts` (never acquired inside `cron:package-reconcile`).
    - Confirmed zero `.catch(() => undefined)` calls on any `audit` / `auditBestEffort` write across package modules.
    - Confirmed `publicPackageView` / `publicSlotView` is the sole public serializer across `catalog/routes/public.ts`, `wallet/purchase/packages.ts` (`packageReview`), and `seo/router.ts`.
- **Open Risks / Assumptions:** `APK-13` remains **High** until the mandatory 6-step staging D1 backup/restore rehearsal is executed and logged before any Tier 3 production migration/deploy. Historical gitleaks matches in `reports-and-markdown-files/` remain a pre-existing repo hygiene item outside `T-019` scope.

---

## 1. Control-by-Control Code Verification (`APK-01`–`APK-13`)

| Control | Current Code Status | Residual Risk | Verified Evidence in Code |
| :--- | :---: | :---: | :--- |
| **APK-01** | **PASS** (1 Minor note: `SEC-MIN-01`) | **Low** | `PackagePurchase.completedAt` (Option B) adopted in `0012_auto_linked_packages.sql:25` and `schema.prisma`. `wallet/purchase/packages.ts:376-387` performs pre-lock `(studentId, idempotencyKey)` fast-path when `completedAt !== null`. Write order: `PackagePurchase` (`completedAt: null`) -> 3 `PackagePurchaseItem` rows -> conditional coupon increment + conditional debit -> `CouponRedemption` -> conditional `completedAt` stamp -> release outer lock -> `fulfillItem`. `wallet/routes/student.ts:69` applies fail-closed `rateLimit('wallet-package-purchase', { windowSec: 60, max: 20 })`. `reconcilePackages` step 3 checks both `WalletLedgerEntry` and `CouponRedemption` (`packages-hooks.ts:1274-1287`) before voiding unpaid rows. |
| **APK-02** | **PASS** | **Low** | `evaluateCoverage` (`wallet/purchase/packages.ts:163-240`) computes cross-package tuple coverage filtering `completedAt: { not: null }`, `skipReason: null`, `endsAt: { gt: now, gte: pkg.endsAt }`, and active non-revoked `Subscription` rows **inside** the purchase lock (`wallet/purchase/packages.ts:448-455`), returning `409 ALREADY_SUBSCRIBED`. |
| **APK-03** | **PASS** | **Low** (rebind: Medium per 7.1) | Single allowlisted `publicPackageView` / `publicSlotView` (`packages-public.ts:127-225`) re-validates full 7-condition `isSlotBindingValid` at read time. Omits `course` on `COMING_SOON` and omits `version`, `bindingMode`, `overrideCourseId`, `scopeException`, `mixedScope` publicly. `catalog/routes/public.ts:53-64` and `seo/router.ts:181,313,350` use `publicPackageView` exclusively; unavailable packages get `X-Robots-Tag: noindex, follow`. `worker.ts:179-196` purges public API and versioned SSR cache URLs on mutations. Client `PackageCards.tsx`, `PackagePage.tsx`, and `PackageReceiptItems.tsx` never render unpublished titles, IDs, or null links. |
| **APK-04** | **PASS** (2 Minor notes: `SEC-MIN-03`, `SEC-MIN-04`) | **Low** | `fulfillItem` (`packages-hooks.ts:303-589`) locks `['sub:{studentId}:{courseId}', 'user:{studentId}']` (closing `anonymizeStudent` TOCTOU — verified `anonymizeStudent` acquires `user:{studentId}` in `identity/profile.ts:795`). Re-reads `completedAt`, `endsAt <= now`, and real `User.disabledAt` / `disabledReason = 'anonymized'` / `@anonymized.invalid` fields under the lock. Skips `EXPIRED` and `ANONYMIZED` terminally (`skipReason` persisted) and `DISABLED` temporarily (`skipReason` remains `null` until unfreeze). Relies on `Subscription @@unique([packagePurchaseId, courseId])` (`packages-hooks.ts:528-559`) so revoked rows are never revived. |
| **APK-05** | **PASS** | **Low** (rebind: Medium per 7.1) | `packages-eligibility.ts:163-191` enforces all 7 conditions (`courseKind === 'MONTHLY_EXPLANATION'`, `status === 'PUBLISHED'`, `historical === false`, `revisionOwnerId === null`, `archivedAt === null`, `deletionRequestedAt === null`, exact 6-field tuple match). `sortEligibleCourses` provides deterministic tie-break (`COALESCE(firstPublicationAt, publishedAt, createdAt)`, `publishedAt`, `createdAt`, `id`). `savePackage` rejects invalid/duplicate overrides with `409 PACKAGE_SLOT_OVERRIDE_INVALID` and clears incompatible pins on scope edit (`packages.ts:396-433`). Rebind/unbind bumps `CoursePackage.version` and audits `PACKAGE_SLOT_REBOUND`/`PACKAGE_SLOT_UNBOUND`. |
| **APK-06** | **PASS** (1 Minor note: `SEC-MIN-05`) | **Low** | `expectedVersion` CAS enforced on `savePackage` (`packages.ts:277,296,563`) and `purchasePackage` (`wallet/purchase/packages.ts:439`). `locks-do.ts` deduplicates and sorts all lock keys lexicographically. Durable tuple-driven `*/15` cron (`worker.ts:925-931` -> `reconcilePackages`) heals any purchase-vs-publish race or crash-partial bound item. |
| **APK-07** | **PASS** | **Low** | Static lock set sizes: `purchasePackage` outer `<= 4` keys (released before `fulfillItem`), `fulfillItem` `2` keys, `savePackage` `1` key, `reconcileSlot` `1` key, `reconcilePackages` outer `cron:package-reconcile` with strictly greater inner prefixes (`package:`, `sub:`, `user:`, `wallet:`). Zero all-buyer locks; `coupon:*` is **never** acquired inside `cron:package-reconcile`. |
| **APK-08** | **PASS** | **Low** | `d1-chunk.ts` enforces `D1_SAFE_MAX_PARAMS = 80`. `fetchPurchaseCounts` chunks via `chunkForIn(packageIds, 2)`. `savePackage` override lookup has `<= 3` binds. `packages-hooks.ts` bounds sweeps (`SLOT_SWEEP_PAGE = 20`, `FULFILL_PAGE_SIZE = 25`, `INLINE_FULFILL_BUDGET = 200`, `INLINE_FULFILL_WALL_MS = 15_000`, cron `20_000ms`, `AUDIT_CHUNK_SIZE = 25`) with `ReconcileState` keyset cursors and a single D1 `EXISTS(...)` idle probe in `worker.ts:769-887` (0 DO calls when idle). |
| **APK-09** | **PASS** | **Medium** (per Tier 2 7.2 Option A) | `PackagePurchase` and `PackagePurchaseItem` store immutable purchase-time snapshots (`titleAr/En`, `pricePiastres`, `endsAt`, 6-field tuple, subject/teacher names). Fulfillment, receipts, and My Learning never read live `CoursePackage`. `AdminPackagesPage.tsx:533-540,976-981` displays `existingPurchaseCount` before editing and on cards. Post-sale edit isolation verified by integration test. |
| **APK-10** | **PASS** | **Low** | All package audit writes use `auditBestEffort` (`catalog/audit.ts:43-49`, emitting structured `audit_write_failed` error logs; zero silent `.catch(() => undefined)` drops). `PACKAGE_PRESALE_FULFILLED` records `SYSTEM` actor, `courseId`, bounded `itemKeys` (`<= 25`), `studentIds` (`<= 25`), counts. `PACKAGE_PRESALE_SKIPPED` records `purchaseId`, `studentId`, `reason`. `PACKAGE_PURCHASED`, `PACKAGE_SLOT_BOUND`/`REBOUND`/`UNBOUND`, `PACKAGE_UPDATED`, `PACKAGE_ARCHIVED`, and `PACKAGE_SLOT_OVERRIDE_SET`/`CLEARED` all emit ID/enum/count-only metadata (zero PII, zero coupon codes). |
| **APK-11** | **PASS** (1 Minor note: `SEC-MIN-02`) | **Low** | `GET /wallet/package-purchases` and `listPackagePurchases` (`wallet/purchase/packages.ts:683-699`) enforce `studentId = authOf(req).userId` + `completedAt: { not: null }` + `Cache-Control: no-store`. `upcomingPackageSlots` (`learning/dashboard/service.ts:598-647`) strictly scopes by `studentId`, omits `courseId`/`skipReason`, and caps at `take: 60`. Admin package routes (`catalog/routes/packages.ts`) enforce `requireAuth`, `requireAdmin`, `requireOrigin`, `requireSessionCsrf` (+ rate limit on POST). Student purchase route enforces `requireOrigin`, `requireAuth`, `requireStudent`, `requireSessionCsrf`, `Cache-Control: no-store`. Zero PII in snapshots or audit metadata. |
| **APK-12** | **PASS** | **Low** | Bilingual AR/EN presale badge, disclosure (`data-testid="package-presale-disclosure"`), Cairo-formatted `endsAt`, and "coming soon" slot states rendered across `PackageCards.tsx`, `PackagePage.tsx`, and `PackageReceiptItems.tsx`. Savings suppressed when `isPresale` or any slot is not `AVAILABLE`. Checkout button disabled while `busy || !review` and reuses `idempotencyKey` on retry. |
| **APK-13** | **CODE READY — GATED** | **High** (until rehearsal) | `0012_auto_linked_packages.sql` uses additive `ALTER TABLE` on `CoursePackage` and `PackagePurchase` (**never rebuilt**, preserving `Subscription.packagePurchaseId ON DELETE CASCADE`). Rebuilds leaf tables `PackageMember` (`courseId` nullable, `ON DELETE SET NULL`) and `PackagePurchaseItem` (PK `(purchaseId, position)`, nullable `courseId`, snapshot columns, `fulfilledAt`, `skipReason`), creates all 10 required partial unique/scan indexes, ends with `PRAGMA foreign_key_check; PRAGMA foreign_keys = ON;`. Tested against seeded legacy rows (`5/5` pass). **Remains High until the mandatory 6-step staging D1 backup/restore rehearsal is executed and logged before Tier 3 production cutover.** |

---

## 2. Severity-Ranked Findings

No **Blocker** or **Major** findings.

| ID | Severity | File / Lines | Finding | Recommended Fix (non-blocking) |
| :--- | :---: | :--- | :--- | :--- |
| **SEC-MIN-01** | **Minor** | `server/src/modules/wallet/purchase/packages.ts:482-486,559-611` | On resume of an incomplete `existing` purchase (`completedAt === null`, no `WalletLedgerEntry`, no `CouponRedemption`) that was created with a discounted or 100%-off coupon before a Worker crash between Step 2 and Step 3, `if (!existing && couponCode)` is skipped so `appliedCoupon` is `null` while `effectivePrice` remains `existing.pricePiastres` (e.g., `0`). Step 5 stamps `completedAt` without incrementing `Coupon.redeemedCount` or inserting `CouponRedemption`, allowing the coupon to be reused. (Similarly, a crash between Step 3 and Step 4 on a 100%-coupon purchase leaves `CouponRedemption` absent on retry.) | On resume when `existing` has `!alreadyDebited && !existingRedemption && existing.pricePiastres < pkg.pricePiastres`, either void/re-price the incomplete row back to `pkg.pricePiastres` or re-validate and apply `couponCode` (and/or key `CouponRedemption` deterministically and insert before stamping `completedAt`). |
| **SEC-MIN-02** | **Minor** | `server/src/modules/wallet/purchase/packages.ts:138-140` | `formatPurchaseRow` spreads `...it`, exposing internal `skipReason` (`EXPIRED` / `ANONYMIZED` / `DISABLED`) in student receipt JSON responses (unused by `PackageReceiptItems.tsx`; own-account only). | Replace `...it` with an explicit field allowlist omitting `skipReason` (and raw internal `purchaseId` duplicate if unused). |
| **SEC-MIN-03** | **Minor** | `server/src/modules/catalog/packages-hooks.ts:1091-1101,400-406,1137-1153,1180-1196` | In `reconcilePackages` step 2a, `boundUnfulfilled` does not exclude `purchase: { student: { disabledAt: null } }`, so a temporarily frozen buyer's bound-unfulfilled item emits a `PACKAGE_PRESALE_SKIPPED` (`DISABLED`) audit row every 15-minute cron tick until unfrozen/expired. In step 2b, `auditBestEffort` is emitted after `updateMany` without checking `count > 0`. | Filter `student: { disabledAt: null }` in step 2a (or throttle audit on unchanged state), and gate step 2b audit writes on `updated.count > 0`. |
| **SEC-MIN-04** | **Minor** | `server/src/modules/catalog/packages-hooks.ts:435-437,489-496` | When `itemTuple` is `null`, the fallback eligibility check omits `courseKind === 'MONTHLY_EXPLANATION'`, `historical === false`, and `revisionOwnerId === null`. Unreachable for valid post-`0012` purchases (`hasCompleteScope(pkg)` enforced at purchase time; legacy rows are backfilled with `fulfilledAt`), so defense-in-depth only. | Tighten the fallback to check all 6 non-tuple `ELIGIBLE` flags (or skip with `INELIGIBLE` when `itemTuple` is `null`). |
| **SEC-MIN-05** | **Minor** | `server/src/modules/catalog/packages.ts:533-538,562-568` | Under the C-1 write order, invalidated slots are pre-cleared before `CoursePackage` CAS (`version`). If a lock lease expired mid-flight and CAS returned `409 OFFER_CHANGED`, cleared `AUTO` slots heal on reconcile, but a cleared `MANUAL` pin would revert to `AUTO`. | Document as accepted C-1 trade-off or check `signal.aborted` immediately before Step 2 pre-clear. |

**Informational (out-of-scope pre-existing repo hygiene):** `gitleaks` history scan flagged 6 `generic-api-key` matches in legacy markdown reports under `reports-and-markdown-files/` (commits `f2066011`, `b04d84f8`, `d520dd79`). Current working tree has **0** leaks.

---

## 3. Sign-Off

`role-security-risk` **APPROVES** `T-019` (Code Gate Security Verification) for `feat/auto-linked-packages` to advance to `role-judge` Code Gate review. **`APK-13` remains gated** — staging D1 backup/restore rehearsal evidence is mandatory before any Tier 3 production migration or deployment request.
