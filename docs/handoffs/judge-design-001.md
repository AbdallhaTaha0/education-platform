---
owner: role-judge
status: approved
inputs:
  - docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md
  - docs/03-architecture/auto-linked-packages-api.md
  - docs/03-architecture/auto-linked-packages-migration.md
  - docs/handoffs/security-design-001.md
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/04-risk/auto-linked-packages-risk.md
version: 1.0
date: 2026-12-20
---

# Judge Verdict: Design Gate Audit (`T-016` — Auto-Linked 3-Month Presale Packages)

- **Verdict:** `ACCEPTED`
- **Iteration:** `1` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files:**
  - `docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md` (v1.1)
  - `docs/03-architecture/auto-linked-packages-api.md` (v1.0)
  - `docs/03-architecture/auto-linked-packages-migration.md` (v1.0)
  - `docs/handoffs/security-design-001.md` (v1.1 — `APPROVED`)
  - `docs/02-specs/auto-linked-packages-spec.md` (v1.1 — alignment spot-check)
  - `docs/04-risk/auto-linked-packages-risk.md` (v1.1 — alignment spot-check)
  - `server/prisma/schema.prisma` (read-only schema parity check for `Course`, `CoursePackage`, `PackageMember`, `PackagePurchase`, `PackagePurchaseItem`, `Subscription`)
- **Checks Executed:**
  - Secret scan: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/secret-scan.ps1 -TargetPath "projects/education-platform/docs"` -> **PASS** (`gitleaks` clean, 24 files checked, 0 findings).
  - Encoding & line endings check (PowerShell byte inspection across all 6 design/spec/risk/handoff files) -> **PASS** (`BOM=False`, `CRLF=False` on all 6 files).
  - Frontmatter validation (`owner`, `status`, `inputs`, `version`, `date`) across all Design Gate artifacts -> **PASS**.
  - SQLite/D1 migration DDL & column parity check against `server/prisma/schema.prisma` -> **PASS** (no explicit `BEGIN`/`COMMIT`, ISO-8601 UTC via `strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')`, `CoursePackage` and `PackagePurchase` additive-only with zero table rebuild, leaf-table rebuilds only on `PackageMember` and `PackagePurchaseItem`, `Subscription.courseId NOT NULL` preserved, `PRAGMA foreign_key_check` + `V-01`..`V-06` + `PF-01`..`PF-07` present).
  - Lock catalog deadlock-freedom & `M-01` verification -> **PASS** (strict prefix order `coupon: < cron: < package: < packages: < sub: < user: < wallet:`, max 4 keys `<= 5`, outer purchase lock released after `completedAt` stamp before `fulfillItem`, `fulfillItem` locks `['sub:{studentId}:{courseId}', 'user:{studentId}']`, `coupon:*` forbidden inside `cron:`).

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (all `APK-01`..`APK-13` controls specified; Design-stage High risks and `APK-13` rehearsal gate properly surfaced for Tier 2/3 Owner governance)
- [x] Zero defects, logic bugs, or unhandled edge cases (0 Blockers, 0 Majors)
- [x] Zero duplication (DRY — single `ELIGIBLE`/`VALID`/`RESOLVE` module, single `publicPackageView`/`publicSlotView` serializer, single `fulfillItem` grant path)
- [x] Clean, minimal, maintainable docs (no new paid services, no `Subscription` schema churn, no `PackagePurchase` rebuild)
- [x] Acceptance criteria, peer security sign-off (`security-design-001.md` v1.1 `APPROVED`), and frontmatter complete

## Findings

| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `docs/03-architecture/auto-linked-packages-api.md` §5.2 (lines 293, 295) | Execution summary still reflects the superseded `ADR-0002` v1.0 lock description (`sub:{u}:{c}` inside the outer purchase lock / `ensureSubscription`) rather than `ADR-0002` v1.1 §2.2–§2.3 (outer lock `['coupon:{code}?', 'package:{packageId}', 'user:{studentId}', 'wallet:{studentId}']` released after `completedAt` stamp, followed by per-slot `fulfillItem` under `['sub:{studentId}:{courseId}', 'user:{studentId}']`). | Sync lines 293 and 295 with `ADR-0002` v1.1 §2.2–§2.3 during or before implementation; `ADR-0002` v1.1 is authoritative for `role-backend`. |
| Minor | `docs/03-architecture/auto-linked-packages-migration.md` §2.5 & §3 (lines 171, 575–577) | `PackagePurchaseItem_fulfill_scan_idx` includes `"courseId"` as the leading key column even though the partial predicate already fixes `"courseId" IS NULL AND "skipReason" IS NULL`; adding `("purchaseId", "position")` at the tail of the tuple key would also eliminate any temp B-tree sort for `V-06`'s `ORDER BY "purchaseId" ASC, "position" ASC`. | Optional optimization when creating `server/migrations/0012_auto_linked_packages.sql`: index `("grade", "subjectId", "teacherId", "academicYear", "term", "teachingMonth", "purchaseId", "position") WHERE "courseId" IS NULL AND "skipReason" IS NULL`. |
| Minor | `docs/02-specs/auto-linked-packages-spec.md` §7.1 / §7.3 vs `docs/03-architecture/auto-linked-packages-api.md` §5.1 / §5.2 | Spec uses shorthand route labels (`POST /packages/:id/review`, `POST /packages/:id/purchase`), whereas the API contract binds the real monolith router paths (`GET /api/wallet/packages/:id/review`, `POST /api/wallet/package-purchases`). | Non-blocking; `auto-linked-packages-api.md` is authoritative for HTTP methods and routes. |

**Blocker count:** `0` | **Major count:** `0` | **Minor count:** `3`

## Mandatory Owner Governance Gate (For `role-pm` Tier 2 Decision Request)

Design Gate is **`ACCEPTED`**, but **no source code, Prisma schema edits, or migration files may be written** until `role-pm` presents a single 5-part Tier 2 Decision Request and logs explicit Owner approval in `docs/status/decision-log.md` covering:

1. **Architecture & production D1 schema migration (`ADR-0002` v1.1 + `0012_auto_linked_packages.sql`):** Additive columns on `CoursePackage` and `PackagePurchase` (no rebuild), forward-only leaf-table PK rebuilds on `PackageMember` (`courseId` nullable, `onDelete: SetNull`) and `PackagePurchaseItem` (`courseId`/`titleAr`/`titleEn` nullable, immutable tuple snapshot, `fulfilledAt`, `skipReason`), new `ReconcileState` table, and restore-only rollback.
2. **Wallet debit & Subscription entitlement flow changes:** Presale purchase with 0..3 bound slots, conditional wallet debit, coupon redemption crash-recovery, and bounded inline + `*/15` cron auto-fulfillment.
3. **Three spec/risk departures (`ADR-0002` §2.7, Spec §16.1, Risk v1.1 §7.1–§7.3):**
   - **Departure (a) — Bound course archived:** Option A (deterministic rebind + `version` bump + `PACKAGE_SLOT_REBOUND` audit + cache purge; recommended) vs Option B (always revert to `COMING_SOON`).
   - **Departure (b) — Post-sale package edits:** Option A (allow edits with immutable snapshots + `existingPurchaseCount` UI warning + audit; recommended) vs Option B (block tuple/month/`endsAt` edits with `409` after first sale).
   - **Departure (c) — Purchase completion marker:** Option B (additive `PackagePurchase.completedAt` column; recommended by `role-architect` and preferred by `role-security-risk`, lowers `APK-01` residual to Low) vs Option A (no column, derived completeness predicate, residual Medium).
4. **Design-stage High risks (`APK-01`, `03`, `04`, `05`, `06`, `08`, `09`, `10`, `13`):** Formally open until implemented and verified at Code/QA/Release gates; `APK-13` remains **High** until the mandatory 6-step staging backup + restore rehearsal (`auto-linked-packages-migration.md` §6.2) passes and is logged.

**Tier 3 (separate explicit session approval required later):** Applying `0012_auto_linked_packages.sql` to production D1, running production backfill, or deploying the non-backward-compatible Worker release (strictly gated on passing the staging backup/restore rehearsal first).
