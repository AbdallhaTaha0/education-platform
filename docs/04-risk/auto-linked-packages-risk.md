---
owner: role-security-risk
status: review
inputs:
  - docs/01-requirements/auto-linked-packages-prd.md
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/handoffs/judge-spec-001.md
  - docs/04-risk/threat-model.md
  - docs/04-risk/risk-register.md
version: 1.1
date: 2026-12-20
---

# Risk Assessment: Auto-Linked Presale Packages (`APK`)

Scope: presale packages (3 monthly slots, 0..3 published at purchase), auto-binding on course publish, batch Subscription creation for prior buyers, snapshot/receipt, admin overrides. Baseline controls come from `threat-model.md` and `risk-register.md` (RISK-01..12). Scores: Likelihood (L/M/H) x Impact (L/M/H/C). "Residual" assumes every control in section 5 is implemented and verified; until then the **Current** rating applies.

## 1. Assets & Trust Boundaries

| Asset | Sensitivity |
| :--- | :--- |
| Wallet balance, `WalletTransaction`, `PackagePurchase(+Item)` rows | Financial integrity (EGP, real money) |
| `Subscription` (entitlement) | Revenue; paid content access |
| Unpublished / archived / draft course data, working copies | Confidential business content |
| Student identity, purchase history, notifications | PII / privacy |
| `AuditEvent` | Non-repudiation |

| Boundary | Crossing | Notes |
| :--- | :--- | :--- |
| B1 Anonymous/Student browser -> Worker API / SSR | Untrusted input: `packageId`, `expectedVersion`, `idempotencyKey`, coupon | Public catalog + SSR cached in `caches.default` (30s/60s) |
| B2 Admin browser -> Worker admin API | Package edit, manual override, course publish | Single-factor admin (RISK-02 residual) |
| B3 Worker -> `MutexDurableObject` | Lock key sets (`withEntityLocks`) | Serialization only, no rollback |
| B4 Worker -> D1 | Non-atomic multi-statement writes; 100 bind-param limit | Atomicity must be app-built |
| B5 Cron (`*/15`) -> reconcile | Internal, trusted, but must be idempotent | Recovery path for interrupted fan-out |
| B6 Edge cache -> clients | Stale/cross-state data | Must never contain unpublished data |

## 2. STRIDE x Threat Scoring

### T1 Partial purchase / double charge / duplicate presale bypass (no rollback)

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| T | Debit succeeds, Worker dies before `PackagePurchase`/Items written -> money taken, nothing granted | M | H | **High** | Low |
| T | Retry/double-click creates second purchase and second debit | H | H | **High** | Low |
| T/E | Duplicate-presale guard bypassed: same student buys same package (or same tuple via another package) concurrently, or via different `idempotencyKey` | M | M | Medium | Low |
| T | Coupon consumed but purchase fails (coupon burn) | M | M | Medium | Low |
| R | Student disputes charge; no durable ledger link to purchase | L | M | Low | Low |

Mitigations: deterministic `PackagePurchase.id`/ledger key derived from `(studentId, packageId, idempotencyKey)`; unique constraints on ledger key and `(packagePurchaseId, position)`; crash-recovery via either (a) spec 7.3's existing D1 deterministic ID + guarded compensation + orphan ledger janitor with a shared "complete purchase" predicate, or (b) an explicit `completedAt` / status column (reconciled as a Tier 2 Owner decision in section 7.3); conditional debit `WHERE balance >= x`; duplicate guard evaluated INSIDE the lock set `{student, package}` and enforced across tuples; coupon redemption keyed to the purchase id; purchase endpoint rate-limited with idempotency short-circuit before lock acquisition.

### T2 Leakage of unpublished/archived course data

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| I | Public package API/SSR returns slot course title/cover/lessons/price for `DRAFT`/`ARCHIVED`/working-copy/pending-deletion course (join without status filter) | M | H | **High** | Low |
| I | Manual override or stale binding keeps exposing a course after archive; cached 30s/60s | M | M | Medium | Low |
| I | Fulfillment/notification payload or receipt exposes course content before publish | L | M | Low | Low |
| I | Unbound slot reveals the future course's identity (title) by echoing the matching-tuple metadata | L | M | Low | Low |
| I | Error messages/enumeration: 404 vs 403 reveals that an unpublished course matches a slot | L | L | Low | Low |

Mitigations: single shared projection `publicSlotView()` that is the ONLY serializer for public API, SSR, and receipts; selects an explicit allowlist and re-checks the full `ELIGIBLE` predicate at read time (`courseKind = 'MONTHLY_EXPLANATION' AND status = 'PUBLISHED' AND historical = false AND revisionOwnerId IS NULL AND deletionRequestedAt IS NULL AND archivedAt IS NULL`, plus exact tuple match to the package slot — never trust `courseId` binding alone); unbound or ineligible slots return only teaching month + "coming soon" (no course id); snapshot on receipt stores only fields already public at purchase time; cache keys include package version; archive/unbind/rebind hooks purge cache and bump package `version`; contract tests with fixtures for every non-public state.

### T3 Wrongful subscription grants

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| E | Fulfillment grants Subscription for expired purchase (`endsAt <= now`) - AC-20 | M | H | **High** | Low |
| E | Grant to anonymized/frozen/deleted student (re-entitles after `account_anonymized` revoke) | M | H | **High** | Low |
| E | Grant for wrong tuple (matching bug: wrong term/year/teacher; two published matches - AC-09) | M | H | **High** | Low |
| E/S | Forged/stale manual override binds a slot to an unrelated, more expensive course; later edit leaves override incompatible (PRD edge case 7) | M | H | **High** | Low |
| E | Replay of fulfillment grants duplicate or overlapping Subscription; overrides a revoked sub (`revokedAt`) | M | M | Medium | Low |
| E | Student crafts purchase body with other student's ids / non-package course | L | H | Medium | Low |
| T | Admin-only endpoints reachable by STUDENT (override, publish hooks) | L | H | Medium | Low |

Mitigations: fulfillment is an internal function, never an HTTP-exposed endpoint taking a student id; per-grant preconditions re-read at write time using real schema fields only: complete purchase (7.3) with `PackagePurchase.endsAt > now`, buyer `User.disabledAt IS NULL` (frozen accounts have `User.disabledAt != null`; anonymized accounts additionally have `User.disabledReason = 'anonymized'` and `User.email` ending `@anonymized.invalid` per `anonymizeStudent` in `server/src/modules/identity/profile.ts`), slot `courseId IS NULL`, course satisfies the full `ELIGIBLE` predicate and matches the immutable item snapshot tuple, and no existing active `Subscription` (`revokedAt IS NULL`) covering through `PackagePurchase.endsAt` (AC-21 skip + audit). Grant idempotency relies on the existing `Subscription @@unique([packagePurchaseId, courseId])` plus conditional insert. Revoked subscriptions are never revived: `Subscription @@unique([packagePurchaseId, courseId])` makes a second grant for the same item a no-op even when the row has `Subscription.revokedAt` set (`Subscription.revokedReason = 'account_anonymized'`). To close the TOCTOU window with `anonymizeStudent` (which acquires `user:{studentId}`), fulfillment must either include `user:{studentId}` in its lock set or re-check `User.disabledAt` after insert. Skipped items are audited (`PACKAGE_PRESALE_SKIPPED` / `package.skip` with reason `expired` | `disabled` | `anonymized` and internal student id only); see section 7.4. Deterministic tie-break for AC-09 (earliest `firstPublicationAt` / `publishedAt` / `createdAt`, then `id`) persisted into the slot snapshot. Override validation server-side: full `ELIGIBLE` predicate, same grade/subject/teacher/year/term and month; admin edit that changes any tuple field clears incompatible overrides; override changes audited (before/after) with real `actorUserId`.

### T4 Races and lock hazards

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| T | Purchase vs package edit: purchase snapshots old slots while admin rebinds | M | H | **High** | Low |
| T | Purchase vs course publish: buyer snapshot misses a slot bound a millisecond earlier/later -> slot never fulfilled (lost fulfillment) | M | H | **High** | Low |
| D | Lock deadlock from inconsistent acquisition order across purchase/edit/publish/fulfill | M | M | Medium | Low |
| D | Oversized lock set (publish locks every buyer) exceeds DO/Worker time, starves purchases | M | M | Medium | Low |
| T | Two courses published concurrently for the same slot -> both bind / both fulfill | L | M | Low | Low |
| D | Lock leak after Worker crash (TTL) blocks package for all buyers | L | M | Low | Low |

Mitigations: canonical lock ordering (sorted, de-duplicated keys, fixed prefix order `package < course < student`); lock set per operation is bounded (purchase: `{student, package}`; package edit: `{package}`; publish: `{course, package(s)}` only; per-buyer fulfillment locks `{student, purchaseId}` acquired one chunk-item at a time, never all buyers at once); `expectedVersion` CAS on package for purchase and edit; purchase snapshot taken and version-checked inside the lock; publish writes slot binding with conditional `UPDATE ... WHERE courseId IS NULL`, then fulfillment is driven from durable state ("unfulfilled items whose tuple matches a bound slot"), so ordering of purchase vs bind is irrelevant: the cron reconcile and a post-purchase "late bind" check both heal it; lock TTL + owner token with documented behavior; documented max lock set size asserted in code.

### T5 DoS, D1 100-bind and Worker limits

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| D | Batch fulfillment `INSERT`/`IN (...)` with >100 binds fails entire batch (or silently partial) | H | M | **High** | Low |
| D | Publish with hundreds/thousands of buyers exceeds CPU/subrequest/wall limits mid-loop -> permanent partial fulfillment | M | H | **High** | Low |
| D | Publish request blocks admin UX / times out and admin retries -> duplicate work | M | M | Medium | Low |
| D | Attacker spams purchase attempts to hold package lock (lock-griefing) | M | M | Medium | Low |
| D | Unbounded public package listing/SSR query cost (3 joins x N packages) | L | M | Low | Low |

Mitigations: all queries via `d1-chunk.ts` (<= 80 binds, assert in test with 100+ buyer fixture); fulfillment is a resumable job: publish only binds slot + enqueues/marks work, processes a bounded page (e.g. <= 25 buyers/invocation, time budget check) and the 15-minute cron continues via a cursor over `PackagePurchaseItem WHERE courseId IS NULL AND status = PENDING`; each item independent and idempotent so retries are safe; admin response returns `fulfilled`/`remaining` counts; per-user rate limit on purchase endpoint (existing fail-closed DO limiter) plus idempotency short-circuit before lock acquisition; public reads paginated and cached.

### T6 Post-purchase bait-and-switch

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| T | Admin edits package title/price/months/slots/teacher after sales and buyers receive different content than purchased (AC-25) | M | H | **High** | Low |
| T | Slot rebind (override change, course archive, tuple change - AC-26/27) retroactively changes what a paid buyer receives | M | H | **High** | Low |
| T | Price/coupon edit changes displayed receipt/refund basis | L | M | Low | Low |
| R | Admin silently reduces scope and no record exists | L | M | Low | Low |

Mitigations: `PackagePurchaseItem` stores immutable snapshot (tuple, teaching month, position, price allocation, titles at purchase) and `PackagePurchase` stores immutable `endsAt` and price; fulfillment matches against the SNAPSHOT tuple, never the live package; package edits only affect new purchases (`version` bump); fulfilled slot course is pinned in the item; archive of a bound course keeps buyers' existing Subscriptions and never rebinds purchased items; no UPDATE path on snapshot columns (code review check + test); receipts render from snapshot only. Whether tuple/month/`endsAt` edits on the live package are allowed after first sale (snapshot-protected, spec 4.3) or blocked (409) is reconciled as a Tier 2 Owner decision in section 7.2.

### T7 Audit and privacy

| STRIDE | Threat | L | I | Current | Residual |
| :--- | :--- | :-: | :-: | :-: | :-: |
| R | Auto-grants (system actor) not audited -> disputes cannot be resolved; existing pattern `.catch(() => undefined)` loses audit rows | H | M | **High** | Low |
| R | Manual override/package edit lacks actor, before/after | M | M | Medium | Low |
| I | Audit/log metadata includes student names, national ID, balances, coupon codes | L | H | Medium | Low |
| I | Anonymization leaves identifying data in `PackagePurchase` snapshot/notifications | M | M | Medium | Low |
| I | Notifications for auto-fulfillment visible to wrong user (IDOR on `/my-learning` pending slots, receipts) | L | H | Medium | Low |
| R | Purchases by compromised admin session (single-factor admin, RISK-02) cannot be attributed | L | H | Medium | Low |

Mitigations: `AuditEvent` for package purchase, fulfillment (`PACKAGE_PRESALE_FULFILLED`, system actor sentinel, `entityType`/`entityId`, `itemIds`, `studentIds`, `courseId`, counts), skipped items (`PACKAGE_PRESALE_SKIPPED` with reason and internal `studentId`), rebind, override, and edit; audit writes in these financial paths MUST use `auditBestEffort` / `logAuditWriteFailure` (emitting structured `audit_write_failed` logs, never `.catch(() => undefined)`) so failures are observable without blocking money-safe completion while remaining re-derivable from item state; metadata allowlist (internal IDs, enums, counts only — no PII); financial rows retained under anonymization with student reference de-identified per existing `anonymizeStudent`, no extra PII stored in snapshots; ownership check `purchase.studentId = session.userId` on all receipt and My Learning reads.

## 3. Summary Register

| ID | Risk | Current | Residual (after controls) | Owner |
| :--- | :--- | :-: | :-: | :--- |
| APK-01 | Partial purchase / double charge (T1) | **High** | Medium (7.3) | role-architect, role-backend |
| APK-02 | Duplicate presale bypass (T1) | Medium | Low | role-sa, role-backend |
| APK-03 | Unpublished/archived data leakage (T2) | **High** | Low (rebind: Medium, 7.1) | role-backend, role-frontend |
| APK-04 | Wrongful grants: expired/anonymized/frozen (T3) | **High** | Low | role-backend |
| APK-05 | Wrong tuple / forged override (T3) | **High** | Low (rebind: Medium, 7.1) | role-backend, role-sa |
| APK-06 | Purchase/edit/publish races, lost fulfillment (T4) | **High** | Low | role-architect |
| APK-07 | Lock deadlock / oversized set (T4) | Medium | Low | role-architect |
| APK-08 | D1 100-bind and Worker-limit batch failure (T5) | **High** | Low | role-data-engineer, role-backend |
| APK-09 | Bait-and-switch via edits (T6) | **High** | Medium (7.2) | role-architect, role-data-engineer |
| APK-10 | Missing/lossy audit of system grants (T7) | **High** | Low | role-backend |
| APK-11 | PII in logs/snapshots/IDOR (T7) | Medium | Low | role-backend, role-frontend |
| APK-12 | Consumer-protection: presale not clearly disclosed, `endsAt` unclear (UX/legal) | Medium | Low | role-frontend, role-ux-ui |
| APK-13 | Production D1 migration (PK rebuild for nullable `courseId`, backfill AC-29) corrupts or locks live data | **High** | **High** (until rehearsal) | role-data-engineer, role-devops-sre |

No Critical risks identified. APK-13 residual stays High until a verified D1 backup/restore rehearsal exists (see Tier 2 and S-02). APK-01 and APK-09 residual ratings reflect the recommended options in section 7 (Medium; Low if Option B is chosen).

## 4. Escalation Statement

**Unmitigated High risks (as of this review): APK-01, 03, 04, 05, 06, 08, 09, 10** (and APK-13 migration). They are design-stage: no controls are implemented yet, so each is formally unmitigated and **blocks stage exit** to implementation until the Design gate shows the section 5 controls specified and `role-judge` ACCEPTS. This is escalated to the Owner via `role-pm`.

**Tier 2 triggers (Owner approval required before proceeding):**
1. Any High/Critical risk above remaining open at design exit.
2. Change to purchase/payment (wallet debit) and entitlement (Subscription grant) flows.
3. Production D1 schema migration (new tables/columns, `PackagePurchaseItem` snapshots, backfill of legacy rows, AC-29).
4. Architecture-level and spec-departure decisions (section 7): rebind-on-archive vs revert-to-COMING_SOON (7.1), post-sale package edits vs edit-block (7.2), purchase crash-recovery without status column vs `completedAt`/status (7.3), fulfillment job model, duplicate-guard granularity, notification renderer/enum change.

**Tier 3 (forbidden without explicit session approval):** applying the migration to production, deploying, data backfill on production, force pushes.

Required pre-migration evidence: fresh encrypted D1 backup + restore rehearsal (RISK-01 runbook), pre-migration anomaly query for legacy packages (PRD edge case 6), forward-only migration explicitly covering the `PackageMember` / `PackagePurchaseItem` PK rebuild (nullable `courseId`) without triggering `PackagePurchase -> Subscription` cascade, and documented D1 restore-only rollback plan.

## 5. Mandatory Controls Checklist

### role-architect
- [ ] ADR: purchase crash-recovery model per Tier 2 decision (7.3: deterministic ID + guarded compensation + orphan ledger janitor with shared "complete purchase" predicate, or explicit `completedAt`/status column).
- [ ] ADR: fulfillment as resumable, cursor-based, idempotent job (publish binds only; cron drains); define page size and time budget.
- [ ] Lock catalog: exact key sets per operation, canonical order, max set size, TTL/owner token; no operation locks all buyers; address `user:{studentId}` vs `sub:{studentId}:{courseId}` alignment with `anonymizeStudent` (7.4).
- [ ] Snapshot immutability + "edits only affect new purchases" rule per Tier 2 decision (7.2: snapshot-protected edits with audit/UI count, or 409 edit-block after first sale).
- [ ] Cache invalidation/staleness window documented for bind/unbind/rebind/archive.
- [ ] Implement AC-26 archive fallback per Tier 2 decision (7.1: rebind with audit + `version` bump, or revert-to-COMING_SOON); never rebind purchased items.

### role-data-engineer
- [ ] Unique constraints: ledger key `WalletLedgerEntry(refType, refId)`; `PackagePurchase(studentId, idempotencyKey)`; `PackagePurchaseItem(purchaseId, position)`; `Subscription(packagePurchaseId, courseId)` (already present).
- [ ] Immutable snapshot columns on `PackagePurchaseItem` (`fulfilledAt` + tuple/names); index for the reconcile cursor.
- [ ] Forward-only migration covering `PackageMember` / `PackagePurchaseItem` PK rebuild for nullable `courseId` (preserving `PackagePurchase -> Subscription` rows, `PackageMember.course onDelete: SetNull`); backfill and AC-29 anomaly query; D1 backup + restore rehearsal first.
- [ ] All multi-row statements chunked <= 80 binds (`d1-chunk.ts`); test with >100 rows.
- [ ] Indexes for tuple match (`grade, subjectId, teacherId, academicYear, term, teachingMonth`) on slots/items.
- [ ] Retention: financial rows kept after anonymization; no PII columns added.

### role-backend
- [ ] Every grant re-validates at write time using real schema fields: complete purchase (7.3) with `PackagePurchase.endsAt > now`, buyer `User.disabledAt IS NULL`, slot unbound/tuple matches snapshot, course satisfies full `ELIGIBLE` predicate, no existing active `Subscription` covering `endsAt`.
- [ ] Deterministic IDs + conditional SQL for purchase, debit, items, subscriptions, notifications; replay is a no-op.
- [ ] Debit is conditional (`balancePiastres >= amount`), compensation/orphan janitor idempotent and keyed.
- [ ] Single public projection function (`publicSlotView`) for packages (allowlist + full `ELIGIBLE` predicate re-check); no raw joins in routes/SSR.
- [ ] Manual override validation (full `ELIGIBLE` predicate) + automatic clear on tuple edit; admin-only guard; audited.
- [ ] Fulfillment not callable via HTTP with caller-supplied student ids.
- [ ] Optimistic `expectedVersion` on edit/purchase; 409 on stale.
- [ ] Audit events for purchase/fulfill (`studentIds`, `itemIds`)/skip (`PACKAGE_PRESALE_SKIPPED` + reason)/rebind/override/edit via `auditBestEffort` / `logAuditWriteFailure` (`audit_write_failed` structured log, never `.catch(() => undefined)`); metadata allowlist, no PII.
- [ ] Rate limit purchase endpoint; idempotency short-circuit before lock.
- [ ] Ownership checks (`purchase.studentId = session.userId`) on receipt and My Learning endpoints.
- [ ] Tests: concurrent double-buy; crash between every purchase write step (reconcile/orphan janitor); expired purchase; frozen vs anonymized buyer; two matching courses; 150-buyer publish with interruption; edit-after-sale snapshot immutability; unpublished leakage matrix (all non-`ELIGIBLE` states); secret scan.

### role-frontend
- [ ] Render only from the public/receipt projection; no client-side course lookup by id for unbound/unpublished slots.
- [ ] Presale disclosure, `endsAt` (Africa/Cairo), and "coming soon" slots visible on card, `/package/:id`, checkout, receipt (AC-13, AC-28), Arabic RTL and English.
- [ ] Savings shown only for bound slots (AC-14); checkout sends `expectedVersion` and a fresh `idempotencyKey` per attempt, reused on retry; disable button while pending.
- [ ] Handle 409 (stale offer) and partial outcomes without implying a failed charge.
- [ ] No sensitive data in client logs or URLs.

## 6. Verification

- Secret scan (`scripts/secret-scan.ps1`) to be run by the requesting agent at the Design gate; this document contains no secrets or PII.
- Review is design-stage only; no code was inspected for these controls. Verify at the Code and Release gates (`role-code-reviewer`, `role-qa`, `role-security-risk`).

## 7. Reconciliation with Spec Departures (v1.1; judge-spec-001 S-04, S-06, S-07)

The functional specification (`docs/02-specs/auto-linked-packages-spec.md`) departs from three v1.0 risk assumptions. Each departure is a **Tier 2 Owner decision** routed through `role-pm`.

### 7.1 Rebind-on-archive vs revert-to-COMING_SOON (`APK-05` / `APK-03`, spec 3.3)

- **Does the security control still hold?** **Partially.** The core post-purchase invariant ("never rebind purchased items") still holds: spec 3.3 rebinds only the live `PackageMember` slot for future buyers; existing `PackagePurchaseItem` snapshots and `Subscription` rows are untouched. Wrong-tuple grant prevention (`APK-05`) and unpublished-content protection (`APK-03`) still hold because `RESOLVE` is deterministic and enforces the full `ELIGIBLE` predicate, and `publicSlotView()` re-validates `ELIGIBLE` at read time. Only the v1.0 catalog-predictability preference is weakened.
- **Residual risk:** **Medium** (was Low for predictability; `APK-03` leakage stays Low with read-time `ELIGIBLE` + cache purge). A new buyer could see a replacement course silently appear in place of an archived course if an unintended second published course matched the tuple.
- **Required conditions:** audit every automatic rebind (`PACKAGE_SLOT_BOUND` / `PACKAGE_SLOT_UNBOUND` with old/new course id and system actor sentinel); rebind bumps `CoursePackage.version` and purges public/SSR cache so any in-flight checkout receives `409 OFFER_CHANGED` and re-reviews; purchase snapshots are taken inside the `package:{id}` lock.
- **Recommendation (Tier 2):** **Option A — accept rebind-on-archive** with the conditions above (avoids avoidable "coming soon" gaps when a replacement course is already published). **Option B — revert to `COMING_SOON`** until an admin manually relinks (higher predictability, lower surprise risk). Owner to confirm.

### 7.2 Package edits allowed after sales vs blocking edits after first sale (`APK-09`, spec 4.3)

- **Does the security control still hold?** **Conditionally.** The v1.0 preventive control ("reject tuple/month/`endsAt` edits with `409` once purchases exist") is replaced by a snapshot-isolation control: `PackagePurchase` (`pricePiastres`, `endsAt`, titles) and `PackagePurchaseItem` (tuple, names, titles) are immutable, and fulfillment matches exclusively against item snapshot tuples. This holds only if **no** fulfillment, receipt, or My Learning code path reads the live `CoursePackage` row for an existing purchase.
- **Residual risk:** **Medium** (was Low). Tuple edits after sales leave existing unfulfilled items matching an older tuple than any live slot (correct for buyers, but creates operational confusion for admins who may assume edits migrate existing buyers).
- **Required conditions:** automated tests mutating every live `CoursePackage` field (title, price, `endsAt`, tuple, months) after purchase and asserting existing purchase, receipt, and fulfillment are unchanged; admin edit UI displays the active purchase count before saving; before/after `AuditEvent` (`PACKAGE_UPDATED`) with real `actorUserId`; spec explicitly forbids reading live `CoursePackage.endsAt` for any existing purchase.
- **Recommendation (Tier 2):** **Option A — accept snapshot-protected edits** with the conditions above (blocking all edits makes fixing typos or publishing corrections impossible without cloning). **Option B — block tuple/month/`endsAt` edits after first sale** and require "archive and recreate" (reduces residual risk to **Low**). Owner to confirm.

### 7.3 Purchase crash-recovery without status column vs explicit `PENDING`/`ACTIVE` status (`APK-01`, spec 7.3)

- **Does the security control still hold?** **Conditionally.** `PackagePurchase` in `schema.prisma` has no status column (`id`, `studentId`, `packageId`, `version`, `titleAr/En`, `pricePiastres`, `endsAt`, `idempotencyKey`, `createdAt`). The spec relies on existing D1 deterministic IDs (`PackagePurchase.id` and `WalletLedgerEntry` `[refType, refId]` unique key), guarded compensation (voiding unpaid rows only when no ledger debit and no subscriptions exist), and a cron orphan ledger janitor. The v1.0 atomicity goal holds only if every reader derives "complete purchase" consistently (ledger debit exists for `effectivePrice > 0`, AND all 3 `PackagePurchaseItem` rows exist) and compensation never deletes a debited purchase.
- **Residual risk:** **Medium** under Option A with all conditions met (**Medium-High** if any reader omits the completeness check). Failure modes: (1) a half-written purchase visible in receipts/My Learning or triggering the duplicate guard; (2) cron void racing an idempotent client retry on the same deterministic ID; (3) an orphaned debit if Worker dies after debit and before item writes.
- **Required conditions:** one shared `isCompletePurchase` predicate used by fulfillment, receipts, My Learning, and the duplicate guard; cron void/orphan janitor acquires the same `{wallet:{studentId}, package:{packageId}}` lock and deletes unpaid rows ONLY when zero `WalletLedgerEntry` and zero `Subscription` rows exist; if a debit exists without items, the janitor completes the items (or issues a deterministically keyed refund if completion is impossible); crash-point tests injected between every write step (a)-(e).
- **Recommendation (Tier 2):** **Option B — add nullable `completedAt` (or explicit `PENDING`/`ACTIVE` status) on `PackagePurchase`**, set last by conditional update, is **preferred by `role-security-risk`** (lowers `APK-01` residual to **Low** and eliminates derived-join ambiguity) because a production D1 migration is already required for the `PackageMember`/`PackagePurchaseItem` PK rebuild (S-02). **Option A — keep no-status flow with deterministic ID + guarded compensation + orphan ledger janitor** is acceptable (residual **Medium**) only if every condition above is enforced and tested. Owner to confirm.

### 7.4 Real schema fields for T3 / `APK-04` (verified against `schema.prisma` and `profile.ts`)

| Security Check | Verified Real Schema Field / Signal | Source |
| :--- | :--- | :--- |
| Temporarily frozen buyer | `User.disabledAt IS NOT NULL` (without anonymized marker) | `schema.prisma` (`User`), `setStudentAccountStatus` |
| Anonymized buyer (terminal) | `User.disabledAt IS NOT NULL` AND `User.disabledReason = 'anonymized'` AND `User.email` ends with `'@anonymized.invalid'` | `profile.ts` (`anonymizeStudent`, lines 786, 807, 971-982) |
| Buyer eligible to receive grant | `User.disabledAt IS NULL` | `schema.prisma` (`User`) |
| Purchase expired | `PackagePurchase.endsAt <= now` | `schema.prisma` (`PackagePurchase`) |
| Revoked subscription entitlement | `Subscription.revokedAt`, `Subscription.revokedReason` (`'account_anonymized'`), `Subscription.revokedByUserId` | `schema.prisma` (`Subscription`), `profile.ts` (lines 867-875) |
| Idempotent grant / no revive | `Subscription @@unique([packagePurchaseId, courseId])` | `schema.prisma` (`Subscription`, line 742) |

Concurrency & skip policy:
- `anonymizeStudent` sets `User.disabledAt = now` first (Step 1) under `withEntityLocks(['user:' + studentId])` and revokes active subscriptions (`revokedReason = 'account_anonymized'`), then writes `disabledReason = 'anonymized'` and `email = 'deleted-' + studentId + '@anonymized.invalid'` terminally (Step 4). Because spec 8.3 locks `sub:{studentId}:{courseId}` rather than `user:{studentId}`, fulfillment MUST either include `user:{studentId}` in its lock set (bounded at 2 keys) or re-check `User.disabledAt` after insert to close the TOCTOU window.
- When `User.disabledAt IS NOT NULL`: fulfillment MUST NOT grant a `Subscription` and MUST emit a `PACKAGE_PRESALE_SKIPPED` audit event (`reason = 'anonymized'` if terminal marker matches, else `reason = 'disabled'`). Items for temporarily frozen buyers remain `PENDING` until `PackagePurchase.endsAt` (an unfreeze before `endsAt` allows cron/fulfillment to grant); anonymized buyers are terminal and never re-entitled.

### 7.5 Control alignment with Risk-to-Spec mapping (`APK-01..13`, S-07)

Mandatory security requirements that must map 1-to-1 into the spec's Risk-to-Spec table and be verified at the Code gate:

- **Audit failure telemetry (`APK-10`):** Package purchase, fulfillment, skip, rebind, override, and edit audit writes MUST use `auditBestEffort` / `logAuditWriteFailure` (`server/src/modules/catalog/audit.ts`, emitting structured `'audit_write_failed'` error logs) — never `.catch(() => undefined)`. Admin actions record real `actorUserId`; system actions use one documented sentinel plus explicit `entityType`/`entityId`.
- **Skipped fulfillment & student IDs in audit (`APK-04`, `APK-10`):** Every skipped fulfillment item (expired, disabled, anonymized) emits `PACKAGE_PRESALE_SKIPPED` with `reason` and internal `studentId` only (no PII). `PACKAGE_PRESALE_FULFILLED` includes internal `studentIds` alongside `itemIds` (bounded <= 25 per chunk) and `courseId`.
- **Full `ELIGIBLE` predicate on single public serializer (`APK-03`, `APK-05`):** One shared `publicSlotView()` serializer is used by public API, SSR, and receipts; its read-time check enforces the full `ELIGIBLE` predicate (`courseKind = 'MONTHLY_EXPLANATION'`, `status = 'PUBLISHED'`, `historical = false`, `revisionOwnerId IS NULL`, `deletionRequestedAt IS NULL`, `archivedAt IS NULL`, plus slot tuple match) shared with `RESOLVE` and fulfillment.
- **Ownership checks (`APK-11`):** Receipts and My Learning (`upcomingPackageSlots`) enforce `PackagePurchase.studentId = session.userId` (no cross-student IDOR).
- **Pre-lock rate limit & idempotency (`APK-01`, `APK-08`):** `POST /packages/:id/purchase` applies per-user rate limiting and `(studentId, idempotencyKey)` lookup **before** acquiring `MutexDurableObject` locks.

| Control ID | Core Security Requirement | Verification Gate |
| :--- | :--- | :--- |
| APK-01 | Deterministic ID + conditional debit + crash-recovery (7.3) + pre-lock rate limit/idempotency | Design (Tier 2) + Code |
| APK-02 | Cross-package tuple coverage/duplicate guard evaluated inside lock | Code + QA |
| APK-03 | Single `publicSlotView()` enforcing full `ELIGIBLE` predicate + cache purge + `version` bump | Code + QA |
| APK-04 | Real-field write-time checks (`User.disabledAt`, `disabledReason`, `@anonymized.invalid`, `endsAt`, `Subscription.revokedAt`) + `PACKAGE_PRESALE_SKIPPED` audit + `user:{id}` lock alignment | Code + QA |
| APK-05 | Full `ELIGIBLE` override validation, deterministic `RESOLVE`, rebind audit + `version` bump (7.1) | Design (Tier 2) + Code |
| APK-06 | `expectedVersion` CAS + canonical lock ordering + durable tuple-driven recovery | Code + QA |
| APK-07 | Bounded lock sets (<= 5 keys), no all-buyers lock, sorted key order | Code |
| APK-08 | `d1-chunk.ts` (<= 80 binds), bounded fulfillment pages + cron cursor, pre-lock rate limit | Code + QA |
| APK-09 | Immutable `PackagePurchase`/`PackagePurchaseItem` snapshots + edit audit/UI count (7.2) | Design (Tier 2) + Code |
| APK-10 | `auditBestEffort` (`audit_write_failed` logging), `studentIds` in fulfill audit, `PACKAGE_PRESALE_SKIPPED` | Code |
| APK-11 | `purchase.studentId = session.userId` on receipts & My Learning; ID-only audit metadata; no PII in snapshots | Code + QA |
| APK-12 | Bilingual AR/EN presale disclosure + Cairo `endsAt` on card, detail, checkout, receipt | QA |
| APK-13 | PK rebuild migration (`courseId` nullable, `SetNull`) + pre-flight anomaly query + D1 backup/restore rehearsal | Design (Tier 2) + Release (Tier 3) |

### 7.6 Updated residual ratings and Tier 2 escalation summary

| ID | v1.0 Residual | v1.1 Residual (Option A) | v1.1 Residual (Option B) | Tier 2 Owner Decision |
| :--- | :-: | :-: | :-: | :--- |
| APK-01 | Low | **Medium** | Low (preferred) | 7.3: No-status + janitor (A) vs `completedAt`/status (B) |
| APK-03 / APK-05 | Low | **Medium** (rebind predictability) | Low | 7.1: Rebind-on-archive (A, recommended) vs revert-to-COMING_SOON (B) |
| APK-09 | Low | **Medium** | Low | 7.2: Snapshot-protected edits (A, recommended) vs block edits after sale (B) |
| APK-04 | Low | Low | Low | Resolved with real schema fields (7.4) |
| APK-13 | High | **High** (until rehearsal) | **High** (until rehearsal) | Pre-migration D1 backup/restore rehearsal + PK rebuild approval |

All v1.0 High risks remain formally unmitigated until implementation and verification pass the Code and Release gates. No Critical risks exist.
