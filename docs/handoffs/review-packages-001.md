---
owner: role-code-reviewer
status: approved
inputs:
  - docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md
  - docs/03-architecture/auto-linked-packages-api.md
  - docs/03-architecture/auto-linked-packages-migration.md
version: 1.1
date: 2026-12-20
---

# Independent Code Review: Auto-Linked 3-Month Presale Packages (`T-019`)

- **Reviewer:** `role-code-reviewer` (independent — not the author)
- **Branch:** `feat/auto-linked-packages`
- **Verdict:** **`APPROVED`** (`0` Blockers, `0` Majors, `3` non-blocking Minor follow-ups)
- **Iteration:** `2` (re-audit after author fixes for v1.0 `CHANGES_REQUIRED`)
- **Verification Executed (read-only):**
  - `server`: `vitest run tests/integration/auto-linked-packages.test.ts tests/integration/cloudflare-d1-platform.test.ts` -> **2 files, 15/15 tests passed** (`SERVER_TEST=0`)
  - `server`: `tsc --noEmit` -> **exit `0`** (`SERVER_TSC=0`)
  - `client`: `vitest run src/features/academic/packages.test.ts src/features/academic/model.test.ts src/features/learning/pages/DashboardPage.test.ts` -> **3 files, 36/36 tests passed** (`CLIENT_TEST=0`)
  - `client`: `tsc --noEmit` -> **exit `0`** (`CLIENT_TSC=0`)
  - Static check: zero empty `.catch(() =>` handlers across `packages.ts`, `packages-hooks.ts`, `packages-public.ts`, `wallet/purchase/packages.ts`, and `deletion/finalizer.ts`.
- **Source Files Modified by Reviewer:** None (read-only audit).

## Summary of Passed Baseline Controls

- **Migration & Schema (`server/migrations/0012_auto_linked_packages.sql`, `server/prisma/schema.prisma`):** `CoursePackage` and `PackagePurchase` use additive `ALTER TABLE ADD COLUMN` only (never rebuilt, protecting `Subscription.packagePurchaseId ON DELETE CASCADE`). Leaf tables `PackageMember` and `PackagePurchaseItem` rebuild cleanly with `(packageId, position)` and `(purchaseId, position)`, `onDelete: SetNull`, no explicit `BEGIN`/`COMMIT`, ISO-8601 UTC timestamps, and `PRAGMA foreign_key_check` / `PRAGMA foreign_keys = ON`.
- **Lock Ordering & Deadlock Freedom (ADR-0002 v1.1 §2.3):** Strict ascending prefix order (`coupon: < cron: < package: < packages: < sub: < user: < wallet:`). `purchasePackage` releases its outer lock before calling `fulfillItem` (`['sub:{studentId}:{courseId}', 'user:{studentId}']`). `onCoursePublished`/`onCourseInvalidated` run outside `course:{id}` locks. `reconcilePackages` never acquires `coupon:*`.
- **Public Allowlisted Serializer & Security (`server/src/modules/catalog/packages-public.ts`):** Single `publicPackageView` / `publicSlotView` serializer across public API, review, and SSR/sitemap. Re-validates the 7-condition `VALID(slot)` predicate on read, omits `course` when `COMING_SOON`, omits `version`/`bindingMode`/`scopeException`/`mixedScope`, and populates `courses[]` strictly from `AVAILABLE` slots.
- **Ownership & Audit Privacy:** `listPackagePurchases` and `loadDashboard` scope strictly to `studentId = session.userId` and `completedAt IS NOT NULL`. Audit writes use `auditBestEffort` with UUID/enum/count-only metadata (zero PII, zero coupon codes). Terminal skip audits fire only when `cas.count > 0` (`SEC-MIN-03`).
- **Notifications & Null-Safe Client Rendering:** `notifications/presentation.ts` honors `customTitleAr/En` and `customBodyAr/En` on `SUBSCRIPTION_GRANTED` with `COPY.SUBSCRIPTION_GRANTED` fallback. Client UI handles `courseId: null` safely with zero broken `#/learn/null` or `/courses/undefined` links.

---

## Findings Resolution Ledger (`v1.0` -> `v1.1`)

| ID | Original Severity | Status | Evidence Verified in `v1.1` |
| :--- | :--- | :--- | :--- |
| `CR-01` | **Blocker** | **RESOLVED** | `server/src/modules/wallet/purchase/packages.ts:476-492` now snapshots `effectiveSlotTuple(pkg, m)` (falling back to `pkg.*` only if null) plus course `subject`/`teacher` names. Covered by regression test `CR-01 / CR-09(b) / SEC-MIN-02` in `auto-linked-packages.test.ts:786-803` (all 3 legacy mixed-scope subscriptions fulfilled). |
| `CR-02` | **Blocker** | **RESOLVED** | `server/src/modules/catalog/packages-hooks.ts:1155-1201` adds composite `(purchaseId, position)` keyset cursor and `student: { disabledAt: null }` filter to Step 2a; `packageReconcileProbeSql` (`976-988`) excludes non-terminal frozen buyers. Covered by regression test `CR-02 / CR-03 / SEC-MIN-03` (`auto-linked-packages.test.ts:805-886`) with 26 frozen bound-unfulfilled items verifying Step 3 still voids stale unpaid purchases without spamming `DISABLED` audits. |
| `CR-03` | **Major** | **RESOLVED** | Composite `(id, position)` keyset pagination applied in `onCoursePublished` (`788-825`), `onCourseInvalidated` (`855-890`), cron slot sweep (`1083-1144`), Step 2a (`1155-1200`), and Step 2c (`1282-1365`, using `parseCompositeCursor`/`formatCompositeCursor` and gating cursor advance on `!tupleStoppedEarly`). |
| `CR-04` | **Major** | **RESOLVED** | `packages-hooks.ts:1419-1460` ignores only `isUniqueError(err)` on backfill, logs & aborts on any other error, and checks `itemCount < 3` before stamping `completedAt`. Lines `1479-1489` abort deleting `PackagePurchase` if `couponRedemption.deleteMany` fails. |
| `CR-05` | **Major** | **RESOLVED** | `server/src/modules/catalog/packages.ts:533-551` checks `signal.aborted` and clears all 5 `legacy*` columns in Step 2. Lines `597-636` replace `deleteMany` + `createMany` with temporary placeholder staging + in-place `upsert` by `packageId_position`. Covered by `auto-linked-packages.test.ts:912-922`. |
| `CR-06` | **Major** | **RESOLVED** | `server/src/modules/catalog/deletion/requestService.ts:202-210` now guards `onCourseInvalidated` with `if (targetType === 'COURSE')` matching line `187`. Covered by `auto-linked-packages.test.ts:924-963` (media-backed `SECTION` deletion keeps course bound). |
| `CR-07` | **Major** | **RESOLVED** | Shared `packageReconcileProbeSql(now, incompleteCutoff)` exported from `packages-hooks.ts:922-1024` and imported directly by `server/src/worker.ts:807`. Includes `scopeException` `legacy*` `CASE` matching and bound-course tuple drift (`IS NOT`). SQL syntax verified live on SQLite via `auto-linked-packages.test.ts`. |
| `CR-08` | Minor | **RESOLVED** *(1 edge-case note)* | `wallet/purchase/packages.ts:516-541` refuses missing/mismatched `couponCode` on unpaid discounted incomplete purchases (`OFFER_CHANGED`), preventing discount bypass, and recovers `appliedCoupon` when `couponCode` matches. Covered by `auto-linked-packages.test.ts:965-1009`. *(Non-blocking residual note below: `M-01`.)* |
| `CR-09` | Minor | **RESOLVED** | (a) `wallet/routes/student.ts:74-85` returns `200` on completed-purchase replay and `201` on fresh purchase; (b) `formatPurchaseRow` (`packages.ts:123-156`) uses an explicit allowlisted projection omitting `skipReason` & internal tuple IDs and adding `slug` via `loadCourseSlugMap` (tested in `auto-linked-packages.test.ts:799-801`); (c) `client/src/features/learning/types/models.ts:64-66` widened to `string | null`. |
| `CR-10` | Minor | **RESOLVED** | `wallet/purchase/packages.ts:238` now uses `effectiveSlotTuple(pkg, m)`. |
| `CR-11` | Minor | **RESOLVED** | All empty `.catch(() => undefined)` blocks in `finalizer.ts:115, 199`, `packages-hooks.ts:127, 131, 905`, and `wallet/purchase/packages.ts:524-538, 592-669` now emit structured `getLogger().warn`/`error` logs. Verified zero matches via regex scan. |
| `CR-12` | Minor | **RESOLVED** | `PackageCards.tsx`, `PackagePage.tsx`, `PackageReceiptItems.tsx`, and `DashboardPage.tsx` now consume all 9 new locale keys from `ar.ts`/`en.ts`. `PackagePage.tsx:131` now previews coupons via `packageReview(pkg.id, trimmed)` (enforcing `endsAt <= now` and package availability). |
| `CR-13(a)` | Minor | **RESOLVED** | `server/src/modules/learning/dashboard/service.ts:600-609` removed `courseId: null`, matching API §6.1 (`fulfilledAt IS NULL AND skipReason IS NULL AND purchase.endsAt > now`). |

---

## Remaining Non-Blocking Minor Notes

| ID | Severity | File / Location | Note | Suggested Follow-Up |
| :--- | :--- | :--- | :--- | :--- |
| `M-01` | Minor | `server/src/modules/wallet/purchase/packages.ts:606-622` | On retry of a partial-discount coupon purchase that crashed *after* `Coupon.redeemedCount++` + `postEntry` (`alreadyDebited === true`) and *before* `couponRedemption.create`, line `607` increments `redeemedCount` a second time (and would return `409 COUPON_EXHAUSTED` if `maxRedemptions === 1`). Cannot bypass coupon redemption. | Track `couponId` on `PackagePurchase` (or idempotency ledger ref) in a future hardening pass if strict single-count crash recovery for `maxRedemptions = 1` is needed. |
| `M-02` | Minor | `client/src/features/academic/AdminPackagesPage.tsx:362-376` | `AdminCourseSummary` does not expose `historical`/`archivedAt`, so override dropdown filtering relies on server-side `overrideInvalidReason` rejection. | Optional UX enhancement to expose those two booleans on admin course summaries. |
| `M-03` | Minor | `server/src/modules/catalog/packages.ts:267, 641` | On create, `reconcileSlotLocked` executes under `packages:create:{uuid}` rather than `package:{savedId}` (CAS-safe; tiny window for duplicate audit/version bump if concurrent `onCoursePublished` runs). | Optional tightening; no correctness or security risk. |

## Next Step

All Blockers and Majors are closed with passing regression tests and clean typechecks. **`T-019` is `APPROVED` by `role-code-reviewer`** and ready for `role-qa` / `role-judge` (remembering that staging D1 backup+restore rehearsal and Tier 2/3 Owner approvals remain gated before production migration per ADR-0002 & `auto-linked-packages-migration.md`).
