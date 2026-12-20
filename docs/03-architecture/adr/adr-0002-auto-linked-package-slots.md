---
owner: role-architect
status: review
inputs:
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/04-risk/auto-linked-packages-risk.md
  - docs/03-architecture/system-overview.md
  - docs/03-architecture/auto-linked-packages-migration.md
  - docs/03-architecture/adr/adr-0001-password-hashing-pbkdf2-pepper.md
  - docs/handoffs/security-design-001.md
version: 1.1
date: 2026-12-20
---

# ADR-0002: Auto-Linked 3-Month Presale Packages, Fulfillment & Lock Architecture

## 1. Context

FAYQ currently models `CoursePackage` as a static bundle of three already-existing `Course` rows (`PackageMember` with primary key `(packageId, courseId)` and `courseId NOT NULL`, `PackagePurchaseItem` with primary key `(purchaseId, courseId)` and `courseId NOT NULL`). Admins cannot publish a 3-month package before all three monthly courses exist, cannot automatically bind courses published later, and cannot automatically grant subscriptions to prior presale buyers when an upcoming month's course is published.

The platform runs as a single monolithic Express 4 application inside a Cloudflare Worker (`server/src/worker.ts`) backed by Cloudflare D1 (SQLite), `MutexDurableObject` (`server/src/infra/locks-do.ts`), `UserRealtimeDurableObject`, and `caches.default`. Four hard platform constraints shape this design:

1. **No SQL rollback on D1:** `prisma.$transaction(fn)` executes statements sequentially without rollback (`system-overview.md` §5). Atomicity must be constructed from sorted entity locks, deterministic IDs, `UNIQUE` constraints, conditional `UPDATE ... WHERE` (CAS), guarded compensation, and idempotent cron reconciliation.
2. **D1 100-bind parameter limit:** Every query must stay at `<= 80` bound parameters (`server/src/infra/d1-chunk.ts`).
3. **Worker CPU & subrequest ceilings:** Publishing a course that matches hundreds of prior presale buyers cannot lock all buyers or run an unbounded inline loop inside a single HTTP request.
4. **12+ downstream `Subscription` consumers:** Learning dashboard, playback authorization, outline access, expiry reconciler, progress tracking, notifications, parent reports, and account anonymization all assume `Subscription.courseId IS NOT NULL` and join directly to `Course`.

> **Governance note (Tier 2):** This ADR is submitted at `status: review` for Design-gate security and judge review and **Tier 2 Owner approval** (covering the production D1 schema migration, purchase/entitlement flow changes, and the three spec/risk departures in Spec §16.1 / Risk §7.1–7.3). Do not mark `status: approved` or begin production migration until Owner approval is logged in `docs/status/decision-log.md`.

---

## 2. Decisions

### 2.1 Slot-Based `PackageMember` + Snapshotted `PackagePurchaseItem` (Keep `Subscription.courseId NOT NULL`)

- **Extend `CoursePackage`** with additive scope columns (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `mixedScope`) and keep `CoursePackage` free of table rebuilds.
- **Rebuild `PackageMember` (leaf table)** so its primary key is `(packageId, position)` (`position` in `1..3`), `teachingMonth` is required and unique per package (`@@unique([packageId, teachingMonth])`, canonical slot identity across edits), `courseId` is **nullable** with `onDelete: SetNull` (preserving the 3-slot invariant if a course is hard-deleted), plus `bindingMode` (`AUTO | MANUAL`), `scopeException`, `legacy*`, `boundAt`, a partial unique index `UNIQUE(packageId, courseId) WHERE courseId IS NOT NULL`, and a non-unique index on `(courseId)`.
- **Rebuild `PackagePurchaseItem` (leaf table)** so its primary key is `(purchaseId, position)`, `courseId` and `titleAr`/`titleEn` are **nullable** snapshots (no FK to `Course`), immutable tuple snapshot columns (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`), `fulfilledAt`, and `skipReason` (`'ANONYMIZED' | 'EXPIRED' | NULL`, per `auto-linked-packages-migration.md` §2.5 — excludes terminally skipped items from cron scans while keeping temporarily frozen buyers `skipReason IS NULL` so they remain `PENDING` if unfrozen before `endsAt`) are stored on the item, backed by a composite tuple index `(grade, subjectId, teacherId, academicYear, term, teachingMonth, courseId)` and partial recovery indexes (`PackagePurchaseItem_bound_unfulfilled_idx`, `fulfilledAt` / `skipReason`).
- **Keep `Subscription` schema unchanged (`courseId NOT NULL`):** A `Subscription` row is created **only** when a bound `PUBLISHED` course is granted (at purchase time for already-bound slots, or at fulfillment time for presale slots). Unbound presale obligations live exclusively in `PackagePurchaseItem` (`courseId IS NULL`). Existing `Subscription @@unique([packagePurchaseId, courseId])` enforces idempotent grant and prevents reviving revoked rows.
- **Keep `PackagePurchase` free of table rebuilds:** Because `Subscription.packagePurchaseId` has `onDelete: Cascade`, `PackagePurchase` receives additive `ALTER TABLE ADD COLUMN` only.

### 2.2 Purchase Completion Marker (`PackagePurchase.completedAt`)

- **Selected (Recommended — Option B, aligned with Risk v1.1 §7.3 & Spec §16.1(c)):** Add additive nullable `completedAt DateTime?` on `PackagePurchase` (backfilled to `createdAt` for all legacy rows; no table rebuild).
- During `purchasePackage`, writes execute in strict crash-safe order:
  1. *(Inside outer lock `['coupon:{code}?', 'package:{packageId}', 'user:{studentId}', 'wallet:{studentId}']`)* Upsert `PackagePurchase` (`completedAt = NULL`).
  2. Upsert all 3 `PackagePurchaseItem` rows (`PK = (purchaseId, position)`).
  3. Conditional wallet debit (`WalletLedgerEntry` unique `[refType, refId]` + `UPDATE Wallet SET balancePiastres = balancePiastres - :x WHERE userId = :u AND balancePiastres >= :x`) when `effectivePrice > 0`.
  4. Upsert `CouponRedemption` (if coupon applied).
  5. Conditional completion stamp: `UPDATE PackagePurchase SET completedAt = :now WHERE id = :id AND completedAt IS NULL`.
  6. **Release the outer purchase lock**, then for each bound item (`courseId IS NOT NULL`) invoke `fulfillItem(item, item.courseId, { startsAt: purchase.createdAt })` sequentially under its own bounded 2-key lock `['sub:{studentId}:{courseId}', 'user:{studentId}']`. Because `completedAt` is already stamped in step 5, any crash during step 6 is safely repaired by the `*/15` cron fulfillment sweep (`PackagePurchaseItem_bound_unfulfilled_idx`), while releasing the outer lock first eliminates any self-deadlock or prefix-order inversion with `MutexDurableObject`.
- All readers (fulfillment, receipts, My Learning `upcomingPackageSlots`, cross-package duplicate guard, and idempotency fast-path) filter on `completedAt IS NOT NULL`.
- If a Worker crashes before step 5, retrying with the same `idempotencyKey` resumes from the first missing step. If abandoned for `> 15` minutes, the cron incomplete-purchase sweep acquires `['package:{packageId}', 'wallet:{studentId}']` and checks **both** `WalletLedgerEntry` and `CouponRedemption`:
  - If a `WalletLedgerEntry` debit exists **or** (`pricePiastres === 0` and a `CouponRedemption` exists for `purchaseId` — preventing 100%-coupon burn): complete any missing `PackagePurchaseItem` rows and stamp `completedAt` (**never** delete a debited or 100%-coupon-redeemed purchase).
  - Otherwise (zero debit, zero subscriptions, and no committed 100%-coupon redemption): delete any orphan `CouponRedemption` (if present), then delete the incomplete `PackagePurchaseItem` rows and `PackagePurchase` row.

### 2.3 Canonical Lock Catalog (`MutexDurableObject`)

All multi-key locks go through `withEntityLocks(keys, fn, ttlMs)` (`server/src/infra/locks-do.ts`), which deduplicates and sorts keys in strict ascending lexicographical order (`[...new Set(keys)].sort()`), enforces a `30_000 ms` TTL with automatic half-TTL renewal, aborts `signal` on renewal loss, and throws `503 LOCK_UNAVAILABLE` on timeout (`15_000 ms` max wait).

**Lexicographical prefix order:** `coupon:` < `cron:` < `package:` < `packages:` < `sub:` < `user:` < `wallet:`.

| Operation | Exact Lock Keys (Sorted Automatically) | Max Keys | Scope / Invariant |
| :--- | :--- | :---: | :--- |
| `savePackage` (update) | `['package:{packageId}']` | 1 | Serializes admin edits, `reconcileSlot`, and purchase snapshots on one package. No `course:` lock needed because slot eligibility is validated via CAS and read-time `VALID(slot)`. |
| `savePackage` (create) | `['packages:create:{idempotencyOrRandomId}']` | 1 | Prevents duplicate create races without contending across unrelated packages. |
| `purchasePackage` (outer phase, steps 1–5) | `['package:{packageId}', 'user:{studentId}', 'wallet:{studentId}', ...(couponCode ? ['coupon:{couponCode}'] : [])]` | 4 (3 without coupon) | Acquired **only after** pre-lock rate limit (`wallet-package-purchase`) and `(studentId, idempotencyKey)` fast-path check. Holding `user:{studentId}` serializes purchase-time eligibility against `anonymizeStudent`. Outer lock is **released after step 5 (`completedAt` stamped)** before step 6 calls `fulfillItem` per bound slot. |
| `onCoursePublished` / `onCourseInvalidated` (slot phase) | Per package, sequentially: `['package:{packageId}']` | 1 | Never locks multiple packages or buyers simultaneously. Runs in `ctx.waitUntil` after course commit. |
| `fulfillItem` (purchase step 6, publish hook, & cron) | **`['sub:{studentId}:{courseId}', 'user:{studentId}']`** | 2 | **Closes `judge-spec-001` minor `M-01` & Risk §7.4 TOCTOU:** `anonymizeStudent` (`server/src/modules/identity/profile.ts`) locks `['user:{studentId}']`. Including `user:{studentId}` in `fulfillItem`'s bounded 2-key lock set (`'sub:...' < 'user:...'`) strictly serializes both purchase-time and deferred presale grants against account anonymization/freeze without ever locking `wallet:{studentId}` or other buyers. |
| `anonymizeStudent` (existing) | `['user:{studentId}']` | 1 | Interoperates deadlock-free with `purchasePackage` (`'user:' < 'wallet:'`) and `fulfillItem` (`'sub:' < 'user:'`); `anonymizeStudent` never acquires `sub:*` or `wallet:*`. |
| `cronReconcile` — outer tick lock & slot sweep | Outer `['cron:package-reconcile']`, then per package: `['package:{packageId}']` | 2 (nested) | Strictly deadlock-free because `'cron:' < 'package:' < 'sub:' < 'user:' < 'wallet:'`. **Invariant:** `cronReconcile` MUST NEVER acquire any `coupon:*` lock (since `'coupon:' < 'cron:'`). |
| `cronReconcile` — fulfillment sweep | Under `['cron:package-reconcile']`, per item: `['sub:{studentId}:{courseId}', 'user:{studentId}']` | 3 (nested) | Same `fulfillItem` lock set; never locks `wallet:*`, `coupon:*`, or all buyers. |
| `cronReconcile` — incomplete purchase sweep | Under `['cron:package-reconcile']`, per incomplete purchase: `['package:{packageId}', 'wallet:{studentId}']` | 3 (nested) | Matches `purchasePackage` order (`'cron:' < 'package:' < 'wallet:'`) and never acquires `coupon:*`, preventing races with client idempotent retries. |

**Deadlock-freedom proof:** Every operation acquires keys in strict ascending lexicographical prefix order (`coupon: < cron: < package: < packages: < sub: < user: < wallet:`). `purchasePackage` releases its outer lock before invoking `fulfillItem`, so no non-reentrant lock is ever re-acquired. Inside `cron:package-reconcile`, only strictly greater prefixes (`package:`, `sub:`, `user:`, `wallet:`) are ever acquired (`coupon:*` is forbidden). Every lock set is statically bounded (`<= 4` keys total; max `1` `wallet:` key; zero all-buyer locks — strictly within Risk §7.5 `APK-07`'s `<= 5` ceiling).

### 2.4 Bounded Inline Fulfillment + Durable `*/15` Cron Reconciler

- **Inline hook (`ctx.waitUntil` after course publish commit):**
  1. `onCoursePublished(courseId)` loads the course and verifies `ELIGIBLE(course, tuple)`.
  2. **Slot binding phase:** Queries unbound `AUTO` `PackageMember` slots matching the 6-field tuple in pages of `20`, locking each `package:{id}` sequentially to run `reconcileSlot` (deterministic `RESOLVE(tuple)`).
  3. **Buyer fulfillment phase:** Calls `fulfillTuple(tuple, budget = 200)` using keyset pagination (`ORDER BY purchaseId ASC, position ASC LIMIT 25`) over `PackagePurchaseItem` joined to `PackagePurchase` (`completedAt IS NOT NULL AND endsAt > now`) and `User` (`disabledAt IS NULL`). Each item executes `fulfillItem(item, courseId)` sequentially under `['sub:{studentId}:{courseId}', 'user:{studentId}']`. Stops at `200` items (or `15s` elapsed) and leaves any remainder to cron.
  4. Purges affected `caches.default` keys best-effort.
- **Durable `*/15` cron (`reconcilePackages(budgetMs = 20000)`):**
  - Integrated into `server/src/worker.ts`'s existing cost-guard single D1 `EXISTS(...)` probe so **0 DO calls** occur when idle. Three probe flags are added: `hasUnboundOrStalePkgSlot`, `hasPendingPkgFulfillment`, `hasIncompletePkgPurchase`.
  - Uses a tiny `ReconcileState (key PK, value)` table storing keyset cursors (`pkg.slotSweep`, `pkg.fulfillSweep`). Cursor loss simply restarts from the beginning because every operation is idempotent.
  - Executes three bounded sweeps within the `20_000 ms` budget: (1) slot sweep (pages of `20`), (2) fulfillment sweep (pages of `25`, covering both `courseId IS NULL` and crash-partial `courseId IS NOT NULL AND fulfilledAt IS NULL`), and (3) incomplete-purchase sweep (`completedAt IS NULL AND createdAt < now - 15m`).

### 2.5 Single Allowlisted Public Serializer (`publicPackageView` / `publicSlotView`)

- Replace ad-hoc `publicPackage` mapping with one shared allowlisted serializer (`publicPackageView` / `publicSlotView`) in `server/src/modules/catalog/packages-public.ts`.
- Used identically by `GET /api/catalog/packages`, `GET /api/catalog/packages/:id`, `GET /api/wallet/packages/:id/review` (for `slots[]`), and SSR (`server/src/modules/seo/router.ts` for `/ar|en/package/:id`, `/ar|en/courses`, and `/sitemap.xml`). Raw Prisma joins in routes or SSR handlers are forbidden.
- `publicSlotView` re-evaluates the full shared `VALID(slot)` / `ELIGIBLE` predicate (`courseKind === 'MONTHLY_EXPLANATION'`, `status === 'PUBLISHED'`, `historical === false`, `revisionOwnerId === null`, `archivedAt === null`, `deletionRequestedAt === null`, and exact tuple match to `T(slot)` or `legacyTuple` for `scopeException`). Any failing slot renders as `COMING_SOON` with `course` omitted — zero unpublished data leakage even if a binding is momentarily stale.
- Emits the new `slots[3]` array **and** a derived backward-compatible `courses[]` array (populated only from `AVAILABLE` slots) so existing frontend/SEO consumers do not break during rollout.
- Cache invalidation: Mutations (`savePackage`, `reconcileSlot`, `onCoursePublished`, `onCourseInvalidated`) best-effort purge `caches.default` for `/api/catalog/packages`, `/api/catalog/packages/:id`, and SSR `/ar|en/package/:id?__v=<SSR_ASSET_VERSION>` and `/ar|en/courses?__v=<SSR_ASSET_VERSION>`. Because `caches.default` is per-colo, worst-case cross-colo staleness is `30s + 60s SWR` (API) and `60s` (SSR); purchase/review always bypass cache and read D1 under lock.

### 2.6 Audit Event Catalog & No-PII Metadata Allowlist (`APK-10`, `APK-11`)

Every package, slot, purchase, and fulfillment audit write MUST use `auditBestEffort` / `logAuditWriteFailure` (`server/src/modules/catalog/audit.ts`), which emits structured `'audit_write_failed'` error logs on failure. Silent `.catch(() => undefined)` swallowing is **forbidden**. Admin actions record real `actorUserId`; automated system hooks/cron use sentinel `actorUserId = "SYSTEM"`.

**Strict metadata allowlist (zero PII):** Only internal UUIDs, enums, changed field names, and counts are permitted. Never log or store student names, emails, phone numbers, national IDs, wallet balances, coupon codes, tokens, or signed URLs.

| Action | `actorUserId` | `entityType` / `entityId` | Allowlisted `metadata` |
| :--- | :--- | :--- | :--- |
| `PACKAGE_CREATED` / `PACKAGE_UPDATED` / `PACKAGE_ARCHIVED` | admin `userId` | `CoursePackage` / `packageId` | `{ changedFields, version, existingPurchaseCount, beforeScope?, afterScope?, status }` |
| `PACKAGE_SLOT_OVERRIDE_SET` / `PACKAGE_SLOT_OVERRIDE_CLEARED` | admin `userId` | `PackageMember` / `{packageId}:{position}` | `{ teachingMonth, previousCourseId?, newCourseId? }` |
| `PACKAGE_SLOT_BOUND` / `PACKAGE_SLOT_REBOUND` / `PACKAGE_SLOT_UNBOUND` | `SYSTEM` or admin `userId` | `PackageMember` / `{packageId}:{position}` | `{ trigger, teachingMonth, previousCourseId?, newCourseId?, reason?, newPackageVersion? }` |
| `PACKAGE_PURCHASED` | student `userId` | `PackagePurchase` / `purchaseId` | `{ packageId, version, pricePiastres, boundCount, pendingCount, couponApplied }` |
| `PACKAGE_PRESALE_FULFILLED` | `SYSTEM` | `Course` / `courseId` | `{ trigger, courseId, itemKeys (<=25), studentIds (<=25, UUIDs only), createdCount, coveredCount }` |
| `PACKAGE_PRESALE_SKIPPED` | `SYSTEM` | `PackagePurchaseItem` / `{purchaseId}:{position}` | `{ trigger, purchaseId, studentId (UUID only), reason: 'EXPIRED' \| 'DISABLED' \| 'ANONYMIZED' }` |

### 2.7 Spec Departures Tracked for Tier 2 Owner Approval

Per Spec §16.1 and Risk v1.1 §7.1–7.3, three product/architecture choices require explicit Tier 2 Owner confirmation before implementation:
1. **Bound course archived (Spec §3.3 / Risk §7.1):** Recommended **Option A** — deterministically rebind live slot via `RESOLVE(T(slot))` (else `COMING_SOON`), bump `CoursePackage.version`, audit `PACKAGE_SLOT_REBOUND`, purge cache; never alter existing purchases. Alternative **Option B** — always revert to `COMING_SOON` until admin manually relinks.
2. **Post-sale package edits (Spec §4.3 / Risk §7.2):** Recommended **Option A** — allow edits (bumping `version`, showing `existingPurchaseCount` in admin UI, auditing before/after scope), relying on immutable `PackagePurchase`/`PackagePurchaseItem` snapshots. Alternative **Option B** — block tuple/month/`endsAt` edits with `409` after first sale.
3. **Purchase completion marker (Spec §7.3 / Risk §7.3):** Recommended **Option B** — additive `PackagePurchase.completedAt` column (adopted in §2.2 above, reducing `APK-01` residual risk to Low). Alternative **Option A** — no new column, derived completeness predicate (residual risk Medium).

---

## 3. Alternatives Considered

### A. Slot & Entitlement Data Model
| Option | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **1. Slot-based `PackageMember` + snapshotted `PackagePurchaseItem`, keep `Subscription.courseId NOT NULL` (Selected)** | Zero changes to 12+ `Subscription` consumers (playback, outline, expiry, progress, anonymization); clean separation of presale obligation vs active entitlement; immutable purchase snapshot prevents bait-and-switch. | Requires SQLite/D1 table rebuild on two leaf tables (`PackageMember`, `PackagePurchaseItem`) to change PKs and make `courseId` nullable. | **Selected** |
| **2. Nullable `Subscription.courseId` (create placeholder subscriptions at purchase)** | No separate `upcomingPackageSlots` query needed on dashboard. | Breaks `NOT NULL` assumptions across 12+ modules (playback, progress, outline, expiry, notifications, parent reports); high risk of null-deref bugs and wrongful access checks. | **Rejected** |
| **3. Separate `PresaleObligation` table alongside unchanged `PackagePurchaseItem`** | Avoids rebuilding `PackagePurchaseItem`. | Duplicates purchase item state across two tables; complicates receipts, legacy migration, and reconciliation; still requires rebuilding `PackageMember` for nullable `courseId`. | **Rejected** |

### B. Fulfillment Execution Model
| Option | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **1. Bounded inline `ctx.waitUntil` (page 25, max 200) + `*/15` cron cursor reconciler (`ReconcileState`) (Selected)** | Immediate unlock for typical course cohorts (`<= 200` buyers); guaranteed convergence for large cohorts or Worker timeouts; zero new paid Cloudflare services (no Queues dependency). | Buyers beyond #200 wait up to 15 minutes for cron sweep. | **Selected** |
| **2. Synchronous unbounded loop in course-publish HTTP handler** | Immediate unlock for all buyers before HTTP response returns. | Exceeds Worker CPU/subrequest/wall limits on large cohorts; times out admin UX; retries cause duplicate work (`APK-08`). | **Rejected** |
| **3. Cloudflare Queues consumer for fan-out** | Native retry/backoff and decoupled throughput. | Introduces a new paid Cloudflare service (Tier 2 cost/infra complexity) and still requires idempotent D1 state + cron reconciliation for missed publishes. Over-engineered for current scale. | **Rejected** |

### C. Purchase Completion Tracking
| Option | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **1. Additive `PackagePurchase.completedAt` column (Selected — Option B)** | O(1) indexed filter (`completedAt IS NOT NULL`) across fulfillment, receipts, dashboard, and duplicate guard; eliminates derived-join ambiguity; lowers `APK-01` residual risk to Low. | One extra nullable column in the migration (no table rebuild on `PackagePurchase`). | **Selected (pending Tier 2)** |
| **2. Derived completeness predicate without column (Option A)** | Zero schema change on `PackagePurchase`. | Every reader must join `WalletLedgerEntry` + count 3 `PackagePurchaseItem` rows; higher D1 read cost and risk of a reader omitting the check (`APK-01` Medium/Medium-High). | **Fallback** |

---

## 4. Module Boundaries & File Map

| Layer / Module | Exact File Path | Responsibility |
| :--- | :--- | :--- |
| **Shared Eligibility & Serializer** | `server/src/modules/catalog/packages-eligibility.ts` *(new)* | Pure `ELIGIBLE(course, tuple)`, `VALID(slot)`, and deterministic `RESOLVE(tx, tuple)` shared across admin, public, purchase, and fulfillment. |
| **Public Allowlisted Projection** | `server/src/modules/catalog/packages-public.ts` *(new)* | Single `publicPackageView` / `publicSlotView` serializer (allowlist + read-time `VALID(slot)` + `savingsPiastres` + backward-compatible `courses[]`) + edge cache purge helper. |
| **Admin Package Service & Slot Reconciler** | `server/src/modules/catalog/packages.ts` *(modify)* | `savePackage` (3-slot `teachingMonth` identity, pre-clear write order, CAS `expectedVersion`, override validation, `existingPurchaseCount`, `auditBestEffort`), `reconcileSlot`, `listPackages` / `listPackagesPage`. |
| **Course Lifecycle Hooks** | `server/src/modules/catalog/packages-hooks.ts` *(new)* | `onCoursePublished(courseId)`, `onCourseInvalidated(courseId)`, `fulfillTuple(tuple, budget)`, `fulfillItem(item, courseId)`, `reconcilePackages(budgetMs)`. |
| **Course Hook Call Sites** | `server/src/modules/catalog/lifecycle/service.ts`, `courses/revisions.ts`, `courses/service.ts`, `deletion/finalizer.ts` *(modify)* | Fire `onCoursePublished` / `onCourseInvalidated` via `ctx.waitUntil` after commit (and `onCourseInvalidated` before hard delete in `finalizer.ts`). |
| **Catalog Routes** | `server/src/modules/catalog/routes/packages.ts`, `routes/public.ts` *(modify)* | Admin CRUD and public package endpoints delegating to `packages.ts` and `publicPackageView`. |
| **Wallet / Presale Purchase** | `server/src/modules/wallet/purchase/packages.ts`, `routes/student.ts` *(modify)* | `packageReview` (presale warnings, `coveredSlotPositions`, coupon preview), `purchasePackage` (pre-lock rate limit + idempotency, sorted locks, `completedAt`, `ensureSubscription`), `listPackagePurchases` (ownership-scoped snapshot receipts). |
| **Learning Dashboard** | `server/src/modules/learning/dashboard/service.ts` *(modify)* | Additive `upcomingPackageSlots` query (`completedAt IS NOT NULL`, `fulfilledAt IS NULL`, `endsAt > now`, `studentId = session.userId`, cap `60`). |
| **Notifications Presentation** | `server/src/modules/notifications/presentation.ts` *(modify)* | Honor `customTitleAr/En` and `customBodyAr/En` on `SUBSCRIPTION_GRANTED` events (falling back to `COPY.SUBSCRIPTION_GRANTED`). |
| **SSR / SEO** | `server/src/modules/seo/router.ts` *(modify)* | Route `/ar|en/package/:id`, `/ar|en/courses`, and `/sitemap.xml` exclusively through `publicPackageView`. |
| **Worker Entry & Cron** | `server/src/worker.ts` *(modify)* | Add package-reconcile `EXISTS(...)` flags to `*/15` cost-guard probe and invoke `reconcilePackages(20000)`; expose edge cache purge for `caches.default`. |
| **Client — Admin & Public Packages** | `client/src/features/academic/AdminPackagesPage.tsx`, `PackageCards.tsx`, `PackagePage.tsx`, `api.ts`, `model.ts` *(modify)* | Scope + 3-month slot editor, override selector, `existingPurchaseCount` warning, public slot badges (`AVAILABLE`/`COMING_SOON`), bilingual presale disclosure, Cairo `endsAt`. |
| **Client — Checkout & Receipts** | `client/src/features/purchase/pages/PurchasePage.tsx`, `PurchaseHistoryPage.tsx`, `api/client.ts`, `types/models.ts` *(modify)* | Presale checkout review, `expectedVersion` + `idempotencyKey` handling, `409` stale-offer recovery, 3-state snapshot receipts (`FULFILLED`/`PENDING`/`EXPIRED`). |
| **Client — My Learning** | `client/src/features/learning/pages/DashboardPage.tsx`, `api/client.ts`, `types/models.ts` *(modify)* | Render `upcomingPackageSlots` section (`كورسات قادمة ضمن باقاتك` / `Upcoming package courses`) and suppress empty state when non-empty. |

---

## 5. Non-Functional Budgets

| Dimension | Budget / Limit | Enforcement Mechanism |
| :--- | :--- | :--- |
| **D1 bound parameters** | `<= 80` binds per SQL statement (D1 hard cap: `100`) | All `IN (...)` and batch writes use `server/src/infra/d1-chunk.ts`; fulfillment page size `25`, slot sweep page size `20`. |
| **Inline publish hook** | Max `200` fulfilled items or `15_000 ms` wall time per publish | `fulfillTuple(tuple, 200)` in `ctx.waitUntil`; remainder drained by `*/15` cron. |
| **Cron tick budget** | `<= 20_000 ms` per `*/15` invocation; `0` DO calls when idle | Single D1 `EXISTS(...)` probe before lock acquisition; `ReconcileState` keyset cursors resume across ticks. |
| **Lock set size & wait** | `<= 4` keys per operation (`<= 2` in `fulfillItem`, `<= 3` nested in cron); `30s` TTL; `15s` max wait | Sorted keys in `withEntityLocks`; outer purchase lock released before `fulfillItem`; pre-lock rate limit (`20 req/60s`) and idempotency fast-path on purchase. |
| **Public cache staleness** | Best-effort immediate local-colo purge; max `30s + 60s SWR` (API) / `60s` (SSR) cross-colo | `caches.default` purge on bind/unbind/rebind/archive; checkout & review always read D1 directly. |
| **Dashboard payload** | `upcomingPackageSlots` capped at `60` rows | `LIMIT 60` ordered by `endsAt ASC, teachingMonth ASC, position ASC`. |
| **Audit reliability** | Zero silent `.catch(() => undefined)` drops | All package/fulfillment/skip audit writes use `auditBestEffort` / `logAuditWriteFailure` (`audit_write_failed` structured log). |

---

## 6. Consequences & Rollback

### Positive Outcomes
- **Zero blast radius on learning/playback:** `Subscription.courseId` stays `NOT NULL`, leaving all 12+ downstream entitlement consumers untouched.
- **Deadlock-free & TOCTOU-free concurrency:** Canonical lock ordering with `['sub:{studentId}:{courseId}', 'user:{studentId}']` eliminates both deadlocks and the `anonymizeStudent` race (`M-01`).
- **Zero unpublished leakage & bait-and-switch:** Single `publicSlotView` serializer + immutable `PackagePurchaseItem` snapshots isolate public reads and prior buyers from draft/archived courses and post-sale edits.

### Trade-Offs & Operational Impact
- **Non-reversible D1 table rebuild (`APK-13`):** Rebuilding `PackageMember` and `PackagePurchaseItem` to change primary keys and allow nullable `courseId` is **forward-only**. Previous application releases are incompatible once deployed.
- **Mandatory pre-production gate:** Requires running the read-only pre-flight anomaly query (Spec §13), taking a fresh encrypted D1 backup, and passing a verified backup + restore rehearsal in staging (per RISK-01 runbook) before Owner Tier 3 production approval.
- **Rollback strategy:** D1 Time Travel / pre-migration backup restore + redeploy of the prior Worker release (no down-migration SQL).
