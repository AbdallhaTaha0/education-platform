---
owner: role-sa
status: review
inputs:
  - docs/01-requirements/auto-linked-packages-prd.md
  - docs/03-architecture/system-overview.md
  - docs/04-risk/auto-linked-packages-risk.md
version: 1.1
date: 2026-12-20
---

# Functional Specification: Auto-Linked 3-Month Course Packages (`T-014`)

Scope: turns PRD `docs/01-requirements/auto-linked-packages-prd.md` (AC-01..AC-30) and Risk Assessment `docs/04-risk/auto-linked-packages-risk.md` (`APK-01..13`) into deterministic behavior grounded in the real Prisma/D1 schema (`server/prisma/schema.prisma`). No source code was edited.

## 0. Conventions and Platform Constraints

| Ref | Rule |
| :--- | :--- |
| C-1 | **No rollback on D1.** `prisma.$transaction(fn)` does not roll back. Atomicity is built from: (a) `withEntityLocks(keys, fn)` (keys sorted ascending, DO mutex); (b) deterministic IDs and UNIQUE constraints; (c) conditional SQL (`UPDATE ... WHERE <expected state>`; check affected rows); (d) guarded compensation; (e) cron reconciliation (`*/15 * * * *`). Every multi-step write below is ordered so that any prefix of its steps is a safe state that never exposes or sells a wrong-scope course and that the reconciler can complete or ignore. |
| C-2 | **D1 limits.** At most 80 bound parameters per statement (`d1-chunk.ts`; hard limit is 100). All batch sizes below respect this. |
| C-3 | **Lock keys (logical).** `package:{packageId}`, `sub:{studentId}:{courseId}`, `user:{studentId}`, `wallet:{studentId}`. Lock sets are always sorted and bounded (max 5 keys). No lock ever covers more than one `wallet:` key and no lock covers an unbounded set of buyers. |
| C-4 | **Time.** `now` = server UTC instant. `endsAt` is a UTC instant validated from Cairo wall-time by the existing `cairoDeadline` rule (DST gaps/ambiguities rejected). |
| C-5 | **Roles & Actors.** `ADMIN` / `STUDENT` only. `AuditEvent.actorUserId` is a non-null `String` (no FK to `User`). Admin actions record the acting admin's `userId`; system actions (reconcile, publish/archive hooks, fulfillment, cron) use the documented sentinel `actorUserId = "SYSTEM"` (with `metadata.trigger` in `publish | archive | delete | cron`). |
| C-6 | **Hook placement.** Reconcile hooks run **after** the originating course/package write has committed, via `ctx.waitUntil`. A hook failure never fails or rolls back the originating operation; the cron sweep (section 12) guarantees convergence. |
| C-7 | **Verified user account states (`User`).** `User` has `disabledAt DateTime?` and `disabledReason String?` (no `anonymizedAt` or `deletedAt` columns exist). Frozen accounts have `disabledAt IS NOT NULL` with `disabledReason != 'anonymized'`. Anonymized accounts (per `anonymizeStudent` in `server/src/modules/identity/profile.ts`) have `disabledAt IS NOT NULL`, `disabledReason = 'anonymized'`, and `email` ending in `@anonymized.invalid` (with all active `Subscription` rows revoked using `revokedReason = 'account_anonymized'`). |

## 1. Domain Model

### 1.1 `CoursePackage` (extended via additive columns)

| Field | Type | Rule |
| :--- | :--- | :--- |
| `id`, `titleAr`, `titleEn`, `descriptionAr`, `descriptionEn`, `pricePiastres`, `endsAt`, `status` (`DRAFT`/`PUBLISHED`/`ARCHIVED`), `version`, `createdAt`, `updatedAt` | existing | unchanged (AC-01 limits: titles 1-300, descriptions 1-5000, price positive int) |
| `grade` | string enum `FIRST_SECONDARY` / `SECOND_SECONDARY` | required (additive column, backfilled in section 13) |
| `subjectId` | FK `Subject` | required, subject must be active at write time |
| `teacherId` | FK `Teacher` | required, teacher must be active at write time |
| `academicYear` | string `YYYY/YYYY` | required; second year = first + 1 (existing `academicPlacement` validator) |
| `term` | int `1` or `2` | required |
| `mixedScope` | boolean, default `false` | `true` only for legacy packages migrated from members spanning different `academicYear`/`term` (section 13). Never settable via API. |

Invariant: a package always has exactly 3 slots (AC-03). `status` transitions: `DRAFT -> PUBLISHED`, `DRAFT/PUBLISHED -> ARCHIVED`; `ARCHIVED` is terminal and read-only (any non-GET returns `409 PACKAGE_UNAVAILABLE`). `PUBLISHED -> DRAFT` is not allowed (existing behavior preserved).

### 1.2 `PackageMember` (the "slot"; PK changed via SQLite/D1 table rebuild)

Existing schema has `@@id([packageId, courseId])`, `@@unique([packageId, position])`, and `course` with `onDelete: Cascade`. Making `courseId` nullable **requires changing the primary key** from `(packageId, courseId)` to `(packageId, position)` via a SQLite/D1 table rebuild (section 13), and changing the `course` FK action from `Cascade` to **`SetNull`** so hard-deleting a `Course` never drops a slot row or breaks the 3-slot invariant (AC-03, AC-26).

| Field | Type | Rule |
| :--- | :--- | :--- |
| `packageId`, `position` | PK `(packageId, position)`, `position` int `1..3` | Replaces old PK `(packageId, courseId)`. Existing Prisma queries using `packageId_courseId` must migrate to `packageId_position`. |
| `teachingMonth` | `YYYY-MM` | required; `@@unique([packageId, teachingMonth])`. **Canonical slot identity across edits** (section 3.5). `position` is derived by sorting slots by `teachingMonth ASC` and numbering `1..3` on every save. Months need not be consecutive and are not validated against `academicYear` boundaries (PRD edge case 6.1). |
| `courseId` | FK `Course`, **nullable**, **`onDelete: SetNull`** | `NULL` = unbound (`COMING_SOON`). Previously `NOT NULL` with `onDelete: Cascade`. Partial unique index `UNIQUE(packageId, courseId) WHERE courseId IS NOT NULL` prevents the same course appearing twice in one package. Non-unique index on `(courseId)` supports `onCourseInvalidated`. |
| `bindingMode` | string enum `AUTO` / `MANUAL` | `MANUAL` implies `courseId` not null. Default `AUTO`. |
| `scopeException` | boolean, default `false` | `true` only on legacy slots of `mixedScope` packages whose course tuple differs from the package scope (section 13). |
| `legacyGrade`, `legacySubjectId`, `legacyTeacherId`, `legacyAcademicYear`, `legacyTerm` | nullable | Populated only when `scopeException = true` (migrated snapshot of that legacy course's tuple); `NULL` on all ordinary slots. |
| `boundAt` | datetime nullable | set when `courseId` changes to non-null; cleared when unbound |

Derived slot tuple: `T(slot) = (pkg.grade, pkg.subjectId, pkg.teacherId, pkg.academicYear, pkg.term, slot.teachingMonth)`.

### 1.3 `PackagePurchase` & `PackagePurchaseItem`

**`PackagePurchase` (real existing columns + optional completion marker):**
Existing columns in `schema.prisma`: `id`, `studentId` (FK `User`), `packageId`, `version`, `titleAr`, `titleEn`, `pricePiastres` (effective paid amount in piastres), `endsAt`, `idempotencyKey`, `createdAt`, with `@@unique([studentId, idempotencyKey])` and `@@index([studentId, createdAt])`.
- `PackagePurchase` has **no** `revokedAt` column (revocation lives on `Subscription.revokedAt` / `revokedReason`).
- Coupon linkage uses the existing `CouponRedemption` table (`couponId`, `studentId`, `purchaseId`, `discountPiastres`, `@@unique([couponId, studentId])`). If receipts need the pre-discount list price without joining `CouponRedemption`, an additive nullable `listPricePiastres Int?` may be added (no table rebuild).
- **Completion status (Tier 2 Owner decision — section 16.1 departure (c)):** Under recommended Option B (since a D1 migration is already required), add additive nullable `completedAt DateTime?` on `PackagePurchase` (backfilled to `createdAt` for legacy rows) set last via conditional update once debit and all 3 items exist. Under Option A (no new column), "complete purchase" is derived via a single shared predicate (`WalletLedgerEntry` debit exists for `refId = purchase.id` — or `pricePiastres = 0` — AND 3 `PackagePurchaseItem` rows exist). In either option, `PackagePurchase` is **never** table-rebuilt (`Subscription.packagePurchaseId` has `onDelete: Cascade`).

**`PackagePurchaseItem` (PK changed via SQLite/D1 table rebuild):**
Existing schema has `@@id([purchaseId, courseId])` and `@@unique([purchaseId, position])` with `titleAr String`, `titleEn String`. Making `courseId` nullable **requires changing the primary key** from `(purchaseId, courseId)` to `(purchaseId, position)` via a SQLite/D1 table rebuild (section 13). Existing Prisma queries using `purchaseId_courseId` must migrate to `purchaseId_position`.

| Field | Type | Rule |
| :--- | :--- | :--- |
| `purchaseId`, `position` | PK `(purchaseId, position)`, `position` int `1..3` | Replaces old PK `(purchaseId, courseId)`. Exactly 3 rows per purchase. |
| `courseId` | **nullable** (plain string snapshot, no FK) | `NULL` = slot unbound at purchase time or not yet fulfilled. |
| `titleAr`, `titleEn` | **nullable** (`String?`, existing column names) | Stamped when `courseId` is bound (at purchase or fulfillment); `NULL` while unbound. |
| `grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth` | required snapshot | Immutable slot tuple (AC-18, AC-25). No UPDATE path on snapshot tuple columns. Composite index `(grade, subjectId, teacherId, academicYear, term, teachingMonth, courseId)` supports `fulfillTuple`. |
| `subjectNameAr`, `subjectNameEn`, `teacherNameAr`, `teacherNameEn` | existing nullable string snapshots | Populated at purchase time for display even if subject/teacher is later renamed or deactivated. |
| `fulfilledAt` | datetime nullable | Set when entitlement for this slot is settled (subscription created or already covered). Index on `(fulfilledAt, purchaseId)` supports cron recovery. |

Item states (derived, never stored):

| State | Condition | UI badge |
| :--- | :--- | :--- |
| `FULFILLED` | `courseId` and `fulfilledAt` not null | active / link to course |
| `PENDING` | `fulfilledAt` null and `purchase.endsAt > now` | `قريبًا` / `Coming soon` |
| `EXPIRED` | `fulfilledAt` null and `purchase.endsAt <= now` | `انتهت صلاحية الباقة` / `Package expired` |

`courseId` set with `fulfilledAt` null is a transient "bound, subscription pending" state; it is displayed as `PENDING` and repaired by recovery (section 8.5).

### 1.4 `Subscription` (unchanged shape)

`courseId` stays `NOT NULL`. Package subscriptions have `packagePurchaseId` set, `startsAt`, `expiresAt = purchase.endsAt`. The constraint `@@unique([packagePurchaseId, courseId])` **already exists** in `schema.prisma` (line 742). A `Subscription` is **only ever created for a bound published course**; unbound slots exist solely as `PackagePurchaseItem` rows with `courseId = NULL`. Revoked subscriptions (`revokedAt IS NOT NULL`) are never revived; the existing unique constraint makes any duplicate insert for the same `(packagePurchaseId, courseId)` a no-op.

### 1.5 `ReconcileState` (new, tiny)

Key/value row `(key PK, value)` holding cron cursors (`pkg.slotSweep`, `pkg.fulfillSweep`). Cursor loss is harmless (sweep restarts from the beginning).

### 1.6 Notification Emission & Dedupe (real `NotificationEvent` + `NotificationAudience`)

Uses the real `NotificationEvent` and `NotificationAudience` models in `server/prisma/schema.prisma`:
- **Event row (`NotificationEvent`):**
  - `eventKey`: `"pkgslot:" + purchaseId + ":" + position` (`@unique` provides idempotent dedupe; upsert with empty `update: {}` or `P2002` conflict means "already notified" and is silently skipped).
  - `type`: `SUBSCRIPTION_GRANTED` (no `NotificationType` enum migration required; `presentNotification` already maps `SUBSCRIPTION_GRANTED` to `{ kind: 'COURSE_LEARN', slug }`).
  - `courseId`: the fulfilled course's `id`.
  - `customTitleAr` / `customTitleEn`: `"تم فتح كورس ضمن باقتك"` / `"Package course unlocked"`.
  - `customBodyAr` / `customBodyEn`: bilingual package-unlock copy (section 8.3; both languages are stored on the event because `User` has no locale column and the client selects AR/EN at render time).
  - `recordedAt = now`, `occurredAt = now`, `expiresAt = now + NOTIFICATION_RETENTION_MS`, `nextAttemptAt = now`.
- **Audience row (`NotificationAudience`):** one row `(eventId, recipientId = studentId)` created alongside the event (`INSERT OR IGNORE` / nested `audience: { create: { recipientId } }`).
- **Delivery:** best-effort immediate `materializeNotification(prisma, event.id, studentId)` -> update `deliveryStatus = 'COMPLETED'` -> `pushAndMarkDelivered(prisma, studentId)` (`UserRealtimeDurableObject`). If immediate materialization or push fails transiently, the existing scheduled notification delivery cron remains the durable fallback.
- **Required renderer update (`server/src/modules/notifications/presentation.ts`):** `presentNotification` currently honors `customTitleAr/En` and `customBodyAr/En` only for `ADMIN_ANNOUNCEMENT` and `RECHARGE_SUBMITTED`. Extend that branch to include `SUBSCRIPTION_GRANTED` when custom fields are non-null, falling back to `COPY.SUBSCRIPTION_GRANTED` for existing manual grants.

## 2. Matching Rule and Tie-Break (AC-03, AC-04, AC-08, AC-09)

### 2.1 Eligibility predicate `ELIGIBLE(course, tuple)`

Implemented as one shared function used by slot reconciliation, manual override validation, public serialization (section 6), purchase validation (section 7.3), and fulfillment (section 8). All 7 conditions must hold:
1. `courseKind = 'MONTHLY_EXPLANATION'` (never `'REVISION'`)
2. `status = 'PUBLISHED'`
3. `historical = false`
4. `revisionOwnerId IS NULL` (a working-copy draft is never eligible)
5. `archivedAt IS NULL`
6. `deletionRequestedAt IS NULL`
7. `(grade, subjectId, teacherId, academicYear, term, teachingMonth)` equals `tuple` exactly (no nulls, no wildcard)

### 2.2 Ordering `RESOLVE(tuple)`

Among eligible courses, pick the first by:
`COALESCE(firstPublicationAt, publishedAt, createdAt) ASC`, then `publishedAt ASC NULLS LAST`, then `createdAt ASC`, then `id ASC`.
`RESOLVE` returns one course id or `NULL`. It is a pure function of DB state and is used identically by slot binding and by purchase-item fulfillment.

## 3. Slot Binding State and Stability (AC-04, AC-09, AC-10, AC-26, AC-27)

### 3.1 Slot states

| State | `courseId` | `bindingMode` |
| :--- | :--- | :--- |
| Unbound | `NULL` | `AUTO` |
| Auto-bound | course id | `AUTO` |
| Pinned | course id | `MANUAL` |

### 3.2 `reconcileSlot(slot)` (single, idempotent, runs under `package:{id}` lock)

1. If `slot.courseId IS NULL` and `slot.bindingMode = MANUAL` (e.g. after `onDelete: SetNull` on a hard-deleted course): treat as invalid and proceed to step 3.
2. If `slot.bindingMode = MANUAL` and `courseId` not null and the bound course still satisfies `VALID(slot)` (below): no-op.
3. If `slot.bindingMode = AUTO` and `courseId` not null and bound course satisfies `VALID(slot)`: no-op (**stability**: a later-published duplicate never replaces it).
4. Otherwise (bound course invalid, or `courseId` NULL): set `bindingMode = AUTO` (a `MANUAL` pin on an invalid course is **cleared**), compute `c = RESOLVE(T(slot))` (never matching the invalid prior course), and write `courseId = c`, `boundAt = c ? now : NULL` with CAS `UPDATE PackageMember SET courseId = :c, bindingMode = 'AUTO', boundAt = :boundAt WHERE packageId = :pkgId AND position = :pos AND courseId IS :old AND bindingMode = :oldMode`. 0 rows affected means someone else changed it: re-read and loop at most 3 times, then give up (cron retries).
5. If the stored `courseId` changed:
   - If the slot **rebound** from one course to another or became **unbound** (invalidated), bump `CoursePackage.version = version + 1` so any in-flight stale checkout review receives `409 OFFER_CHANGED` and re-reviews (per Risk 7.1).
   - Write `AuditEvent` (`PACKAGE_SLOT_BOUND`, `PACKAGE_SLOT_REBOUND`, or `PACKAGE_SLOT_UNBOUND` with `previousCourseId`, `newCourseId`, `reason`) using `auditBestEffort` (section 11), then purge caches (section 6.1).

`VALID(slot)` = `ELIGIBLE(course, T(slot))`, **except** for `scopeException` slots, which use `ELIGIBLE(course, legacyTuple)` where `legacyTuple = (slot.legacyGrade, slot.legacySubjectId, slot.legacyTeacherId, slot.legacyAcademicYear, slot.legacyTerm, slot.teachingMonth)`. Ordinary slots never set `scopeException`.

### 3.3 Decisions on bound-course events (answers PRD edge case 6.2; Tier 2 Owner decision — see 16.1(a))

| Event on bound course | AUTO slot | MANUAL slot | Existing Subscriptions / purchase items |
| :--- | :--- | :--- | :--- |
| Archived (`status != PUBLISHED` or `archivedAt != NULL`) | Rebind to next eligible `RESOLVE` result, else become unbound (`COMING_SOON`); bump `CoursePackage.version` | Cleared to `AUTO`, then same as `AUTO` | Untouched (platform archival policy applies; no refund) |
| `deletionRequestedAt` set | same | same | untouched |
| Permanent hard delete (`CatalogDeletionOperation` completion) | `onCourseInvalidated(courseId)` runs **before** `DELETE FROM Course`; if missed, `onDelete: SetNull` preserves the slot row with `courseId = NULL` and cron clears `MANUAL`/reconciles | same | untouched (historical snapshots have no FK to `Course`) |
| Metadata drift (tuple or `courseKind` no longer equals slot tuple, via `publishWorkingCopy` or `updateCourse`) | same | same | untouched |
| Restored later (`unarchiveCourse`, drift reverted) | Never reclaims its old slot by itself; participates in `RESOLVE` like any other course for unbound slots | n/a (pin was cleared) | n/a |

Rationale for rebind over revert-and-wait: `RESOLVE` is deterministic and only runs when the current binding is already invalid, avoiding an unnecessary "coming soon" when a valid published course exists. Because this departs from PRD AC-26 ("revert to unbound") and Risk v1.0, it is escalated as Tier 2 Owner decision 16.1(a).

### 3.4 Manual override (AC-10)

Admin may pin a course on a slot when saving the package (`slots[i].overrideCourseId`). Validation (all must hold, else `409 PACKAGE_SLOT_OVERRIDE_INVALID` with `field = slots[i].overrideCourseId` and `reason` in `NOT_FOUND | NOT_PUBLISHED | NOT_MONTHLY | HISTORICAL_OR_WORKING_COPY | DELETION_REQUESTED | TUPLE_MISMATCH | DUPLICATE_IN_PACKAGE`): the course satisfies `ELIGIBLE(course, T(slot))` computed with the **new** package scope/month of this same request. A course may appear at most once per package (enforced both in validation and by the partial unique index on `PackageMember(packageId, courseId)`). The same course may be bound in many packages.

`overrideCourseId` semantics per slot (matched by `teachingMonth`) in a save request:

| Value | Effect |
| :--- | :--- |
| absent | keep current mode/binding **if** neither the 5-field package scope changed nor this `teachingMonth` is new; otherwise cleared (3.5) |
| `null` | clear pin: `bindingMode = AUTO`, then `reconcileSlot` (may auto-bind) |
| course id | validate, then pin (`MANUAL`) |

### 3.5 Slot identity and clearing on scope or month edits (answers PRD edge case 6.7)

**Slot identity across edits is `teachingMonth`**, not `position`. Positions `1..3` are always re-derived by sorting the 3 `teachingMonth` values ascending.
- **Scope edit:** If any of `grade`, `subjectId`, `teacherId`, `academicYear`, `term` changes, **all 3** slots are reset (`bindingMode = AUTO`, `courseId = NULL`, `boundAt = NULL`, `scopeException = false`, `legacy* = NULL`), `mixedScope` is cleared to `false`, request-supplied overrides are validated against the new scope and applied, and `reconcileSlot` runs on each `AUTO` slot.
- **Month-only edit:** Any `teachingMonth` present in both the old and new slot sets **carries over** its existing `courseId`, `bindingMode`, `boundAt`, and `scopeException` (even if its derived `position` shifts — e.g. changing `[2026-10, 2026-11, 2026-12]` to `[2026-11, 2026-12, 2027-01]` carries over `2026-11` and `2026-12` to positions 1 and 2, drops `2026-10`, and initializes `2027-01` as unbound `AUTO` at position 3). Unchanged carried-over slots keep their binding untouched even if a different course exists (stability).
- Reset or dropped bindings are logged as `PACKAGE_SLOT_UNBOUND reason=SCOPE_EDIT`.

## 4. Package Admin Operations (AC-01, AC-02, AC-11, AC-25, AC-30)

### 4.1 Create / update `PUT|POST` admin package (ADMIN only)

Request: all scalar fields of 1.1, `slots: [{ teachingMonth, overrideCourseId? }] x3`, and on update `expectedVersion`.

Validation (any failure returns the error with `field`, nothing is written):

| Check | Failure |
| :--- | :--- |
| Required bilingual fields present and within length | `400 VALIDATION_ERROR` |
| `grade`, `academicYear`, `term`, `teachingMonth` formats | `400 VALIDATION_ERROR` |
| `subjectId`/`teacherId` exist and active | `400 VALIDATION_ERROR` (`field=subjectId\|teacherId`) |
| `slots.length != 3` or duplicate `teachingMonth` | `400 VALIDATION_ERROR` (`field=slots`) |
| `endsAt` invalid Cairo wall time / DST gap | `400 VALIDATION_ERROR` (`field=endsAt`) |
| `status = PUBLISHED` and `endsAt <= now` | `409 OFFER_EXPIRED` |
| update on `ARCHIVED` package | `409 PACKAGE_UNAVAILABLE` |
| `expectedVersion != version` | `409 OFFER_CHANGED` |
| override invalid | `409 PACKAGE_SLOT_OVERRIDE_INVALID` |

### 4.2 Write algorithm (inside `withEntityLocks([package:{id}])`; create uses lock `package:new:{idempotencyKey or random id}`)

Write order is strictly C-1 safe so a mid-flight D1 failure can **never** leave a package with a new scope pointing at old-scope courses:
1. Re-read package and its 3 slots; verify `expectedVersion` (CAS in step 3 too) and run all validations (4.1, 3.4).
2. **Pre-clear invalidated bindings BEFORE updating `CoursePackage` (update path only):** For every existing slot whose binding is invalidated (all 3 slots on a scope change; or any existing slot whose `teachingMonth` is removed or whose override is cleared/replaced), execute `UPDATE PackageMember SET courseId = NULL, bindingMode = 'AUTO', scopeException = false, boundAt = NULL WHERE packageId = :id AND position IN (...)`.
   - *Crash safety:* If step 3 fails after step 2, `CoursePackage` still has the old scope and old `version`; cleared slots are safely `COMING_SOON` (never wrong-scope) until admin retries or cron rebinds them.
3. **CAS package write:** Update `CoursePackage` with `UPDATE CoursePackage SET ..., mixedScope = :newMixedScope, version = version + 1 WHERE id = :id AND version = :expected` (create path: `INSERT CoursePackage`). 0 rows affected: `409 OFFER_CHANGED`.
   - *Crash safety:* If step 4 fails after step 3, `CoursePackage` has the new scope and all scope-invalidated slots already have `courseId = NULL`. Read-time (section 6) and purchase-time (section 7.3) full-tuple `VALID(slot)` checks further guarantee that any slot whose `teachingMonth`/course does not satisfy `VALID(slot)` is treated as `COMING_SOON`/unbound. Exposure window for wrong-scope courses: **zero** (at worst transient `COMING_SOON` until admin retry or cron).
4. **Write target 3 slots (by `teachingMonth` identity):** Apply carried-over bindings (for unchanged `teachingMonth` on non-scope edits), new `teachingMonth` values sorted ascending into positions `1..3`, and any validated `overrideCourseId` (`MANUAL`). To avoid `@@unique([packageId, teachingMonth])` collisions when positions shift (e.g. `[A,B,C] -> [B,C,D]`), delete dropped-month rows or stage position updates in non-colliding order within the 3 rows.
5. Run `reconcileSlot` synchronously for every `AUTO` slot with `courseId IS NULL` so the response already shows binding results (AC-04).
6. Write `AuditEvent`s (`PACKAGE_CREATED` / `PACKAGE_UPDATED` with changed field names and before/after scope summary, `PACKAGE_SLOT_OVERRIDE_SET` / `PACKAGE_SLOT_OVERRIDE_CLEARED` per pin change, `PACKAGE_ARCHIVED`) via `auditBestEffort` (section 11). Purge caches (section 6.1).
7. Response: package with `slots[]` each `{ position, teachingMonth, bindingMode, state: BOUND | COMING_SOON, course?: { id, titleAr, titleEn, status } }` plus `existingPurchaseCount` (for admin visibility, Risk 7.2).

Draft packages are reconciled the same way as published ones. Archive (`status = ARCHIVED`) skips validation 4.1 rows for slots/overrides entirely (AC-11): it only needs `expectedVersion`, never fails because a slot is unbound or a course was archived/deleted.

### 4.3 Post-purchase edits (AC-25; Tier 2 Owner decision — see 16.1(b))

Any admin edit increments `version` and affects only future purchases. Existing `PackagePurchase` (`endsAt`, `pricePiastres`, `titleAr/En`) and `PackagePurchaseItem` (full tuple snapshot) rows are immutable and are **never** re-read from the live `CoursePackage` after purchase creation (fulfillment uses item tuples, section 8; receipts and My Learning read `PackagePurchase` + `PackagePurchaseItem` only). Admin UI displays `existingPurchaseCount` before saving edits to a package with prior sales.

## 5. Triggers (AC-06, AC-07, AC-19)

| # | Trigger | Hook (after commit) |
| :- | :--- | :--- |
| T1 | Package create/update | synchronous `reconcileSlot` on `AUTO` slots (4.2 step 5) |
| T2 | `requestTransition` `READY -> PUBLISHED` | `onCoursePublished(courseId)` |
| T3 | `publishWorkingCopy` (canonical course now has new metadata) | `onCoursePublished(canonicalCourseId)` **and** `onCourseInvalidated(canonicalCourseId)` for packages bound under its old tuple |
| T4 | `unarchiveCourse` to `PUBLISHED` | `onCoursePublished(courseId)` |
| T5 | `updateCourse` on a `PUBLISHED` course changing any of the 6 tuple fields or `courseKind` | `onCoursePublished(courseId)` + `onCourseInvalidated(courseId)` |
| T6 | Course archived (`ARCHIVED`), `deletionRequestedAt` set, or **before** hard delete in `CatalogDeletionOperation` completion (deletion-request cancelled: no-op, course becomes eligible again) | `onCourseInvalidated(courseId)` |
| T7 | Cron `*/15`: slot sweep + fulfillment sweep (section 12) | same functions |

`onCourseInvalidated(courseId)`: select slots with `courseId = :courseId` (index on `PackageMember.courseId`), process in pages of 20 packages, each under `package:{id}`, run `reconcileSlot` (3.2).

`onCoursePublished(courseId)`:
1. Load course; if not `ELIGIBLE` for its own tuple (e.g. working-copy owner) stop.
2. **Slots:** select `PackageMember` with `courseId IS NULL AND bindingMode = AUTO` whose package is `status != ARCHIVED` and whose scope equals the course tuple (join on the 5 package scope columns plus `teachingMonth`); pages of 20; for each, under `package:{id}`, run `reconcileSlot` (calls `RESOLVE`, so the canonical first-published winner binds).
3. **Buyers:** run `fulfillTuple(tuple)` (section 8) with a budget of 200 items, remainder left for cron.
4. Purge caches (section 6.1).

Hooks are idempotent and may run concurrently or repeatedly with no ill effect.

## 6. Public / SSR Shape (AC-12, AC-13, AC-14, AC-08)

Public list and `/package/:id` (also SSR `/ar|en/package/:id`) return packages where `status = PUBLISHED`, subject and teacher active, `endsAt > now`. Package `available = true` with 0..3 bound slots; `available = false` (still reachable by id for existing receipts but listed nowhere) when `endsAt <= now`.

**Single public serializer requirement (`APK-03`):** All public package list, `/api/packages/:id`, SSR `/ar|en/package/:id`, and checkout review responses MUST pass through one shared allowlisted projection function `publicPackageView(pkg, slotsWithCourse)` / `publicSlotView(pkg, slot, course)`. Raw Prisma joins in routes or SSR handlers are forbidden.

```
Package {
  id, titleAr, titleEn, descriptionAr, descriptionEn, pricePiastres, endsAt,
  grade, subject{id,nameAr,nameEn}, teacher{id,nameAr,nameEn},
  academicYear, term, available, presale: boolean /* true if any slot COMING_SOON */,
  savingsPiastres?: number,          // omitted unless rule below holds
  slots: [3] { position, teachingMonth,
               state: "AVAILABLE" | "COMING_SOON",
               course?: { id, slug, titleAr, titleEn, coverUrl? } }  // present only when AVAILABLE
}
```

Rules:
- `publicSlotView` marks a slot `AVAILABLE` **only if** `slot.courseId` is non-null **and** the joined `Course` passes the full `VALID(slot)` / `ELIGIBLE` predicate (`courseKind === 'MONTHLY_EXPLANATION'`, `status === 'PUBLISHED'`, `revisionOwnerId === null`, `historical === false`, `archivedAt === null`, `deletionRequestedAt === null`, and exact tuple match against `T(slot)` or `legacyTuple` for `scopeException`). Any bound-but-ineligible or tuple-mismatched course is rendered `COMING_SOON` with `course` omitted. Public responses never contain unpublished course ids, slugs, titles, durations, or counts (AC-08).
- Explicit allowlist: no `bindingMode`, `version`, `overrideCourseId`, `mixedScope`, `scopeException`, or admin fields in the public shape. `version` is returned only by the authenticated checkout review.
- `savingsPiastres = sumOfStandalonePricesOfAvailableCourses - pricePiastres`, present only if all 3 slots are `AVAILABLE`, each course has an active plan, and the result is `> 0` (AC-14).
- Bound-course content (title, cover, lessons) is read live from `Course` (AC-05); there is no copy.
- Slot rendering (AR/EN): `AVAILABLE` shows localized title, localized month (`أكتوبر 2026` / `October 2026`), badge `متاح الآن` / `Available now`, and a link. `COMING_SOON` shows month, `{subject} - {teacher}`, badge `قريبًا` / `Coming soon`, no link, `aria-disabled`.
- Presale disclosure (shown whenever `presale = true`, also at checkout): AR `الكورسات المنشورة تُفتح فورًا بعد الشراء، والكورسات القادمة تُفتح تلقائيًا بمجرد نشرها، وجميعها تنتهي صلاحيتها في {endsAt} بتوقيت القاهرة. لا يوجد استرداد إذا تأخر النشر.` / EN `Published courses unlock right after purchase. Upcoming courses unlock automatically as soon as they are published. All access ends on {endsAt} (Cairo time). No refund if publishing is delayed.`

### 6.1 Cache freshness (PRD NFR 3)

On any slot binding change (3.2 step 5), package write, or course publish/invalidate hook, the system purges the `caches.default` entries for the public package list and the affected `/api/packages/:id` and SSR `/ar|en/package/:id` URLs, best-effort. If a purge fails, the maximum staleness is 30 s + 60 s SWR for API and 60 s for SSR. Purchase never depends on cache: review/purchase read the DB under lock.

## 7. Presale Purchase (AC-15, AC-16, AC-17, AC-18, AC-25)

### 7.1 Review `POST /packages/:id/review` (STUDENT)

Returns `{ packageId, version, pricePiastres, endsAt, effectivePrice?, slots[3] (via publicSlotView), existingAccess: { courseIds[] }, coveredSlotPositions[], warnings[] }`.
- Guards: authenticated `STUDENT`, legal consent, `User.disabledAt IS NULL` (existing). `ADMIN` gets `403`.
- Package must be `PUBLISHED` and `endsAt > now`, else `409 OFFER_EXPIRED` (past) or `409 PACKAGE_UNAVAILABLE` (draft/archived).
- Coupon preview per AC-17 using existing coupon validation (any number of bound slots).
- `warnings` contains `EXISTING_ACCESS` when the student has active, non-revoked access (`startsAt <= now`, `expiresAt IS NULL OR > now`) to 1 or 2 bound slot courses. The review fails with `409 ALREADY_SUBSCRIBED` when `purchasable = false` (7.2).

### 7.2 Coverage and duplicate guard (answers PRD edge case 6.3)

For slot `s` of package `P` and student `u`:
- `Owned(s)`: `s.courseId` not null, `VALID(s)` holds, and `u` has active non-revoked access to `s.courseId`.
- `CoveredByPurchase(s)`: `u` has a **complete** `PackagePurchase` (any package; section 1.3 completion predicate) with `endsAt > now` **and** `endsAt >= P.endsAt` and a `PackagePurchaseItem` whose snapshot tuple equals `T(s)` (item not required to be bound).
- `Covered(s) = Owned(s) OR CoveredByPurchase(s)`.

`purchasable = NOT (Covered(s1) AND Covered(s2) AND Covered(s3))`.

**Granularity decision:** match by slot **tuple across any package**, not by `packageId`. Justification: prevents paying again for a month the student already owns or is already due to receive across re-issued bundles, while `endsAt >= P.endsAt` keeps a later-ending package purchasable because it genuinely extends access. Purchase never shortens/revokes any existing subscription.

### 7.3 Purchase algorithm `POST /packages/:id/purchase` (STUDENT)

Body: `packageId`, `expectedVersion`, `idempotencyKey`, optional `couponCode`.

1. **Pre-checks (BEFORE acquiring any lock — `APK-01`, `APK-08`):**
   - Auth (`STUDENT` only, `403` for `ADMIN`), legal consent, `User.disabledAt IS NULL`.
   - **Per-user rate limit** (existing fail-closed DO rate limiter) to prevent lock-griefing.
   - **Idempotency short-circuit:** lookup `PackagePurchase` by `(studentId, idempotencyKey)`. If a **complete** purchase already exists, return its receipt (`200`, same body) immediately without taking locks. If an incomplete purchase exists, proceed to step 2 so the locked path resumes from the first missing step.
2. **Candidate lock keys:** `package:{P}`, `wallet:{u}`, plus `sub:{u}:{c}` for each currently bound slot course `c` satisfying `VALID(slot)` (`<= 3` keys; total `<= 5` keys). Run `withEntityLocks(sorted keys)`. If a binding changes between key computation and lock acquisition (re-read inside lock shows a valid bound course not in the key set), release and retry once with the new key set; second mismatch returns `409 OFFER_CHANGED`.
3. **Inside the lock:** re-read package and slots with joined courses; `status = PUBLISHED` else `409 PACKAGE_UNAVAILABLE`; `endsAt > now` else `409 OFFER_EXPIRED`; `version = expectedVersion` else `409 OFFER_CHANGED`. Evaluate `VALID(slot)` for each of the 3 slots: any slot whose `courseId` fails `VALID(slot)` is treated as **unbound (`courseId = NULL`, `COMING_SOON`)** so a buyer can never be sold a wrong-scope or unpublished course (C-1 / S-05).
4. Evaluate `purchasable` (7.2) else `409 ALREADY_SUBSCRIBED`.
5. Price: apply coupon with existing rules (`COUPON_INVALID`, `COUPON_WALLET_ONLY`, `COUPON_EXHAUSTED`, `COUPON_ALREADY_USED`); `effectivePrice = max(0, pricePiastres - discountPiastres)`. Balance `< effectivePrice` returns `402 INSUFFICIENT_FUNDS`.
6. **Ordered idempotent writes** (deterministic IDs derived from `(studentId, packageId, idempotencyKey)` hash):
   - (a) Upsert `PackagePurchase` row (`pricePiastres = effectivePrice`, `endsAt`, `titleAr/En`, `version`; under Option B `completedAt = NULL`).
   - (b) Upsert 3 `PackagePurchaseItem` rows (`PK = (purchaseId, position)`) with immutable tuple snapshot from `T(slot)` (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`, subject/teacher names) and, only for slots passing `VALID(slot)`, `courseId` plus `titleAr`/`titleEn` (otherwise `NULL`).
   - (c) If `effectivePrice > 0`: insert `WalletLedgerEntry` (`entryType = DEBIT_PURCHASE`, `refType = 'PACKAGE_PURCHASE'`, `refId = purchase.id`, unique `[refType, refId]`) and conditional balance debit `UPDATE Wallet SET balancePiastres = balancePiastres - :x WHERE userId = :u AND balancePiastres >= :x`.
   - (d) If coupon applied: upsert `CouponRedemption` (`couponId`, `studentId`, `purchaseId = purchase.id`, `discountPiastres`, unique `[couponId, studentId]`).
   - (e) Under Option B: mark `PackagePurchase.completedAt = now` via conditional `UPDATE ... WHERE id = :id AND completedAt IS NULL`.
   - (f) For each bound item (`courseId IS NOT NULL`), run `ensureSubscription(item, startsAt = purchase.createdAt)` (section 8.3).
7. **Compensation / recovery (see 16.1(c)):**
   - A crash after (a) and before (e) leaves an incomplete purchase; replaying the same `idempotencyKey` resumes from the first missing step.
   - Cron (section 12) handles incomplete purchases older than 15 minutes **under `[package:{P}, wallet:{u}]` lock**: if a debit ledger entry exists, complete missing items and mark complete (never delete a debited purchase); if **no** debit ledger entry and **no** subscriptions exist, delete the incomplete items and purchase row.
   - If step (f) was interrupted after (e), the fulfillment recovery sweep (8.5) completes it.
8. Write `AuditEvent` `PACKAGE_PURCHASED` via `auditBestEffort` (section 11). Return purchase receipt (section 9.2).

Subscriptions are created only for bound slots (0..3). Unbound slots stay as items with `courseId = NULL` (the presale obligation).

## 8. Fulfillment (AC-19, AC-20, AC-21, AC-22)

### 8.1 Entry points

`fulfillTuple(tuple, budget)` (internal-only, from `onCoursePublished` and cron; never an HTTP endpoint taking a caller-supplied student id) and `fulfillItem(item)` (recovery). Fulfillment is driven strictly by **item tuples**, never by the live package (AC-25).

### 8.2 `fulfillTuple(tuple, budget)`

1. `c = RESOLVE(tuple)`; if `NULL` return.
2. Page through candidate items with keyset cursor `ORDER BY purchaseId ASC, position ASC LIMIT 25`:
   - `item.courseId IS NULL`
   - item tuple columns `= tuple` (composite index on tuple columns + `courseId`)
   - join `PackagePurchase`: **complete purchase** (section 1.3 predicate) and `purchase.endsAt > now`
   - join `User`: `user.disabledAt IS NULL` (excludes both frozen and anonymized accounts; see 8.3 step 1 for skip auditing).
3. Per item (sequential, not parallel; each its own lock): `fulfillItem(item, c)`.
4. Stop after `budget` items; the remainder is picked up by cron (8.5). Batches never bind more than 25 rows / 80 params per statement (C-2).

### 8.3 `fulfillItem(item, c)` / `ensureSubscription` (idempotent, lock `sub:{studentId}:{courseId}`)

1. Under `sub:{studentId}:{c}` lock, re-read `item`, `PackagePurchase`, and buyer `User` (`id`, `disabledAt`, `disabledReason`, `email`).
   - If purchase is incomplete: return (not ready).
   - If `purchase.endsAt <= now`: audit `PACKAGE_PRESALE_SKIPPED` (`reason = 'EXPIRED'`) via `auditBestEffort` and return (AC-20; item stays `EXPIRED` derived).
   - If `user.disabledAt IS NOT NULL`:
     - If `user.disabledReason = 'anonymized'` or `user.email` ends with `@anonymized.invalid`: **terminal skip** — never grant, audit `PACKAGE_PRESALE_SKIPPED` (`reason = 'ANONYMIZED'`), return.
     - Otherwise (merely frozen): **temporary skip** — do not grant while frozen, audit `PACKAGE_PRESALE_SKIPPED` (`reason = 'DISABLED'`), leave item `PENDING` (`fulfilledAt = NULL`) so if unfrozen before `purchase.endsAt`, cron fulfills it.
   - Note on `anonymizeStudent` concurrency: `anonymizeStudent` sets `User.disabledAt` in Step 1 before revoking subscriptions (`revokedReason = 'account_anonymized'`) and setting `disabledReason = 'anonymized'`. Because fulfillment re-reads `User.disabledAt` under lock before inserting `Subscription`, and `Subscription @@unique([packagePurchaseId, courseId])` prevents reviving any revoked subscription, an anonymized student can never be re-entitled.
2. If `item.courseId IS NULL`: `UPDATE PackagePurchaseItem SET courseId = :c, titleAr = :tAr, titleEn = :tEn WHERE purchaseId = :pid AND position = :pos AND courseId IS NULL` (CAS). 0 rows: re-read; if now bound to a **different** course than `c`, keep it (first writer wins).
3. Let `c' = item.courseId`. Re-validate `ELIGIBLE(c', item tuple)`; if not eligible (archived/drifted between steps), undo step 2 with `UPDATE PackagePurchaseItem SET courseId = NULL, titleAr = NULL, titleEn = NULL WHERE purchaseId = :pid AND position = :pos AND courseId = :c' AND fulfilledAt IS NULL` and return.
4. Find existing active subscription of the student to `c'` (`revokedAt IS NULL`, `startsAt <= now`): if one has `expiresAt IS NULL OR expiresAt >= purchase.endsAt`, **do not create** a subscription (AC-21: never shorten, no downgrade); go to step 6.
5. Otherwise insert `Subscription(id = deterministic sha256(purchaseId + ":" + c'), studentId, courseId = c', packagePurchaseId = purchaseId, startsAt = now, expiresAt = purchase.endsAt)` with `INSERT ... ON CONFLICT(packagePurchaseId, courseId) DO NOTHING`. Record whether a row was inserted (`created`). Existing shorter standalone subscriptions are left untouched; access is the union.
6. `UPDATE PackagePurchaseItem SET fulfilledAt = :now WHERE purchaseId = :pid AND position = :pos AND fulfilledAt IS NULL`.
7. **Notification (only if `created`):** upsert `NotificationEvent` (`eventKey = "pkgslot:" + purchaseId + ":" + position`, `type = SUBSCRIPTION_GRANTED`, `courseId = c'`, `customTitleAr/En`, `customBodyAr/En`) with one `NotificationAudience` row `(eventId, recipientId = studentId)` (section 1.6), then best-effort `materializeNotification` + `pushAndMarkDelivered`. If not `created` (already covered or already existed), emit no notification.
8. **Audit:** Per chunk of up to 25 items write one `AuditEvent` `PACKAGE_PRESALE_FULFILLED` (`actorUserId = "SYSTEM"`, `entityType = "Course"`, `entityId = c'`) with `{ courseId, itemKeys (<=25), studentIds (<=25, UUIDs only), createdCount, coveredCount }` via `auditBestEffort` (never swallowed; no PII).

At purchase time (7.3 step 6f) the same function runs with `c = item.courseId`, `startsAt = purchase.createdAt`.

Copy for `SUBSCRIPTION_GRANTED` package variant (`customTitleAr/En` & `customBodyAr/En`):
- Title AR: `تم فتح كورس ضمن باقتك` / EN: `Package course unlocked`
- Body AR: `تم فتح كورس «{titleAr}» ضمن باقتك. يمكنك البدء الآن حتى {endsAtCairo}.` / EN: `"{titleEn}" from your package is now unlocked. Start now - access ends {endsAtCairo}.`

### 8.4 Concurrency

- Two publishes of equal tuples concurrently: `RESOLVE` yields the same course for both; item CAS and `Subscription @@unique([packagePurchaseId, courseId])` make the second a no-op.
- A buyer purchasing a standalone course while fulfillment runs: both take `sub:{u}:{c}`; whichever runs second sees the first (step 4).
- Lock sets hold exactly one `sub:` key during fulfillment; wallets are never locked (no debit occurs), so fan-out cannot starve checkout.

### 8.5 Recovery

Cron (section 12) repairs every state a crash can leave:
- Complete-purchase items with `courseId IS NULL AND purchase.endsAt > now`: grouped by distinct tuple, `fulfillTuple`.
- Complete-purchase items with `courseId IS NOT NULL AND fulfilledAt IS NULL AND purchase.endsAt > now`: `fulfillItem(item, item.courseId)` (steps 1-8; `eventKey` prevents duplicate notifications).
- Incomplete purchases older than 15 minutes: section 7.3 step 7.

## 9. Student Surfaces (AC-23, AC-24)

**Mandatory ownership check (`APK-11`):** Every receipt, purchase-history, and My Learning query MUST filter by `purchase.studentId = session.userId` (never trusting a client-supplied student id). Requesting a `purchaseId` owned by another user returns `404 NOT_FOUND` (no IDOR / existence leak).

### 9.1 My Learning (`dashboard`)

Response gains `upcomingPackageSlots: [{ purchaseId, position, packageId, packageTitleAr, packageTitleEn, teachingMonth, subject{nameAr,nameEn}, teacher{nameAr,nameEn}, endsAt }]`: items of the caller's **complete** purchases (`purchase.studentId = session.userId`) with state `PENDING` (`fulfilledAt IS NULL` and `purchase.endsAt > now`), ordered by `endsAt ASC, teachingMonth ASC, position ASC`, capped at 60. Returned even when the student has 0 active subscriptions; the UI shows the section `كورسات قادمة ضمن باقاتك` / `Upcoming package courses` and never the "no courses" empty state while this list is non-empty.

### 9.2 Receipt (checkout result and purchase history)

Reads exclusively from `PackagePurchase` + `PackagePurchaseItem` where `purchase.studentId = session.userId` (never joins live `CoursePackage`). Always 3 items in `position` order. Per state: `FULFILLED` shows course title (`item.titleAr/En` snapshot), link, `Active until {endsAt}` (AR `نشط حتى {endsAt}`); `PENDING` shows month and `قريبًا` / `Coming soon` plus `ستُفتح تلقائيًا فور النشر حتى {endsAt}` / `Unlocks automatically when published, until {endsAt}`; `EXPIRED` shows `انتهت صلاحية الباقة` / `Package expired`, no link. `endsAt` is rendered in `Africa/Cairo`.

## 10. Errors (HTTP)

| Code | HTTP | When |
| :--- | :-- | :--- |
| `VALIDATION_ERROR` | 400 | field validation (`field` required in body) |
| `UNAUTHENTICATED` | 401 | no session |
| `FORBIDDEN` | 403 | wrong role, consent missing, account frozen/disabled |
| `NOT_FOUND` | 404 | package / course / purchase missing or not owned by caller |
| `INSUFFICIENT_FUNDS` | 402 | wallet < effective price |
| `OFFER_CHANGED` | 409 | stale `expectedVersion`, slot binding changed during lock |
| `OFFER_EXPIRED` | 409 | `endsAt <= now` for purchase or publish |
| `PACKAGE_UNAVAILABLE` | 409 | package not `PUBLISHED` / archived |
| `ALREADY_SUBSCRIBED` | 409 | 7.2 |
| `PACKAGE_SLOT_OVERRIDE_INVALID` | 409 | 3.4 (with `reason`) |
| `COUPON_INVALID` / `COUPON_WALLET_ONLY` / `COUPON_EXHAUSTED` / `COUPON_ALREADY_USED` | per existing mapping | AC-17 |
| `RATE_LIMITED` | 429 | purchase endpoint rate limit exceeded (7.3 step 1) |
| `LOCK_TIMEOUT` | 503 | `withEntityLocks` timeout; client may retry with same idempotency key |

Errors never include internal ids of unpublished courses except to `ADMIN`.

## 11. Audit (AC-30, `APK-10`, `APK-11`)

**Failure handling rule (mandatory):** Every audit write below MUST use `auditBestEffort` / `logAuditWriteFailure` (`server/src/modules/catalog/audit.ts`), which emits a structured error log (`audit_write_failed`) with `{ err, action, entityType, entityId }`. Silent swallowing (`.catch(() => undefined)`) is **forbidden**. Financial and fulfillment state on `PackagePurchase`/`PackagePurchaseItem` keeps all outcomes re-derivable even if an audit insert fails transiently.

**Metadata hygiene:** Payload carries only internal UUIDs, enums, changed field names, and counts. Never tokens, signed URLs, emails, phone numbers, national IDs, balances, coupon codes, or free text.

**Authorization:** Admin endpoints `ADMIN` only (`401`/`403`); student endpoints `STUDENT` only (`403` for `ADMIN`).

| Action | `actorUserId` | `entityType` | `entityId` | Allowlisted `metadata` |
| :--- | :--- | :--- | :--- | :--- |
| `PACKAGE_CREATED` | admin `userId` | `CoursePackage` | `packageId` | `{ grade, subjectId, teacherId, academicYear, term, months, pricePiastres, status }` |
| `PACKAGE_UPDATED` | admin `userId` | `CoursePackage` | `packageId` | `{ changedFields, version, existingPurchaseCount, beforeScope?, afterScope? }` |
| `PACKAGE_ARCHIVED` | admin `userId` | `CoursePackage` | `packageId` | `{ version }` |
| `PACKAGE_SLOT_OVERRIDE_SET` | admin `userId` | `PackageMember` | `{packageId}:{position}` | `{ teachingMonth, previousCourseId?, newCourseId }` |
| `PACKAGE_SLOT_OVERRIDE_CLEARED` | admin `userId` | `PackageMember` | `{packageId}:{position}` | `{ teachingMonth, previousCourseId? }` |
| `PACKAGE_SLOT_BOUND` | `SYSTEM` or admin `userId` | `PackageMember` | `{packageId}:{position}` | `{ trigger, teachingMonth, newCourseId }` |
| `PACKAGE_SLOT_REBOUND` | `SYSTEM` | `PackageMember` | `{packageId}:{position}` | `{ trigger, teachingMonth, previousCourseId, newCourseId, reason, newPackageVersion }` |
| `PACKAGE_SLOT_UNBOUND` | `SYSTEM` or admin `userId` | `PackageMember` | `{packageId}:{position}` | `{ trigger, teachingMonth, previousCourseId, reason }` |
| `PACKAGE_PURCHASED` | student `userId` | `PackagePurchase` | `purchaseId` | `{ packageId, version, pricePiastres, boundCount, pendingCount, couponApplied }` |
| `PACKAGE_PRESALE_FULFILLED` | `SYSTEM` | `Course` | `courseId` | `{ trigger, courseId, itemKeys, studentIds, createdCount, coveredCount }` (chunk `<= 25`) |
| `PACKAGE_PRESALE_SKIPPED` | `SYSTEM` | `PackagePurchaseItem` | `{purchaseId}:{position}` | `{ trigger, purchaseId, studentId, reason: 'EXPIRED' \| 'DISABLED' \| 'ANONYMIZED' }` |

## 12. Cron Reconciliation (`*/15 * * * *`) (PRD NFR 2, edge case 6.5)

A new step `reconcilePackages(budgetMs = 20000)` with three sweeps, each resuming from its `ReconcileState` cursor and wrapping around after reaching the end:
1. **Slot sweep:** non-archived packages in id order, pages of 20, under `package:{id}` verify the 3-slot invariant (alert/log error if slot count `!= 3`) and run `reconcileSlot` on every slot (catches missed hooks, lag, unarchived/drifted courses, and `onDelete: SetNull` rows with stale `MANUAL` mode).
2. **Fulfillment sweep:** the two fulfillment recovery queries of 8.5, with `LIMIT 25` pages and keyset cursor. Each item acquires one `sub:{studentId}:{courseId}` DO lock sequentially within the 20 s tick budget. Actual items-per-tick throughput is an **estimate to be measured in staging** (not guaranteed in advance); publish hooks handle the common case immediately, and the 15-minute cron drains any remainder until convergence.
3. **Incomplete-purchase sweep:** reconciles incomplete purchases older than 15 minutes per 7.3 step 7.

Lazy repair on dashboard read is intentionally **not** used (reads stay side-effect free).

## 13. Legacy Migration & Backfill (AC-29, PRD edge case 6.6; Tier 2 / Tier 3 Gate)

Forward-only D1 migration. **This migration is NOT purely additive:** making `courseId` nullable on `PackageMember` and `PackagePurchaseItem` requires changing their primary keys (`(packageId, courseId)` -> `(packageId, position)` and `(purchaseId, courseId)` -> `(purchaseId, position)`), which on SQLite/D1 requires a **table rebuild** of those two tables.

**Pre-flight report (read-only SQL, must produce zero blockers before applying):**
- Every existing `CoursePackage` has exactly 3 `PackageMember` rows.
- Every `PackageMember.courseId` references an existing `Course`, and all 3 members share `grade`, `subjectId`, `teacherId`.
- Every member `Course` has non-null `academicYear`, `term`, `teachingMonth`, and the 3 `teachingMonth` values within each package are distinct.
- Every legacy `PackagePurchaseItem.courseId` is reported if its `Course` row no longer exists (so backfill knows whether to fall back to existing `titleAr/En`/`subjectId`/`teacherId` snapshot columns).
- Report count of packages with differing `academicYear`/`term` (`mixedScope`).

**FK and Cascade Safety Analysis:**
- `CoursePackage` and `PackagePurchase` receive **additive `ALTER TABLE ADD COLUMN` statements only** (never rebuilt with `DROP TABLE`). This is mandatory because `Subscription.packagePurchaseId` has `onDelete: Cascade` referencing `PackagePurchase(id)` — rebuilding `PackagePurchase` would risk cascade-deleting active `Subscription` rows.
- `PackageMember` and `PackagePurchaseItem` are **leaf tables** (no other table holds a foreign key referencing them). Rebuilding them via `CREATE TABLE ..._new` -> `INSERT INTO ..._new SELECT ...` -> `DROP TABLE` -> `ALTER TABLE ... RENAME TO ...` -> recreate indexes triggers **zero** child cascades.
- `PackageMember.course` FK is recreated with **`onDelete: SetNull`** (replacing `onDelete: Cascade`).
- Rebuilds execute with `PRAGMA foreign_keys = OFF` per Prisma's SQLite rebuild pattern, followed by `PRAGMA foreign_key_check` verification before completion.

**Migration steps:**
1. Add additive nullable/default columns to `CoursePackage` (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `mixedScope`) and (under Option B) `PackagePurchase.completedAt`, plus create `ReconcileState`.
2. Backfill `CoursePackage` scope from its 3 existing `PackageMember` courses ordered by `teachingMonth ASC` (scope = `grade`, `subjectId`, `teacherId`, `academicYear`, `term` of position 1; `mixedScope = true` if members span different `academicYear`/`term`).
3. Rebuild `PackageMember` with PK `(packageId, position)`, nullable `courseId` (`onDelete: SetNull`), `teachingMonth`, `bindingMode`, `scopeException`, `legacy*` columns, `boundAt`, `UNIQUE(packageId, teachingMonth)`, partial unique index `UNIQUE(packageId, courseId) WHERE courseId IS NOT NULL`, and index `(courseId)`:
   - For `mixedScope = true` slots whose course tuple != package scope: `scopeException = true`, `bindingMode = 'MANUAL'`, and populate `legacy*` tuple columns.
   - For non-exception slots: `bindingMode = 'AUTO'` if `RESOLVE(T(slot))` equals current `courseId`, else `'MANUAL'` (preserves exact current course; no silent switch).
4. Rebuild `PackagePurchaseItem` with PK `(purchaseId, position)`, nullable `courseId`, nullable `titleAr`/`titleEn`, immutable tuple snapshot columns, `fulfilledAt = purchase.createdAt`, and fulfillment/recovery indexes. Copy tuple fields from each legacy item's `Course`. `PackagePurchase` (except `completedAt = createdAt` under Option B), `Wallet`, `WalletLedgerEntry`, and `Subscription` rows are **not** modified.
5. No `Subscription` rows are created or removed. Legacy slots whose course is not currently `PUBLISHED` are left bound by the migration; the first cron slot sweep applies 3.3 (affects new buyers only).

Mixed packages: while `mixedScope = true`, the editor shows a warning (`هذه الباقة تضم كورسات من أكثر من فصل/عام دراسي` / `This package spans more than one term or academic year`). A scope edit resets exception slots under 3.5 and clears `mixedScope`. Unchanged exception slots keep their pinned course (validated by 3.2 exception rule); non-scope edits (title, price, `endsAt`) are allowed.

**Rollback plan & rehearsal gate:**
- **Down-migration is NOT possible and the previous app release is NOT compatible** after the PK rebuild and nullable `courseId` change (especially once any row has `courseId IS NULL` or the first presale is recorded, as old code queries `packageId_courseId` / `purchaseId_courseId` and assumes non-null `courseId`).
- **Rollback = D1 restore from pre-migration backup / Time Travel only.**
- **Mandatory pre-production gate (Tier 2 / Tier 3):** take a fresh encrypted D1 backup and execute a verified backup + restore rehearsal in staging (per RISK-01 runbook) before Owner approves applying this migration to production.

## 14. Bilingual Copy and Accessibility (AC-28)

| Key | AR | EN |
| :--- | :--- | :--- |
| `slot.comingSoon` | قريبًا | Coming soon |
| `slot.available` | متاح الآن | Available now |
| `slot.expired` | انتهت صلاحية الباقة | Package expired |
| `dashboard.upcoming` | كورسات قادمة ضمن باقاتك | Upcoming package courses |
| `package.presaleDisclosure` | see section 6 | see section 6 |
| `warning.existingAccess` | تملك بالفعل: {courses}. لن يتغير اشتراكك الحالي. | You already own: {courses}. Your existing access will not change. |
| `error.alreadySubscribed` | لديك بالفعل كل كورسات هذه الباقة. | You already have every course in this package. |
| `error.offerChanged` | تغيّر عرض الباقة، راجع التفاصيل ثم أعد المحاولة. | This offer changed. Review the details and try again. |
| `error.offerExpired` | انتهى عرض الباقة. | This offer has ended. |
| `error.slotOverrideInvalid` | الكورس المختار لا يطابق هذا الشهر أو غير منشور. | The selected course does not match this month or is not published. |
| `admin.slotUnbound` | غير مرتبط | Not linked |
| `admin.slotAuto` / `admin.slotManual` | تلقائي / يدوي | Auto / Manual |

Months render with `Intl.DateTimeFormat(locale, {month:'long', year:'numeric'})`; deadlines with `timeZone: 'Africa/Cairo'`. Status badges carry text (not color alone), contrast >= 4.5:1 in light and dark themes, are focusable only when interactive, and slot lists use `<ol>` with `aria-label`; unbound slots use `aria-disabled="true"`. Missing translation keys fail the existing i18n test.

## 15. Edge Cases Summary

| Case | Behavior |
| :--- | :--- |
| 0 bound slots, price > 0 | Purchase allowed; wallet debited once; 0 subscriptions; 3 `PENDING` items |
| Course published after `purchase.endsAt` | No subscription; item `EXPIRED`; audited `PACKAGE_PRESALE_SKIPPED (EXPIRED)` |
| Student already holds `UNTIL_REMOVAL` access to the course | Item fulfilled, no new subscription, no notification |
| Two admins save package at once | CAS on `version`; loser gets `409 OFFER_CHANGED` |
| Two courses matching tuple published within same second | `RESOLVE` tie-break by `id` |
| Course re-published via working copy without metadata change | `AUTO`/`MANUAL` binding unchanged (still valid) |
| Bound course hard-deleted | `onCourseInvalidated` runs before delete; `onDelete: SetNull` preserves 3-slot invariant |
| Package archived with pending purchases | Purchases still fulfilled (item tuples are independent of package state) |
| Purchase concurrent with slot binding | `package:{id}` lock orders them; if purchase snapshots slot unbound before binding, fulfillment by tuple still covers the item |
| Buyer frozen (`disabledAt != null`, not anonymized) before fulfillment | Temporarily skipped (`PACKAGE_PRESALE_SKIPPED (DISABLED)`); stays `PENDING` until unfrozen or `endsAt` |
| Buyer anonymized (`disabledReason = 'anonymized'`) before fulfillment | Terminally skipped (`PACKAGE_PRESALE_SKIPPED (ANONYMIZED)`); never re-entitled |
| Hook crash / Worker timeout | Cron sweep converges; all writes idempotent |
| Admin override on a course that later drifts | Cleared by `reconcileSlot` per 3.3 |
| `endsAt` equals `now` exactly | Treated as expired (`<=`) everywhere |

## 16. Governance, Owner Decisions & Risk Control Mapping

- External touchpoints: none new. Internal: Mutex DO, `UserRealtimeDurableObject`, `caches.default`, wallet ledger, coupons, notification presentation (`presentation.ts`), cron.
- Verified schema facts (replacing prior assumptions): `User` uses `disabledAt`/`disabledReason` (no `anonymizedAt`/`deletedAt`); `PackagePurchase` has no `revokedAt`; `Subscription @@unique([packagePurchaseId, courseId])` already exists; `NotificationEvent` uses `eventKey @unique`, `courseId`, `customTitleAr/En`, `customBodyAr/En` + `NotificationAudience`. Remaining assumption: (A3) Admin cannot re-open an `ARCHIVED` package.

### 16.1 Owner Decisions Required (Departures from PRD / Risk Doc — Tier 2)

`role-pm` must escalate these 3 departures (plus the section 13 D1 table-rebuild migration & restore-only rollback gate) to the Owner before implementation:

1. **Departure (a) — Bound course archived: automatic rebind vs revert to unbound** (Spec 3.3 vs PRD AC-26 / edge case 6.2 & Risk v1.0):
   - **Option A (Recommended):** Deterministically rebind the live package slot via `RESOLVE(T(slot))` (if another eligible course exists, else unbound), bump `CoursePackage.version`, audit `PACKAGE_SLOT_REBOUND`, and never alter existing purchases/subscriptions. *Pros:* eliminates avoidable "coming soon" when a valid course exists; deterministic. *Cons:* new buyers may see a different course than earlier displayed (residual risk: Medium).
   - **Option B:** Revert slot to unbound (`COMING_SOON`) and require admin to relink manually. *Pros:* maximum predictability. *Cons:* avoidable "coming soon" gaps until admin intervenes.
2. **Departure (b) — Package edits after sales: allowed (snapshot-protected) vs blocked** (Spec 4.3 vs Risk v1.0 T6):
   - **Option A (Recommended):** Allow edits after sales; every edit bumps `version` and affects only future purchases because `PackagePurchase` and `PackagePurchaseItem` snapshots are immutable and never re-read from `CoursePackage`. Admin UI displays `existingPurchaseCount`; audit records before/after scope. *Pros:* admins can fix typos, prices, or future terms without cloning. *Cons:* unfulfilled legacy items can diverge from the live package (still fulfilled accurately from their snapshot; residual risk: Medium).
   - **Option B:** Block edits to tuple fields, months, or `endsAt` once any purchase exists (`409`), requiring "archive and recreate". *Pros:* eliminates admin confusion. *Cons:* operational friction for minor fixes.
3. **Departure (c) — Purchase completion state & refund compensation** (Spec 7.3 vs Risk v1.0 T1):
   - **Option A:** Keep `PackagePurchase` without a status column; derive "complete purchase" via a single shared predicate (`WalletLedgerEntry` debit exists or `pricePiastres = 0`, AND 3 items exist). *Pros:* no new column on `PackagePurchase`. *Cons:* heavier reads and Medium-High residual risk on half-written rows.
   - **Option B (Recommended — aligned with Risk v1.1 7.3):** Add additive nullable `completedAt DateTime?` on `PackagePurchase` (no table rebuild; backfilled to `createdAt` for legacy rows), set last via conditional update after debit and all 3 items succeed. Fulfillment, receipts, My Learning, and duplicate guard filter on `completedAt IS NOT NULL`. If debit succeeded but item creation failed, replay/cron completes item creation (and never deletes a debited purchase). *Pros:* clean, cheap reads and eliminates half-written purchase ambiguity while a D1 migration is already required for S-02. *Cons:* one additional additive column in the migration.

### 16.2 Risk-to-Spec Control Mapping (`APK-01..13`)

| Risk ID | Risk Summary | Spec Section(s) & Mandatory Control |
| :--- | :--- | :--- |
| `APK-01` | Partial purchase / double charge (T1) | 7.3 (pre-lock rate limit + idempotency short-circuit, deterministic IDs, conditional wallet debit, ordered writes, guarded compensation), 16.1(c) (`completedAt` / complete-purchase predicate), 12 (incomplete-purchase sweep) |
| `APK-02` | Duplicate presale bypass (T1) | 7.2 (cross-package tuple coverage guard `Owned OR CoveredByPurchase`), 7.3 step 4 (evaluated inside sorted entity lock) |
| `APK-03` | Unpublished/archived data leakage (T2) | 6 (single allowlisted `publicPackageView`/`publicSlotView` serializer, no raw joins, full `ELIGIBLE` read-time check including `revisionOwnerId`, `historical`, `archivedAt`, `deletionRequestedAt`, `status`), 6.1 (cache purge on bind/unbind/archive) |
| `APK-04` | Wrongful grants: expired/anonymized/frozen (T3) | 0 (C-7 verified `User.disabledAt`/`disabledReason`), 1.4 (`Subscription @@unique([packagePurchaseId, courseId])` never revives revoked rows), 8.2 & 8.3 step 1 (re-check `endsAt > now` and `User.disabledAt IS NULL` under lock; `PACKAGE_PRESALE_SKIPPED` audit) |
| `APK-05` | Wrong tuple / forged override (T3) | 2.1 (`ELIGIBLE` shared function), 2.2 (`RESOLVE` deterministic tie-break), 3.4 (server-side override validation + partial unique index), 3.5 (clear overrides on scope edit), 4.2 (pre-clear write order), 7.3 step 3 (purchase-time `VALID(slot)` check) |
| `APK-06` | Purchase/edit/publish races, lost fulfillment (T4) | 0 (C-1, C-3), 3.2 (CAS + version bump on rebind), 4.2 (CAS on `version`, safe write order), 7.3 step 2-3 (lock + retry on bind change), 8.4 & 8.5 (tuple-driven idempotent fulfillment + cron recovery) |
| `APK-07` | Lock deadlock / oversized lock set (T4) | 0 (C-3: sorted keys, bounded `<= 5` keys, max 1 `wallet:` key, never lock all buyers), 8.3 (single `sub:` lock per item) |
| `APK-08` | D1 100-bind & Worker-limit batch failure (T5) | 0 (C-2: `<= 80` params via `d1-chunk.ts`), 5 (hook budget 200 items, pages of 20), 7.3 step 1 (pre-lock rate limit + idempotency short-circuit), 8.2 (`LIMIT 25` keyset pagination), 12 (20 s cron budget + `ReconcileState` cursor) |
| `APK-09` | Bait-and-switch via post-purchase edits (T6) | 1.3 (immutable `PackagePurchaseItem` tuple snapshot, no UPDATE path on tuple), 4.3 (edits affect future purchases only, `existingPurchaseCount` shown), 8.1 & 9.2 (fulfillment & receipts never read live `CoursePackage`), 16.1(b) |
| `APK-10` | Missing/lossy audit of system grants (T7) | 0 (C-5 `SYSTEM` sentinel), 11 (`auditBestEffort` / `logAuditWriteFailure` -> `audit_write_failed`, never `.catch(() => undefined)`, complete action/entityType table including `PACKAGE_PRESALE_FULFILLED` with `studentIds` and `PACKAGE_PRESALE_SKIPPED`) |
| `APK-11` | PII in logs/snapshots / IDOR (T7) | 9 (mandatory `purchase.studentId = session.userId` ownership check returning `404` on mismatch), 11 (metadata allowlist: IDs/enums/counts only, zero PII), 1.3 (no extra student PII in snapshots) |
| `APK-12` | Presale disclosure & `endsAt` clarity | 6 (mandatory bilingual presale disclosure, `Africa/Cairo` deadline), 9.2 (receipt states), 14 (bilingual copy & WCAG contrast/`aria-disabled`) |
| `APK-13` | Production D1 migration & table rebuild risk | 1.2 & 1.3 (explicit PK rebuild & `onDelete: SetNull`), 13 (pre-flight SQL, `PackagePurchase` never rebuilt to protect `Subscription` cascade, restore-only rollback, mandatory staging backup+restore rehearsal gate) |

## 17. Traceability Matrix

| AC | Section(s) |
| :--- | :--- |
| AC-01 | 1.1, 1.2, 4.1, 4.2 |
| AC-02 | 4.1, 10 |
| AC-03 | 1.1, 1.2 (`onDelete: SetNull`), 2.1, 12 |
| AC-04 | 2, 3.2, 4.2 step 5, T1 |
| AC-05 | 6 (live join), 1.4 |
| AC-06 | 5 (T2, `onCoursePublished`), 3.2 |
| AC-07 | 5 (T3, T4), 8 |
| AC-08 | 2.1, 6 (`publicPackageView`/`publicSlotView`) |
| AC-09 | 2.2, 3.2 (stability) |
| AC-10 | 3.4 |
| AC-11 | 4.1, 4.2, 11 |
| AC-12 | 6 |
| AC-13 | 6 (slot rendering, disclosure), 14 |
| AC-14 | 6 (`savingsPiastres`) |
| AC-15 | 7.1 |
| AC-16 | 7.2, 7.3 step 4 |
| AC-17 | 7.1, 7.3 step 5 |
| AC-18 | 7.3, 1.3 |
| AC-19 | 5, 8.2, 8.3 |
| AC-20 | 8.3 step 1 |
| AC-21 | 8.3 step 4 |
| AC-22 | 8.3 step 7, 1.6, 9.1 |
| AC-23 | 9.1 |
| AC-24 | 1.3 (states), 9.2 |
| AC-25 | 4.3, 7.3 step 6, 8.1 |
| AC-26 | 1.2 (`onDelete: SetNull`), 3.3, T6, 16.1(a) |
| AC-27 | 3.3, T3, T5 |
| AC-28 | 6, 14 |
| AC-29 | 13 |
| AC-30 | 10, 11 |
