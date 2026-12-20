---
owner: role-ba
status: review
inputs:
  - PROJECT.md
  - docs/01-requirements/product-brief.md
  - docs/03-architecture/system-overview.md
version: 1.0
date: 2026-12-20
---

# Product Requirements Document: Auto-Linked 3-Month Course Packages (`T-014`)

## 1. Business Objective

### 1.1 Problem Statement
Today in FAYQ (`fayqedu.com`), creating a 3-course monthly package (`CoursePackage`) requires all 3 underlying `MONTHLY_EXPLANATION` `Course` records (sharing the same grade, subject, and teacher) to already exist in the database and be selected manually by course ID. This forces admins to either delay launching seasonal/term packages until every monthly course is created or create placeholder/dummy courses upfront, introducing operational friction and risking inconsistent catalog state.

### 1.2 Goal
Allow `ADMIN` users to create, configure, and optionally publish a 3-month package upfront using academic metadata slots—even when 0, 1, or 2 of its monthly courses have been created or published yet—so that:
1. Each slot automatically links to its matching published individual `MONTHLY_EXPLANATION` course with **zero content duplication** (individual `Course` records remain the single source of truth).
2. `STUDENT` users can presale-purchase published packages with upcoming ("Coming soon" / `قريبًا`) slots, immediately unlock already-published courses, and automatically receive active subscriptions to remaining slots the moment each matching course is published (bounded by the package's shared Cairo `endsAt` deadline).

### 1.3 Measurable Success Criteria
- **Zero-Blocker Package Creation:** Admins can create and publish a 3-month package in < 2 minutes with 0, 1, 2, or 3 existing courses, without creating dummy courses.
- **100% Automatic Linking & Fulfillment Accuracy:** 100% of matching individual `MONTHLY_EXPLANATION` courses auto-link to unbound package slots and auto-grant subscriptions to eligible active presale buyers within the same publish transaction/reconciliation cycle, with 0 duplicate subscriptions and 0 grants extending past `purchase.endsAt`.
- **Zero Content Duplication:** 0 duplicated video, section, lesson, material, or assessment records are created for packages.
- **Zero Regression on Live Data:** 100% of existing production `CoursePackage`, `PackageMember`, `PackagePurchase`, `PackagePurchaseItem`, and `Subscription` records remain readable and intact after migration.

### 1.4 Confirmed Product Decisions (Owner Intake, `2026-12-20`)
| # | Topic | Confirmed Decision |
| :--- | :--- | :--- |
| D-1 | **Slot Definition & Auto-Linking** | Admin defines Package `grade`, `subject`, `teacher`, `academicYear`, `term`, plus 3 target `teachingMonth` values (`YYYY-MM`, e.g., `2026-10`, `2026-11`, `2026-12`). Any slot with a matching `PUBLISHED` `MONTHLY_EXPLANATION` course links automatically on save; unready months display as upcoming (`قريبًا` / `Coming soon`) and auto-link when a matching individual course is published. |
| D-2 | **Package Size & Course Kind** | Fixed **3** monthly (`MONTHLY_EXPLANATION`) courses per package. |
| D-3 | **Presale & Entitlement Provisioning** | Presale is allowed (0, 1, 2, or 3 published slots). Buyers immediately get active access to published slots, see upcoming slots clearly as `قريبًا` / `Coming soon` on the package page, purchase receipt, and My Learning dashboard, and automatically receive active subscriptions when remaining slots publish—all expiring on the package's shared `endsAt` Cairo deadline (never extending past `endsAt`; if published on/after `endsAt`, no active access is granted). |
| D-4 | **Duplicate Match Rule & Override** | When multiple published `MONTHLY_EXPLANATION` courses match `(grade, subject, teacher, academicYear, term, teachingMonth)`, auto-bind to the **first** matching published course and keep that link stable, with an optional manual Admin course override if ever needed. |

---

## 2. Target Personas

| Persona | Role / Auth State | Primary Jobs-to-Be-Done |
| :--- | :--- | :--- |
| **Platform Admin** | `ADMIN` (authenticated) | Plan and launch 3-month subject packages before all monthly courses are recorded/published; monitor which slots are linked vs upcoming; resolve rare duplicate matches via manual override; archive or revise offers without breaking prior buyers. |
| **Student Buyer** | `STUDENT` (authenticated) | Discover discounted 3-month packages; clearly understand which months are ready now vs coming soon; purchase with EGP wallet (and optional coupon); immediately study available courses; see upcoming package slots in My Learning; get notified and auto-unlocked when new months publish. |
| **Catalog Visitor** | Anonymous (unauthenticated, SSR + SPA) | Browse localized (`/ar` RTL, `/en` LTR) package offers, inspect included months and published course outlines, and decide whether to sign up and fund a wallet. |

*Note: FAYQ maintains a strict 2-role model (`STUDENT`, `ADMIN`). `Teacher` remains a bilingual attribution entity without login.*

---

## 3. Scope Boundaries

### 3.1 In Scope
- Academic metadata slot model on `CoursePackage`: `grade`, `subject`, `teacher`, `academicYear`, `term`, and 3 ordered, distinct `teachingMonth` slots (`position` `1`, `2`, `3`) targeting `MONTHLY_EXPLANATION` courses.
- Admin UI & API updates to create, edit, publish, archive, inspect slot-link status, and optionally apply/clear a manual course override per slot.
- Automatic slot binding on package create/edit and on individual course publish (direct `READY -> PUBLISHED`, working-copy revision publish `publishWorkingCopy`, and unarchive-to-`PUBLISHED`).
- Deterministic duplicate-match stability (first published matching course wins and stays pinned).
- Zero content duplication (packages reference canonical `Course` rows).
- Public catalog, SSR/SEO package pages, and checkout review supporting 0, 1, 2, or 3 bound slots with bilingual `قريبًا` / `Coming soon` UX.
- Presale purchase flow: wallet debit, idempotency, `expectedVersion` optimistic concurrency, partial/full existing-ownership handling, package-eligible discount coupons, snapshotted `PackagePurchase` + 3 snapshotted slot obligations, and immediate subscription grants for already-published slots.
- Automatic entitlement fulfillment (`Subscription` creation bounded by `purchase.endsAt`) and student notification when a previously unbound slot binds to a published course before `purchase.endsAt`.
- Student **My Learning** dashboard and purchase receipt visibility for pending/fulfilled/expired presale slots.
- Edge-case handling for post-purchase package edits, post-binding course archival/deletion-request/metadata drift, expired deadlines, bilingual AR/EN copy, and backward-compatible migration of existing production packages and purchases.

### 3.2 Out of Scope
- Variable-size packages (anything other than 3 courses) or non-monthly course kinds (e.g., `REVISION` packages).
- Cross-grade, cross-subject, cross-teacher, cross-year, or cross-term packages.
- Automated refunds, partial pro-rated refunds, or wallet credit reversals if a presale course is delayed past `endsAt` or archived (wallet ledger remains append-only per platform baseline).
- Separate Teacher self-service package management or automated payment gateways/installments.
- Pre-publishing/previewing unpublished draft course metadata or videos to students before the course is `PUBLISHED`.
- Changing existing standalone course purchase, coupon types, or subscription access modes (`DURATION`, `TERM_END`, `YEAR_END`, `UNTIL_REMOVAL`).

---

## 4. User Stories & Acceptance Criteria

### US-001 — Admin Creates a 3-Month Package Using Academic Metadata Slots
**As an** `ADMIN`, **I want** to create a 3-month package by selecting its grade, subject, teacher, academic year, term, and 3 target teaching months—even when some or all courses do not exist yet—**so that** I can prepare and launch packages without waiting for courses or creating dummy records.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-01:** Given an authenticated `ADMIN` on Admin Packages, when they submit a new package (`DRAFT` or `PUBLISHED`) with valid `titleAr` (1–300 chars), `titleEn` (1–300 chars), `descriptionAr` (1–5000 chars), `descriptionEn` (1–5000 chars), `pricePiastres` (valid positive integer price per platform rules), valid `Africa/Cairo` `endsAt` (strictly in the future when `status = PUBLISHED`), `grade` (`FIRST_SECONDARY` or `SECOND_SECONDARY`), active `subjectId`, active `teacherId`, `academicYear` (`YYYY/YYYY` consecutive years), `term` (`1` or `2`), and 3 distinct `teachingMonth` values (`YYYY-MM`, ordered positions `1..3`), then the package is created and persisted even when `0`, `1`, `2`, or `3` matching courses currently exist in the database.
- **AC-02:** Given an `ADMIN` submitting a package create or update request, when any required bilingual field is blank/too long, `subject` or `teacher` does not exist or is inactive, `grade`/`academicYear`/`term`/`teachingMonth` fails format validation, fewer or more than 3 months are supplied, two slots specify the same `teachingMonth`, `endsAt` is an invalid Cairo wall-time/DST gap, or `status = PUBLISHED` with `endsAt <= now`, then the server rejects the request with a deterministic `400 VALIDATION_ERROR` or `409` conflict (`OFFER_EXPIRED` / `PACKAGE_UNAVAILABLE`) identifying the offending field, and no partial package record is committed.
- **AC-03:** Given the fixed 3-course monthly rule (D-2), when a package is created or edited, then the package always represents exactly 3 `MONTHLY_EXPLANATION` slots (`position` `1`, `2`, `3`); `REVISION` courses are never eligible for auto-linking or manual override.

---

### US-002 — Automatic Binding on Package Save & Single Source of Truth
**As an** `ADMIN`, **I want** package slots to automatically attach to existing published monthly courses on save and read live course content directly, **so that** I never duplicate or re-upload course content.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-04:** Given an `ADMIN` creates or edits a package (and a slot has no manual course override), when the package is saved, then for each slot the system searches for a `PUBLISHED`, non-archived, non-historical, non-working-copy (`revisionOwnerId = null`), non-deletion-requested (`deletionRequestedAt = null`) `Course` with `courseKind = MONTHLY_EXPLANATION` matching `(grade, subjectId, teacherId, academicYear, term, teachingMonth)`—binding the slot automatically if a match exists, and leaving the slot unbound (`courseId = null`, upcoming state) if none exists.
- **AC-05:** Given a package slot is bound to a `Course`, when the individual `Course` is later updated and republished (e.g., new lessons, updated title, updated cover, new assessments/materials), then public package views, course links, and student learning screens reflect the canonical `Course` record directly with zero duplicated course/section/lesson/media rows and without requiring the admin to re-save the package.

---

### US-003 — Automatic Binding When an Individual Course Is Published
**As an** `ADMIN`, **I want** any matching unbound package slot to link automatically the moment I publish an individual monthly course, **so that** packages stay up to date without manual rework.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-06:** Given one or more non-archived (`DRAFT` or `PUBLISHED`) packages have an unbound slot for `(grade, subjectId, teacherId, academicYear, term, teachingMonth)` with no manual override, when an `ADMIN` transitions a matching `MONTHLY_EXPLANATION` course from `READY` to `PUBLISHED`, then every such unbound slot automatically binds to that course's canonical `id`.
- **AC-07:** Given a `PUBLISHED` course is edited via working-copy revision (`publishWorkingCopy`) such that its canonical academic metadata now matches an unbound slot (or an `ARCHIVED` matching course is restored via `unarchiveCourse` directly to `PUBLISHED`), when that transition completes, then the same automatic slot-binding and buyer-fulfillment logic runs identically to initial publication.
- **AC-08:** Given a matching `MONTHLY_EXPLANATION` course is in `DRAFT`, `PROCESSING`, or `READY` status—or is a working-copy draft (`revisionOwnerId != null`)—when packages are saved or viewed, then that unpublished course is never auto-linked to a package slot and its title/content/slug are never leaked to students or public visitors.

---

### US-004 — Duplicate Match Stability, Manual Override & Admin Lifecycle Management
**As an** `ADMIN`, **I want** deterministic linking when duplicate monthly courses exist and an optional manual course override, **so that** live packages never silently flip courses while still letting me fix exceptions.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-09:** Given multiple `PUBLISHED` `MONTHLY_EXPLANATION` courses match the same `(grade, subjectId, teacherId, academicYear, term, teachingMonth)`, when auto-linking resolves an unbound slot, then it deterministically binds to the first matching published course (ordered by earliest `firstPublicationAt ?? publishedAt ?? createdAt`, tie-broken by `id ASC`); once bound, publishing additional matching courses later MUST NOT overwrite or change the existing slot binding.
- **AC-10:** Given an `ADMIN` is creating or editing a package, when they optionally set a manual course override on a slot, then the system accepts only a `PUBLISHED`, non-archived, non-historical, non-working-copy, non-deletion-requested `MONTHLY_EXPLANATION` course whose `(grade, subjectId, teacherId, academicYear, term, teachingMonth)` matches that slot (rejecting mismatched or unpublished courses with `409`), marks the slot as manually pinned so auto-linking does not overwrite it, and allows clearing the override to return the slot to automatic resolution.
- **AC-11:** Given an `ADMIN` updates or archives an existing package, when they submit changes with `expectedVersion`, then stale versions are rejected with `409 OFFER_CHANGED`; archiving (`status = ARCHIVED`) succeeds even if slots are unbound or previously bound courses were archived/deleted; and every package create, update, archive, and manual override records a sanitized `AuditEvent`.

---

### US-005 — Public Catalog & Bilingual Package Page (Presale Transparency)
**As a** catalog visitor or `STUDENT`, **I want** to browse published packages and clearly see which monthly courses are ready now and which are coming soon, **so that** I can make an informed purchase decision.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-12:** Given a `PUBLISHED` package with `endsAt > now` and `0`, `1`, `2`, or `3` bound courses (with valid active subject/teacher metadata), when an anonymous visitor or `STUDENT` requests the public package list, `/package/:id`, or localized SSR pages (`/ar/package/:id`, `/en/package/:id`), then the package is listed and marked `available = true` with its grade, subject, teacher, academic year, term, price, Cairo `endsAt`, and all 3 ordered slots.
- **AC-13:** Given a package with at least 1 unbound slot is displayed on package cards or `/package/:id`, when rendered in Arabic (`ar`, RTL) or English (`en`, LTR), then:
  - Bound slots display the live course's localized title, localized `teachingMonth`, `"متاح الآن"` / `"Available now"` indicator, and a clickable link to the course page.
  - Unbound slots display the localized `teachingMonth` (e.g., `نوفمبر 2026` / `November 2026`), subject/teacher context, a prominent `"قريبًا"` / `"Coming soon"` badge, and are non-clickable (no broken course link).
  - The package page displays a clear presale disclosure explaining that already-published courses unlock immediately upon purchase and upcoming courses unlock automatically as soon as published, with all courses sharing the package `endsAt` access deadline.
- **AC-14:** Given the package detail page computes potential savings against individual standalone course prices, when fewer than 3 slots are currently bound to published courses with active plans (or the sum does not exceed `pricePiastres`), then the savings badge is cleanly omitted rather than displaying a misleading or negative amount.

---

### US-006 — Presale Checkout Review, Ownership Guards, Coupons & Atomic Purchase
**As a** `STUDENT`, **I want** to review and purchase a published package (even when some or all courses are coming soon) using my wallet and optional discount coupon, **so that** I lock in the bundle price and get immediate access to ready courses.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-15:** Given an authenticated `STUDENT` opens checkout review for a `PUBLISHED` package, when they already hold active non-revoked access (`revokedAt = null`, `startsAt <= now`, `expiresAt = null OR expiresAt > now`) to `1` or `2` currently bound slot courses (with at least 1 slot either unowned or still unbound), then review succeeds and returns an `EXISTING_ACCESS` warning listing the already-owned bound `courseId`s alongside the package's current `version`, `pricePiastres`, `endsAt`, and slot readiness summary.
- **AC-16:** Given an authenticated `STUDENT` attempts to purchase a package:
  - When all 3 slots are currently bound to published courses AND the student already holds active non-revoked access to all 3 courses, then purchase is rejected with `409 ALREADY_SUBSCRIBED` and no wallet debit occurs.
  - When the student already holds an active unexpired (`endsAt > now`) `PackagePurchase` for the same package whose snapshotted obligations already cover all remaining unowned/unbound slots (so purchasing again would grant zero new entitlements before `endsAt`), then purchase is rejected with `409 ALREADY_SUBSCRIBED` and no wallet debit occurs.
  - When at least 1 slot is unbound or not actively owned/covered, purchase is permitted and never shortens or revokes any existing standalone or prior subscription.
- **AC-17:** Given a `STUDENT` applies a coupon code during presale package preview or checkout, when the coupon is active, unexpired, globally applicable (`courseId = null`), non-`WALLET_CREDIT_PIASTRES`, within `maxRedemptions`, and not already redeemed by this student, then the discount applies identically whether `0`, `1`, `2`, or `3` slots are currently bound (`effectivePrice = max(0, pricePiastres - discountPiastres)`); invalid, course-scoped, wallet-voucher, exhausted, or already-used coupons are rejected with existing error codes (`COUPON_INVALID`, `COUPON_WALLET_ONLY`, `COUPON_EXHAUSTED`, `COUPON_ALREADY_USED`).
- **AC-18:** Given a valid `STUDENT` package purchase request with `packageId`, matching `expectedVersion`, unique `idempotencyKey`, and sufficient wallet balance (when `effectivePrice > 0`), when confirmed before `pkg.endsAt`:
  - Stale `expectedVersion` fails with `409 OFFER_CHANGED`; expired `endsAt <= now` fails with `409 OFFER_EXPIRED`; insufficient balance fails with `402 INSUFFICIENT_FUNDS`; idempotent replay returns the same `PackagePurchase` without double-debiting.
  - The student's wallet is debited `effectivePrice` once via append-only `DEBIT_PURCHASE` ledger entry.
  - A `PackagePurchase` snapshot and 3 ordered `PackagePurchaseItem` slot snapshots (storing `position`, `grade`, `subjectId`/names, `teacherId`/names, `academicYear`, `term`, `teachingMonth`, and `courseId` + course titles for any already-bound slot, or `courseId = null` for unbound slots) are persisted.
  - Active `Subscription` rows (`startsAt = purchase.createdAt`, `expiresAt = purchase.endsAt`, `packagePurchaseId = purchase.id`) are immediately created for every bound published slot (`0..3` rows).

---

### US-007 — Automatic Subscription Fulfillment & Notification Upon Later Course Publication
**As a** `STUDENT` who purchased a package with upcoming slots, **I want** to automatically receive active access and a notification as soon as each remaining monthly course is published (before my package deadline), **so that** I can start learning immediately without contacting support.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-19:** Given one or more existing `PackagePurchase` records have an unfulfilled snapshotted slot (`courseId = null`) matching `(grade, subjectId, teacherId, academicYear, term, teachingMonth)` and `purchase.endsAt > now`, when a matching `MONTHLY_EXPLANATION` course transitions to `PUBLISHED` (via direct publish, working-copy revision publish, or unarchive-to-`PUBLISHED`), then for every eligible purchase:
  - The snapshotted `PackagePurchaseItem` slot is bound to that canonical `courseId` and stamped with the course's bilingual titles and fulfillment timestamp.
  - An active `Subscription` (`studentId`, `courseId`, `packagePurchaseId = purchase.id`, `startsAt = now`, `expiresAt = purchase.endsAt`) is created idempotently (protected by unique `(packagePurchaseId, courseId)` so retries or cron reconciliation never create duplicates).
- **AC-20:** Given a `PackagePurchase` has an unfulfilled slot whose `purchase.endsAt <= now` when a matching course is finally published, then **no** `Subscription` is created for that expired purchase and `expiresAt` is never extended past `purchase.endsAt`.
- **AC-21:** Given a presale buyer acquired an active standalone or admin-granted `Subscription` to that same course before auto-fulfillment executes (e.g., an `UNTIL_REMOVAL` grant or a standalone subscription expiring later than `purchase.endsAt`), when auto-fulfillment runs, then the student's existing longer/unlimited subscription is never shortened, revoked, or downgraded; the slot is marked fulfilled cleanly without error.
- **AC-22:** Given a pending package slot is automatically fulfilled for a `STUDENT`, when the subscription is granted, then a durable `NotificationEvent` is recorded and pushed via `UserRealtimeDurableObject` (with HTTP fallback) notifying the student in their locale that their package course is now available, and the course immediately appears as active in **My Learning** and playable without manual refresh hacks.

---

### US-008 — Student My Learning Dashboard & Receipt Visibility for Upcoming Slots
**As a** `STUDENT`, **I want** to see my upcoming package courses in my purchase receipt and My Learning dashboard, **so that** I have confidence my purchase succeeded and know what is coming next.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-23:** Given an authenticated `STUDENT` has at least one active (`endsAt > now`) `PackagePurchase` containing `1`–`3` unfulfilled slots, when they open **My Learning** (`DashboardPage`), then an "Upcoming Package Courses" (`كورسات قادمة ضمن باقاتك`) section is visible alongside active subscriptions, displaying each pending slot's package title, localized `teachingMonth`, subject & teacher, `"قريبًا"` / `"Coming soon"` badge, and shared `endsAt` deadline—even when the student has `0` active courses yet (so they do not see a misleading "no courses" dead end).
- **AC-24:** Given a `STUDENT` views their post-checkout package receipt or historical package purchase details, when the receipt renders, then all 3 snapshotted slots appear in slot order (`1..3`), accurately distinguishing:
  - Fulfilled/active slots (course title, clickable link to course/learning page, active until `endsAt`),
  - Pending slots before `endsAt` (localized `teachingMonth`, `"قريبًا"` / `"Coming soon"` badge, note that access unlocks automatically upon publish until `endsAt`), and
  - Unfulfilled slots after `endsAt` (localized `teachingMonth`, `"انتهت صلاحية الباقة"` / `"Package expired"` indicator, no active access).

---

### US-009 — Snapshot Isolation When Admin Edits a Package After Purchases
**As an** `ADMIN` and **as a** `STUDENT`, **I want** post-purchase package edits to apply only to future buyers, **so that** existing buyers always receive the exact months and deadline they paid for.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-25:** Given a `CoursePackage` already has existing `PackagePurchase` records, when an `ADMIN` edits the package's `titleAr`/`titleEn`, `descriptionAr`/`descriptionEn`, `pricePiastres`, `endsAt`, academic metadata, target `teachingMonth`s, manual course overrides, or archives the package, then:
  - The package's `version` increments and the changes affect **only** subsequent purchases.
  - Existing `PackagePurchase` records retain their immutable snapshotted `pricePiastres`, `endsAt`, and 3 snapshotted slot obligations (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`, and any already-bound `courseId`).
  - Future course publications fulfill existing buyers strictly against their snapshotted `PackagePurchaseItem` slot obligations, not the edited live `CoursePackage` definition.

---

### US-010 — Post-Binding Course Archival, Deletion Request & Metadata Drift
**As a** platform operator, **I want** predictable, safe behavior if a bound course is archived, requested for deletion, or has its academic metadata changed later, **so that** new buyers never purchase broken links and existing entitlements remain consistent.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-26:** Given a course currently bound to a live `CoursePackage` slot is archived (`status = ARCHIVED`) or scheduled for permanent deletion (`deletionRequestedAt != null`), when that action completes:
  - The live `CoursePackage` slot no longer exposes the archived/deleting course as an active published course to public visitors or new buyers (an auto-linked slot reverts to unbound `"قريبًا"` / `"Coming soon"`—or binds to the next eligible matching published course only if explicitly specified in functional design—and any manual override pointing to the archived/deleting course is cleared/invalidated so new buyers cannot buy a broken link).
  - Existing buyers who already received a `Subscription` to that course remain governed by existing platform course archival/deletion policies (no automatic wallet refund).
- **AC-27:** Given a `PUBLISHED` course bound to a live `CoursePackage` slot has its academic metadata (`grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `teachingMonth`, or `courseKind`) changed via working-copy revision publish (`publishWorkingCopy`) so it no longer matches that slot's metadata, when the revision publishes, then existing fulfilled `PackagePurchase` subscriptions are unaffected, while the live `CoursePackage` slot unbinds from the now-mismatched course (and re-evaluates/reverts to upcoming) so package metadata integrity is never violated for new buyers.

---

### US-011 — Bilingual Copy (AR RTL / EN LTR) & Accessibility
**As a** bilingual Egyptian student or admin, **I want** clear, natural Arabic (RTL) and English (LTR) labels for all package slot states and accessible controls, **so that** the experience feels native in both languages.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-28:** Given any newly introduced or updated UI surface (Admin package editor/list, public package cards, SSR/SPA `/package/:id`, checkout review & receipt, My Learning dashboard upcoming section, and fulfillment notifications), when viewed in `ar` (RTL) or `en` (LTR), then:
  - Every label, badge (`قريبًا` / `Coming soon`), presale explanation, validation message, and error state renders in the active language with zero untranslated keys or broken RTL alignment.
  - `teachingMonth` values render as human-readable localized month + year strings (e.g., `أكتوبر 2026` / `October 2026`), and `endsAt` displays in `Africa/Cairo` time.
  - All interactive controls, status badges, and form errors meet WCAG 2.1 AA (keyboard navigable, logical focus movement, sufficient contrast in both dark and light themes, appropriate ARIA attributes).

---

### US-012 — Backward Compatibility, Authorization & Auditability
**As a** platform owner, **I want** existing production packages and purchases to continue working seamlessly with strict role security and audit trails, **so that** rollout causes zero disruption or security regressions.
- **Priority:** `Must`

**Acceptance Criteria:**
- **AC-29:** Given existing production rows in `CoursePackage`, `PackageMember`, `PackagePurchase`, `PackagePurchaseItem`, and `Subscription` created prior to this feature, when the forward-only D1 migration runs:
  - Every existing `CoursePackage` is backfilled with `(grade, subjectId, teacherId, academicYear, term)` and its 3 slots' `teachingMonth` values derived from its existing 3 `PackageMember` courses, preserving their exact current `courseId` bindings and slot positions (`1..3`).
  - Every existing `PackagePurchase` and its 3 `PackagePurchaseItem` rows continue to render cleanly in student receipts, admin summaries, student directory, and CSV exports with zero broken queries or missing data.
- **AC-30:** Given FAYQ's strict 2-role RBAC and audit policy:
  - Package create/edit/override/archive endpoints enforce `ADMIN` role (`401` unauthenticated, `403` for `STUDENT`); review/purchase/My Learning endpoints enforce `STUDENT` role (`403` for `ADMIN`) and existing legal-consent/account-freeze guards.
  - Every admin package mutation, manual override change, automatic slot link/unlink, and automated presale fulfillment writes a sanitized `AuditEvent` containing only platform IDs/enums/metadata (never credentials, tokens, signed URLs, or raw PII).

---

## 5. Non-Functional, Operational & Compliance Requirements

1. **D1 Non-Atomic Transaction Safety (Cloudflare Workers):** Because interactive `prisma.$transaction(fn)` does not roll back SQL on Cloudflare D1 (`docs/03-architecture/system-overview.md`), package save, purchase, auto-linking, and batch presale fulfillment MUST use `MutexDurableObject` locking, idempotent/CAS writes (`@@unique([packagePurchaseId, courseId])`, `expectedVersion`, `idempotencyKey`), and D1 parameter chunking (`<= 80` params per query via `d1-chunk.ts`).
2. **Scalable Fulfillment Fan-Out:** Publishing a monthly course could match hundreds of presale `PackagePurchase` buyers. Fulfillment must operate safely within Cloudflare Worker CPU/subrequest/D1-parameter budgets (chunked writes and/or durable reconciliation via the existing 15-minute cron sweep if a publish batch is interrupted mid-fanout) so no eligible buyer is ever permanently missed.
3. **Edge Cache Freshness:** Public catalog GETs (`30s` + `stale-while-revalidate=60`) and anonymous SSR HTML (`60s`) are cached in `caches.default`. Any cache invalidation or acceptable staleness window after a course auto-links to a package must be documented and verified by `role-architect`/`role-sa`.
4. **Timezone Correctness:** All package deadlines (`endsAt`) must enforce explicit `Africa/Cairo` wall-time validation (including DST transitions) matching existing `cairoDeadline` rules.
5. **Privacy & Financial Integrity (Flagged for `role-security-risk` & Tier 2 Review):**
   - No new PII fields are collected.
   - Presale involves taking real EGP wallet funds before all digital content is delivered; clear presale disclosure and `endsAt` visibility on `/package/:id`, checkout, and receipt are mandatory consumer-transparency controls.
   - Any production D1 schema migration or deployment requires **Tier 2 / Tier 3 Owner approval** per Company OS escalation policy.

---

## 6. Open Edge Cases & Design Questions for `role-sa` & `role-security-risk`

The following edge cases are intentionally flagged for formal specification in `docs/02-design/` (Functional Spec & Threat Model) before implementation:

1. **Academic Year vs. `teachingMonth` Boundary Validation:** Should `teachingMonth` values be validated strictly against the selected `academicYear` (e.g., `2026/2027` only allows `2026-07`..`2027-08`) or remain any valid `YYYY-MM` matching existing `academicPlacement` validation in `server/src/modules/catalog/academic.ts`?
2. **Fallback Re-Linking on Archive/Delete of Bound Course (`AC-26`):** If a bound course is archived or requested for deletion while a *second* matching published course exists for the same slot metadata, should the live package slot (a) revert to unbound `"قريبًا"` / `"Coming soon"` until admin intervention, or (b) auto-link to the next earliest matching published course? (Reverting to unbound vs auto-re-linking has predictability trade-offs under D-4.)
3. **Duplicate Presale Guard Granularity (`AC-16`):** Define the exact matching query for preventing a student from accidentally double-buying a package whose slots are still unbound (e.g., match by active `PackagePurchase` on the same `packageId` vs matching by active snapshotted `(grade, subjectId, teacherId, academicYear, term, teachingMonth)` across any package).
4. **Notification Type & Copy (`AC-22`):** Decide whether auto-fulfillment reuses existing `NotificationType.SUBSCRIPTION_GRANTED` (with package/slot context in metadata) or adds a new enum value (e.g., `PACKAGE_COURSE_UNLOCKED`), considering D1 enum/migration impact and client notification renderer compatibility.
5. **Interrupted Batch Fulfillment Recovery (`AC-19`):** If a course publish triggers fulfillment for 200+ presale buyers and the Worker times out or crashes mid-loop on D1, specify the durable reconciliation mechanism (e.g., idempotent sweep in the existing `*/15 * * * *` cron job or lazy repair on dashboard read) so 100% of eligible buyers are eventually fulfilled without duplicate notifications.
6. **Existing Production Data Anomaly Check (`AC-29`):** Before writing the forward-only D1 migration, confirm whether any existing production `CoursePackage` has 3 `PackageMember` rows that span different `academicYear` or `term` values (since current `lockedMembers()` enforced same `grade`, `subjectId`, `teacherId`, and non-null `academicYear`/`teachingMonth`, but did NOT explicitly enforce same `academicYear` or `term` across the 3 members!). If any legacy package spans two terms or academic years, specify the safe backfill/compatibility handling.
7. **Admin Package Edit When Bound Slot Has Override:** When an admin changes the package's `grade`, `subject`, `teacher`, `academicYear`, `term`, or a slot's `teachingMonth`, confirm that any existing manual override on affected slots is automatically cleared (or rejected until cleared) so an incompatible override can never survive an edit.
