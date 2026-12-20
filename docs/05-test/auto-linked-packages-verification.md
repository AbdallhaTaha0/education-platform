---
owner: role-qa
status: approved
inputs:
  - docs/01-requirements/auto-linked-packages-prd.md
  - docs/03-architecture/auto-linked-packages-migration.md
  - docs/04-risk/auto-linked-packages-risk.md
  - docs/handoffs/review-packages-001.md
  - docs/handoffs/security-packages-001.md
version: 1.0
date: 2026-12-20
---

# QA Verification Report: Auto-Linked 3-Month Presale Packages (`T-019`)

- **Branch:** `feat/auto-linked-packages` (`projects/education-platform`)
- **Environment:** Windows, Node / npm / Vitest `4.1.11`, Vite `6.4.4`, Prisma `6.19.3`
- **Overall QA Verdict:** **`PASS`** (for Code Gate; **`APK-13` staging D1 backup/restore rehearsal and live browser E2E remain release-gated prior to Tier 3 production cutover**)
- **Source Files Modified by QA:** None (verification and report only; `STATUS.md` and `BACKLOG.md` untouched).

---

## 1. Verified Test Suites & Build Matrix

All commands were executed directly from `f:/Work/projects/education-platform/server` and `f:/Work/projects/education-platform/client` on `feat/auto-linked-packages`.

| Check | Command | Exit | Verified Result | Duration |
| :--- | :--- | :---: | :--- | :---: |
| Server Typecheck | `npm run typecheck` (`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json`) | `0` | Clean (`0` errors) | — |
| Server Build | `npm run build` (`prisma generate && tsc -p tsconfig.json`) | `0` | Prisma Client `v6.19.3` generated (`413ms`); `tsc` clean (`0` errors) | — |
| Server Unit Tests | `npm run test:unit` (`vitest run tests/unit`) | `0` | **`66/66` files passed, `906/906` tests passed** | `54.45s` |
| Server D1 Integration (all 5 active suites) | `npx vitest run tests/integration/cloudflare-d1-platform.test.ts tests/integration/password-recovery.test.ts tests/integration/coupon-d1.test.ts tests/integration/d1-hardening-integration.test.ts tests/integration/auto-linked-packages.test.ts` | `0` | **`5/5` files passed, `30/30` tests passed** | `68.37s` |
| Client Typecheck | `npm run typecheck` (`tsc -b`) | `0` | Clean (`0` errors) | — |
| Client Tests (full) | `npm test` (`patch-braces.test.mjs`, `patch-dashjs.test.mjs`, `vitest run`) | `0` | `patch-braces` **`8/8`**, `patch-dashjs` **`2/2`**, Vitest **`59/59` files (`491/491` tests) passed** | `7.07s` |
| Client Cloudflare Build (SPA + SSR) | `npm run build:cloudflare` (`patch-braces.mjs --verify && tsc -b && vite build && vite build --ssr src/seo/entry-server.tsx --outDir dist-ssr`) | `0` | SPA `280` modules (`14.58s`); SSR `283` modules (`12.02s`) | `26.60s` |

### 1.1 Per-File Breakdown of Active Server D1 Integration Suites

| Test File | Passed | Duration |
| :--- | :---: | :---: |
| `server/tests/integration/cloudflare-d1-platform.test.ts` | `7/7` | `18.06s` |
| `server/tests/integration/password-recovery.test.ts` | `4/4` | `17.66s` |
| `server/tests/integration/coupon-d1.test.ts` | `5/5` | `18.12s` |
| `server/tests/integration/auto-linked-packages.test.ts` | `8/8` | `5.18s` |
| `server/tests/integration/d1-hardening-integration.test.ts` | `6/6` | `3.53s` |

### 1.2 Key Feature Client Test Suites (inside `59/59` Vitest run)

| Test File | Passed | Duration |
| :--- | :---: | :---: |
| `client/src/features/academic/packages.test.ts` | `10/10` | `153ms` |
| `client/src/features/academic/model.test.ts` | `12/12` | `61ms` |
| `client/src/features/learning/pages/DashboardPage.test.ts` | `14/14` | `110ms` |

### 1.3 Execution Notes
- **Parallel-run race resolved:** An initial parallel invocation of `server` `test:unit` alongside `client` `build:cloudflare` failed transiently in `do-hardening.test.ts` and `worker-runtime.test.ts` because `vite build` briefly replaced `client/dist/index.html` while `server/src/worker.ts` imported it. Re-running `server` `test:unit` and all 5 D1 integration suites sequentially after the client build completed passed cleanly (`66/66`, `906/906`; `5/5`, `30/30`).
- **Not executed locally:** Legacy PostgreSQL/Docker integration suites under `server/tests/integration/` (including `m8-academic.test.ts`, which relies on the `createWalletWorld(true)` PG harness) were not run in this environment because active deployment and CI target Cloudflare D1 SQLite.
- **Note on `server/src/worker.ts` / `prisma` warning:** Prisma emits its standard informational warning about `driverAdapters` preview deprecation and D1 non-transactional adapter behavior during runtime tests; expected and unchanged.

---

## 2. Requirements Traceability Matrix (`AC-01`–`AC-30`)

Status legend:
- **PASS (Auto)** — covered by passing automated unit or D1 SQLite integration test executed in this run.
- **PARTIAL (Auto + Manual/Staging)** — core logic covered by automated tests; remaining surface (live browser E2E, RTL/dark-mode visual/a11y, PG harness, or staging D1 rehearsal) listed explicitly.

| AC | Summary | Level | Exact Test File / Case Evidence (or Manual/Staging Scope) | Status |
| :--- | :--- | :---: | :--- | :---: |
| **AC-01** | Create 3-month package (`DRAFT`/`PUBLISHED`) with `0..3` existing courses | `integration`, `unit` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages, blocks invalid overrides, and enforces strict allowlist on publicPackageView`; `client/src/features/academic/model.test.ts` -> `builds create payload with sorted months and zero existing courses`; `client/src/features/academic/packages.test.ts` -> `AdminPackagesPage allows creating a package even when 0 courses exist` | **PASS (Auto)** |
| **AC-02** | Reject invalid fields, duplicate months, bad `academicYear`/`teachingMonth`, bad Cairo `endsAt`, or expired publish | `unit`, `integration` | `client/src/features/academic/model.test.ts` -> `converts Cairo wall time with the seasonal offset regardless of browser timezone`, `rejects invalid dates or nonexistent Cairo times: %s`, `converts prices exactly without rounding or accepting exponent syntax`, `validates academicYear and teachingMonth formats strictly`; server validation verified via `packages.ts` (`savePackage`) & `server/tests/integration/m8-academic.test.ts` (PG harness not run locally) | **PARTIAL (Auto + PG harness)** |
| **AC-03** | Fixed 3 `MONTHLY_EXPLANATION` slots (`1..3`); `REVISION` excluded | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages, blocks invalid overrides, and enforces strict allowlist on publicPackageView` (asserts `p0.slots` length `3` and rejects `REVISION` with `NOT_MONTHLY`), `CR-05 / CR-06 / CR-08: in-place month shift keeps 3 slots...` | **PASS (Auto)** |
| **AC-04** | Auto-bind eligible `PUBLISHED` `MONTHLY_EXPLANATION` courses on package save; leave unmatched unbound | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages, blocks invalid overrides, and enforces strict allowlist on publicPackageView` (0-bound & 3-bound auto-linking), `auto-links deterministically (first-published wins)...` | **PASS (Auto)** |
| **AC-05** | Single source of truth (zero content duplication; canonical `Course` referenced directly) | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages...`, `handles full presale purchase -> dashboard -> publish -> unlock notification -> post-sale edit isolation -> duplicate guard` (links directly to canonical `Course.id` via `PackageMember.courseId`, no duplicated section/lesson/media rows) | **PASS (Auto)** |
| **AC-06** | Auto-bind unbound package slots when matching course transitions `READY -> PUBLISHED` | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase -> dashboard -> publish -> unlock notification -> post-sale edit isolation -> duplicate guard` (`requestTransition(prisma, adminId, nov.id, 'PUBLISHED')`) | **PASS (Auto)** |
| **AC-07** | Auto-bind & fulfill via `publishWorkingCopy` / `unarchiveCourse` | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `auto-links deterministically (first-published wins), handles MANUAL overrides, archive rebind, and SetNull hard delete` (exercises `unarchiveCourse`); `onCoursePublished` hook idempotency verified in `skips expired/anonymized terminally...`. Dedicated working-copy metadata-change publish case recommended for staging E2E. | **PARTIAL (Auto + Staging)** |
| **AC-08** | Unpublished (`DRAFT`/`PROCESSING`/`READY`) or working-copy courses never auto-link or leak | `integration`, `unit` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages, blocks invalid overrides, and enforces strict allowlist on publicPackageView` (`draftCourse` excluded & rejected with `NOT_PUBLISHED`, `pub0` omits `course`/`bindingMode`/`version`/`mixedScope`); `client/src/features/academic/model.test.ts` -> `falls back to legacy courses when slots are absent and never exposes unpublished course details` | **PASS (Auto)** |
| **AC-09** | Deterministic first-published-wins tie-break; later publishes never overwrite existing binding | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `auto-links deterministically (first-published wins), handles MANUAL overrides, archive rebind, and SetNull hard delete` (`first` beats `second`; unarchiving `first` does not reclaim slot from `second`) | **PASS (Auto)** |
| **AC-10** | Manual course override validation, pinning, and clearing back to `AUTO` | `integration`, `unit` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages, blocks invalid overrides...` (`NOT_PUBLISHED`, `NOT_MONTHLY`, `TUPLE_MISMATCH`), `auto-links deterministically...` (pin `second` -> `MANUAL`, clear -> `AUTO` picks `first`); `client/src/features/academic/model.test.ts` -> `emits explicit null when clearing a prior MANUAL pin on edit with unchanged scope` | **PASS (Auto)** |
| **AC-11** | `expectedVersion` optimistic concurrency (`409 OFFER_CHANGED`), archiving, and sanitized `AuditEvent` | `unit`, `integration` | `server/tests/unit/audit-domain-fixes.test.ts` -> `throws OFFER_CHANGED when savePackage updateMany sees a concurrent version bump`; `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (`PACKAGE_PRESALE_FULFILLED` audit with `SYSTEM` actor and UUID-only metadata, no `@`); `CR-02 / CR-03 / SEC-MIN-03` (no `DISABLED` audit spam) | **PASS (Auto)** |
| **AC-12** | Public package listing, `/package/:id`, and SSR pages list `0..3`-bound published packages as `available = true` | `integration`, `unit` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages...` (`pub0.available === true`, `pub0.presale === true`, `pub3.presale === false`); `client/src/features/academic/packages.test.ts` -> `PackageCards renders %i/3 bound slots and keeps CTA enabled for presale`, `PackagePage renders %i/3 bound slots without broken links or unpublished slugs`. Live SSR HTTP smoke check required on staging. | **PARTIAL (Auto + Staging)** |
| **AC-13** | AR RTL / EN LTR ready vs `قريبًا`/`Coming soon` badges, non-clickable unbound slots, presale disclosure | `unit` | `client/src/features/academic/packages.test.ts` -> `PackageCards renders %i/3 bound slots...`, `PackagePage renders %i/3 bound slots...` (checks `data-testid="package-presale-disclosure"`, `aria-disabled="true"`, no `/courses/undefined` or `/courses/null`). Live AR/EN browser visual check required on staging. | **PARTIAL (Auto + Manual)** |
| **AC-14** | Savings badge computed when 3/3 bound with positive savings; omitted otherwise | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `creates 0/1/2/3-bound packages...` (asserts `pub3.savingsPiastres === 15000` on 3-bound package). Visual confirmation of omitted badge on presale `< 3` slots covered in staging browser QA. | **PARTIAL (Auto + Manual)** |
| **AC-15** | Checkout review returns `EXISTING_ACCESS` warning when `1..2` bound slots already owned | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` covers `packageReview` returning `presale: true` with `1 AVAILABLE` + `2 COMING_SOON`. Full `1..2` owned `EXISTING_ACCESS` path exercised in `m8-academic.test.ts` (PG harness not run locally). | **PARTIAL (Auto + PG harness)** |
| **AC-16** | Duplicate purchase guard (`409 ALREADY_SUBSCRIBED`) when all 3 owned or covered by active presale; otherwise allowed | `unit`, `integration` | `server/tests/unit/money-hardening.test.ts` -> `purchasePackage` `409 ALREADY_SUBSCRIBED` check; `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (duplicate bundle blocked with `ALREADY_SUBSCRIBED`) | **PASS (Auto)** |
| **AC-17** | Global discount coupons apply to presale (`0..3` bound); invalid/wallet/exhausted/reused rejected; crash recovery preserves redemption | `integration` | `server/tests/integration/coupon-d1.test.ts` (`5/5`); `server/tests/integration/auto-linked-packages.test.ts` -> `skips expired/anonymized terminally...` (100% coupon crash completed with 3 items), `CR-05 / CR-06 / CR-08` (partial-discount coupon crash refuses missing `couponCode` and fresh purchase records exactly 1 `CouponRedemption`) | **PASS (Auto)** |
| **AC-18** | Atomic wallet debit, idempotency, `PackagePurchase` + 3 `PackagePurchaseItem` snapshots, immediate `0..3` `Subscription` rows | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (verifies `completedAt`, wallet debited once, 3 items `FULFILLED`/`PENDING`/`PENDING`, 1 `Subscription`), `CR-01 / CR-09(b) / SEC-MIN-02` (legacy mixedScope fulfills all 3 with `slug`, no `skipReason`), `skips expired/anonymized terminally...` (unpaid crash voided) | **PASS (Auto)** |
| **AC-19** | Auto-fulfillment creates `Subscription` idempotently on later publish while `endsAt > now` (plus cron recovery) | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (publishing `2027-11` fulfills slot 2), `skips expired/anonymized terminally...` (`reconcilePackages` fulfills unfrozen buyer), `CR-02 / CR-03 / SEC-MIN-03` (`26` frozen bound items do not starve Steps 2b/2c/3) | **PASS (Auto)** |
| **AC-20** | No `Subscription` granted when `purchase.endsAt <= now` | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `skips expired/anonymized terminally...` (`pExpired` terminally marked `skipReason = 'EXPIRED'`) | **PASS (Auto)** |
| **AC-21** | Existing standalone/longer/unlimited `Subscription` never shortened, revoked, or downgraded | `integration` | Covered by `fulfillItem` conditional insert and `Subscription @@unique([packagePurchaseId, courseId])` (`docs/handoffs/security-packages-001.md` `APK-04`). Dedicated standalone-longer-sub D1 test case not separately asserted in `auto-linked-packages.test.ts`; add/verify during staging QA. | **PARTIAL (Review + Staging)** |
| **AC-22** | Fulfillment writes durable `NotificationEvent` (`SUBSCRIPTION_GRANTED` w/ custom copy) and renders localized payload | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (verifies `pkgslot:${receipt.id}:2`, `type === 'SUBSCRIPTION_GRANTED'`, `presentNotification` returns `'Package course unlocked'` + `'Nov Unlocked'`). Live WebSocket DO push verified manually on staging. | **PARTIAL (Auto + Staging)** |
| **AC-23** | Student My Learning shows "Upcoming Package Courses" even when `active` & `expired` are empty; no IDOR | `integration`, `unit` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (`buyerDash.upcomingPackageSlots` has 2 months, `otherDash.upcomingPackageSlots` has 0); `client/src/features/learning/pages/DashboardPage.test.ts` -> `${lang} dashboard renders upcomingPackageSlots without empty state when active & expired are empty` (AR & EN) | **PASS (Auto)** |
| **AC-24** | Receipt renders all 3 slots distinguishing `FULFILLED` (clickable), `PENDING`, and `EXPIRED` (non-clickable) | `unit` | `client/src/features/academic/packages.test.ts` -> `PackageReceiptItems renders FULFILLED links and non-clickable PENDING/EXPIRED null-course items`; `client/src/features/academic/model.test.ts` -> `derives receipt item states accurately for fulfilled, pending, and expired slots` | **PASS (Auto)** |
| **AC-25** | Post-sale package edits bump `version` and affect only future buyers; existing snapshots isolated | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (edits live title, price `99000`, `term: 2`; buyer receipt keeps `'Presale Full'`, `45000`, and fulfills on original `term: 1`) | **PASS (Auto)** |
| **AC-26** | Course archive / deletion request removes broken link from live package; media-backed section deletion keeps course bound; hard delete `SetNull` keeps 3 slots | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `auto-links deterministically...` (`archiveCourse` rebinds slot to `second` and bumps version; `prisma.course.delete` keeps 3 slots with `courseId = null`), `CR-05 / CR-06 / CR-08` (media-backed `SECTION` deletion request leaves `c2` bound to live package) | **PASS (Auto)** |
| **AC-27** | Metadata drift on published bound course unbinds live package slot without touching existing buyers | `integration` | `server/tests/integration/auto-linked-packages.test.ts` -> `handles full presale purchase...` (`updateCourse` moves `oct` from `term: 1` to `term: 2`; asserts `dupPkg` slot 1 unbinds to `null`) | **PASS (Auto)** |
| **AC-28** | Bilingual AR (RTL) / EN (LTR) copy, localized months, Cairo time, and WCAG 2.1 AA | `unit`, `manual` | `client/src/features/academic/model.test.ts` -> `localizes YYYY-MM teaching months in Arabic and English`; `client/src/features/learning/pages/DashboardPage.test.ts` (AR & EN). Live keyboard navigation, contrast (light/dark), and RTL layout inspection require manual browser QA on staging. | **PARTIAL (Auto + Manual)** |
| **AC-29** | Forward-only `0012` migration backfills legacy rows, preserves `Subscription` parity, creates all 10 indexes | `integration`, `staging` | `server/tests/integration/auto-linked-packages.test.ts` -> `0012 migration preserves Subscription parity, backfills mixedScope/scopeException, and creates all 10 indexes` (`PRAGMA foreign_key_check` = 0, `Subscription` count = 1, `mixedScope`/`scopeException` accurate, all 10 indexes verified), `CR-01 / CR-09(b) / SEC-MIN-02`. **Production/staging D1 rehearsal (`APK-13`) pending.** | **PARTIAL (Auto + Staging Gate)** |
| **AC-30** | Strict 2-role RBAC (`ADMIN` vs `STUDENT`), CSRF/origin/rate-limit, and PII-free `AuditEvent`s | `unit`, `integration` | `server/tests/unit/security-route-surface.test.ts` (`392/392` tests pass); `server/tests/integration/auto-linked-packages.test.ts` (`PACKAGE_PRESALE_FULFILLED` UUID-only metadata, no `@`); `docs/handoffs/security-packages-001.md` (`APPROVED`, 0 Blocker/Major findings) | **PASS (Auto)** |

---

## 3. Residual Risks & Release QA Checklist

### 3.1 Residual Risks
1. **`APK-13` (High — Release Gate):** Forward-only D1 migration `0012_auto_linked_packages.sql` rebuilds leaf tables `PackageMember` and `PackagePurchaseItem` and is **not reversible in place**. Previous Worker code is incompatible once applied. Mitigation: mandatory 6-step staging D1 backup/restore rehearsal (bookmark + `PF-01`..`PF-07` + apply + `V-01`..`V-06` + Time Travel restore + re-apply) prior to requesting Tier 3 production approval.
2. **Legacy PostgreSQL harness (`m8-academic.test.ts`):** Not executed locally because CI/deployment target Cloudflare D1 SQLite. Changes to `m8-academic.test.ts` were typechecked via `tsc --noEmit -p tsconfig.tests.json` (`0` errors).
3. **Browser E2E & Accessibility (`AC-13`, `AC-14`, `AC-22`, `AC-28`):** Automated tests verify SSR markup via `renderToStaticMarkup`, not a live Chromium session. Visual RTL/LTR alignment, dark/light contrast, keyboard focus order, live `UserRealtimeDurableObject` notification push, and `caches.default` purge timing must be smoke-checked on staging.
4. **Pre-existing non-`T-019` security hygiene (`RISK-06`):** `docs/handoffs/security-packages-001.md` notes 6 historical `gitleaks` matches in legacy markdown reports under `reports-and-markdown-files/` (0 leaks in `feat/auto-linked-packages` files or current working tree).
5. **Tracked non-blocking minors:** See `docs/handoffs/review-packages-001.md` (`CR-01`..`CR-13` — core blockers/majors covered by new regression tests in `auto-linked-packages.test.ts`) and `docs/handoffs/security-packages-001.md` (`SEC-MIN-01`..`SEC-MIN-05`). Verify final Judge disposition in `docs/handoffs/` before merge.

### 3.2 Staging Pre-Cutover Checklist (Mandatory Before Tier 3 Production Deploy)
- [ ] **Staging D1 Snapshot & Bookmark:** Export staging D1 backup and record pre-migration `wrangler d1 time-travel info` bookmark.
- [ ] **Pre-Flight Anomaly Queries:** Run `PF-01` through `PF-07` (`docs/03-architecture/auto-linked-packages-migration.md` §4); confirm all blocker queries return `0` rows and record `PF-07` baseline counts.
- [ ] **Apply `0012` on Staging:** Run `wrangler d1 migrations apply <staging-db> --remote`.
- [ ] **Post-Migration Verification:** Run `V-01` through `V-06` (§5); confirm exact `Subscription` parity, `0` `PRAGMA foreign_key_check` rows, `0` backfill nulls, all `10` indexes present, and indexed `EXPLAIN QUERY PLAN`.
- [ ] **Time Travel Restore Rehearsal:** Restore staging D1 to pre-migration bookmark, verify `PF-07` + `PRAGMA foreign_key_check`, record restore duration (RTO), then re-apply `0012`.
- [ ] **Staging Live Browser E2E (AR RTL + EN LTR, Light + Dark):**
  - [ ] Admin creates & publishes a `0/3`-bound presale package; confirms no broken links and `قريبًا` / `Coming soon` badges.
  - [ ] Student views `/ar/package/:id` and `/en/package/:id` (SSR + SPA), verifies presale disclosure, Cairo `endsAt`, omitted savings badge, and buys via wallet (+ coupon).
  - [ ] Student verifies receipt slots (`FULFILLED`/`PENDING`/`EXPIRED`) and My Learning "Upcoming Package Courses" card when `0` active courses exist.
  - [ ] Admin publishes matching monthly course (`READY -> PUBLISHED`, plus working-copy metadata update); confirms student auto-unlock, live notification push, and `My Learning` update without duplicate `Subscription`.
  - [ ] Confirm standalone longer-duration `Subscription` is not shortened when a matching presale slot fulfills (`AC-21`).
  - [ ] Run keyboard-only navigation and contrast check on Admin package form, `/package/:id`, checkout, receipt, and My Learning.

### 3.3 Post-Deploy Production Smoke Checks (After Tier 3 Owner Approval & Cutover)
- [ ] Confirm `V-01`..`V-06` on production D1 immediately after `0012` apply and prior to reopening traffic.
- [ ] Load `/ar/courses`, `/en/courses`, one legacy published `/package/:id`, and `/sitemap.xml` -> HTTP `200`, valid SSR HTML, no `5xx`.
- [ ] Verify existing legacy `PackagePurchase` receipts render properly in Student Purchase History and Admin summaries/exports.
- [ ] Monitor Worker logs & telemetry for 24h: zero `audit_write_failed` spikes, zero unexpected `5xx` on `/wallet/package-purchases` or `/catalog/packages`, and clean `*/15` cron ticks (`reconcilePackages` idle probe returning fast when no work exists).
