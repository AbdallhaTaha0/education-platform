---
owner: role-security-risk
status: approved
inputs:
  - docs/04-risk/auto-linked-packages-risk.md
  - docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md
  - docs/03-architecture/auto-linked-packages-api.md
  - docs/03-architecture/auto-linked-packages-migration.md
version: 1.1
date: 2026-12-20
---

# Handoff: Design Gate Security Review (`T-016` — Auto-Linked Presale Packages)

- **From:** `role-security-risk`
- **To:** `role-pm` and `role-judge` (Design Gate)
- **Verdict:** **`APPROVED`**
- **Artifacts Reviewed:**
  - `docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md` (**v1.1** — re-audited after v1.0 rework)
  - `docs/03-architecture/auto-linked-packages-api.md` (v1.0)
  - `docs/03-architecture/auto-linked-packages-migration.md` (v1.0)
  - Baseline: `docs/04-risk/auto-linked-packages-risk.md` (v1.1)
- **Artifacts Produced:** `docs/handoffs/security-design-001.md` (v1.1)
- **Definition of Done Evidence:**
  - Secret scan: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/secret-scan.ps1 -TargetPath "projects/education-platform/docs"` -> **PASS** (`gitleaks` clean, 24 files scanned, 0 findings).
  - All v1.0 defects (`DEF-01`, `DEF-02`, `DEF-03`) verified resolved in `ADR-0002` v1.1.
  - All 13 controls (`APK-01`..`APK-13`) verified specified at Design Gate.
- **Open Risks / Assumptions:** `APK-01`, `APK-03`, `APK-04`, `APK-05`, `APK-06`, `APK-08`, `APK-09`, `APK-10` remain formally open until implementation and verification pass the Code and QA gates; `APK-13` remains **High** until the mandatory 6-step staging backup/restore rehearsal is executed and logged before Tier 3 production approval.

---

## 1. Defect Resolution Verification (v1.0 -> v1.1)

| ID | Severity | Resolution Verified in `ADR-0002` v1.1 | Status |
| :--- | :--- | :--- | :---: |
| **DEF-01** | **Major** | `ADR-0002` §2.2 steps 1–6 & §2.3 now acquire `['coupon:{code}?', 'package:{packageId}', 'user:{studentId}', 'wallet:{studentId}']` (max 4 keys) for steps 1–5, **release the outer lock after step 5 (`completedAt` stamped)**, and invoke `fulfillItem` per bound slot under `['sub:{studentId}:{courseId}', 'user:{studentId}']` (2 keys). Eliminates self-deadlock, prefix-order inversion, and the purchase-time `anonymizeStudent` TOCTOU (`M-01`). `cronReconcile` row in §2.3 unambiguously states `'cron:' < 'package:' < 'sub:' < 'user:' < 'wallet:'` and explicitly forbids acquiring `coupon:*` inside `cron:`. | **CLOSED** |
| **DEF-02** | **Minor** | `ADR-0002` §2.2 now specifies that the cron incomplete-purchase sweep checks **both** `WalletLedgerEntry` and `CouponRedemption`: completes the purchase if a debit exists OR (`pricePiastres === 0` and `CouponRedemption` exists), and otherwise cleans up any orphan `CouponRedemption` before deleting unpaid rows. | **CLOSED** |
| **DEF-03** | **Minor** | `ADR-0002` v1.1 adds §2.6 (complete Audit Event Catalog including `PACKAGE_PRESALE_FULFILLED` with bounded `studentIds`/`itemIds`, `PACKAGE_PRESALE_SKIPPED` with `reason: 'EXPIRED' \| 'DISABLED' \| 'ANONYMIZED'`, `PACKAGE_SLOT_REBOUND`, `PACKAGE_UPDATED`, `auditBestEffort`/`audit_write_failed`, and strict ID-only/no-PII allowlist), adds `PackagePurchaseItem.skipReason` in §2.1, and brings max lock set size to `<= 4` keys (`<= 5` ceiling in Risk §7.5 `APK-07`). | **CLOSED** |

**Informational note (non-blocking):** `auto-linked-packages-api.md` §5.2 (lines 293, 295) still mentions the superseded v1.0 lock summary (`sub:{u}:{c}` inside outer purchase lock / `ensureSubscription`). `ADR-0002` v1.1 §2.2–§2.3 is authoritative for lock acquisition; `role-architect` may sync that sentence in `auto-linked-packages-api.md` §5.2 for strict doc parity, and `role-backend` MUST follow `ADR-0002` v1.1.

---

## 2. Control-by-Control Audit (`APK-01`..`APK-13`)

| Control | Area | Status | Evidence & Notes |
| :--- | :--- | :---: | :--- |
| **APK-01** | Purchase completion (`completedAt`), idempotency, rate limit, write order | **PASS** | `ADR-0002` §2.2 adopts Option B (`PackagePurchase.completedAt`), strict crash-safe order (purchase -> 3 items -> conditional debit -> coupon -> `completedAt` -> release lock -> `fulfillItem`), handles 100%-coupon crash recovery, and `API` §5.2 enforces pre-lock fail-closed DO rate limit (`20 req/60s`) + pre-lock `(studentId, idempotencyKey)` fast-path. |
| **APK-02** | Cross-package duplicate-presale guard | **PASS** | `API` §5.1–§5.2 evaluates `Covered(s) = Owned(s) OR CoveredByPurchase(s)` (filtering `completedAt IS NOT NULL`) inside the purchase lock; returns `409 ALREADY_SUBSCRIBED`. |
| **APK-03** | Single allowlisted public serializer & SSR/SEO | **PASS** | `ADR-0002` §2.5 & `API` §2.1–§2.2, §4, §7 enforce single `publicPackageView`/`publicSlotView` across catalog API, review `slots[]`, `/ar\|en/package/:id`, `/ar\|en/courses`, and `/sitemap.xml`; forbids raw joins; re-checks full `ELIGIBLE` predicate at read time; omits `course` on `COMING_SOON`; restricts backward-compatible `courses[]` to `AVAILABLE` slots; omits `version` publicly; purges `caches.default` on mutations. |
| **APK-04** | Wrongful grant prevention & `M-01` lock alignment | **PASS** | Both purchase-time and deferred `fulfillItem` check `completedAt IS NOT NULL`, `endsAt > now`, `User.disabledAt IS NULL`, rely on `Subscription @@unique([packagePurchaseId, courseId])` (no revive of `revokedAt` rows), and lock `['sub:{studentId}:{courseId}', 'user:{studentId}']` (closing `M-01` across all grant paths). Outer purchase lock also holds `user:{studentId}`. |
| **APK-05** | Tuple validation, override validation, deterministic `RESOLVE` | **PASS** | `API` §3.2–§3.3 validates `ELIGIBLE(course, T(slot))` server-side (`409 PACKAGE_SLOT_OVERRIDE_INVALID`), clears incompatible overrides on tuple edit, bumps `version`, and audits `PACKAGE_SLOT_REBOUND` (`ADR-0002` §2.6–§2.7). |
| **APK-06** | Races, CAS, durable recovery | **PASS** | `expectedVersion` CAS (`409 OFFER_CHANGED`) on admin PATCH and student purchase; durable tuple-driven `*/15` cron reconciles any missed publish/purchase races and crash-partial bound items. |
| **APK-07** | Lock catalog consistency & deadlock freedom | **PASS** | Canonical prefix order (`coupon: < cron: < package: < packages: < sub: < user: < wallet:`), static max `<= 4` keys (`<= 2` in `fulfillItem`, `<= 3` nested in cron), no all-buyer lock, outer purchase lock released before `fulfillItem`, `coupon:*` forbidden inside `cron:`, `30s` TTL + `15s` wait (`503 LOCK_UNAVAILABLE`). |
| **APK-08** | D1 100-bind & Worker limits | **PASS** | `d1-chunk.ts <= 80` binds, inline publish capped at `200` items / `15s`, cron capped at `20s` with `ReconcileState` keyset cursors and `0` DO calls when idle (`EXISTS(...)` probe), pre-lock rate limiting. |
| **APK-09** | Post-purchase bait-and-switch prevention | **PASS** | `PackagePurchase` + `PackagePurchaseItem` store immutable snapshots; receipts (`API` §2.4), My Learning (`API` §6.1), and fulfillment never read live `CoursePackage`; `AdminPackageView` exposes `existingPurchaseCount`. |
| **APK-10** | Audit logging & failure telemetry | **PASS** | `ADR-0002` §2.6 & §5 mandate `auditBestEffort` / `logAuditWriteFailure` (`audit_write_failed` structured log, zero `.catch(() => undefined)`) and explicitly specify `PACKAGE_PURCHASED`, `PACKAGE_PRESALE_FULFILLED` (bounded `studentIds`, `itemIds`, `courseId`), `PACKAGE_PRESALE_SKIPPED` (`reason`), `PACKAGE_SLOT_REBOUND`, and `PACKAGE_UPDATED`. |
| **APK-11** | Ownership checks, RBAC/CSRF, no PII | **PASS** | Student receipts (`API` §5.3) and My Learning `upcomingPackageSlots` (`API` §6.1) strictly enforce `studentId = session.userId` + `Cache-Control: no-store`. Admin routes enforce `requireAuth`, `requireAdmin`, `requireOrigin`, `requireSessionCsrf`, and no HTTP fulfillment endpoint accepts `studentId`. `ADR-0002` §2.6 enforces strict ID-only / no-PII audit metadata allowlist; migration adds zero PII columns and preserves financial retention after anonymization. |
| **APK-12** | Presale disclosure & Cairo `endsAt` | **PASS** | `API` §2.2, §5.1 exposes `presale`, `endsAt` (Cairo-validated), `COMING_SOON` slots, and omits `savingsPiastres` unless all 3 slots are `AVAILABLE`. UI verification deferred to Code/QA gate. |
| **APK-13** | D1 migration safety & backup/restore rehearsal | **PASS (Design Gate)** | `CoursePackage` and `PackagePurchase` use additive `ALTER TABLE` only (**never rebuilt**, preserving `Subscription.packagePurchaseId ON DELETE CASCADE`). `PackageMember` and `PackagePurchaseItem` are leaf-table rebuilds with `PackageMember.course onDelete: SetNull`, partial unique & scan indexes, `PRAGMA foreign_key_check`, `PF-01`..`PF-07` pre-flight queries, `V-01`..`V-06` post-migration checks, honest restore-only rollback, and mandatory 6-step staging backup+restore rehearsal. Residual stays **High** until rehearsal evidence is logged. |

---

## 3. Confirmed Tier 2 & Tier 3 Escalation Triggers (Owner Authority)

All four Tier 2 triggers below MUST receive explicit Owner approval in `docs/status/decision-log.md` before implementation begins (and before any schema/migration files are edited):

1. **Unmitigated design-stage High risks (`APK-01`, `03`, `04`, `05`, `06`, `08`, `09`, `10`, `13`):** Formally open until implemented and verified at Code/QA/Release gates; `APK-13` remains **High** until staging backup/restore rehearsal completes.
2. **Wallet debit & Subscription entitlement flow changes:** Presale purchase (`completedAt`), conditional debit, coupon redemption, and deferred auto-fulfillment touch real-money financial and entitlement paths.
3. **Production D1 schema migration (`0012_auto_linked_packages.sql`):** Forward-only PK rebuild on `PackageMember` and `PackagePurchaseItem`, additive columns on `CoursePackage` and `PackagePurchase`, new `ReconcileState` table, and legacy backfill (`AC-29`).
4. **Three spec/risk departures (`ADR-0002` §2.7 / Risk v1.1 §7.1–§7.3):**
   - **7.1 Bound course archived:** Option A (deterministic rebind + `version` bump + `PACKAGE_SLOT_REBOUND` audit + cache purge, recommended) vs Option B (always revert to `COMING_SOON`).
   - **7.2 Post-sale package edits:** Option A (allow edits with immutable snapshots + `existingPurchaseCount` UI warning + audit, recommended) vs Option B (block tuple/month/`endsAt` edits with `409` after first sale).
   - **7.3 Purchase completion marker:** Option B (additive `PackagePurchase.completedAt`, **preferred by `role-security-risk`**, adopted in `ADR-0002` & Migration Plan, lowers `APK-01` residual to Low) vs Option A (no column, derived completeness predicate, residual Medium).

**Tier 3 (explicit session approval required later):** Applying `0012_auto_linked_packages.sql` to production D1, running production backfill, or deploying the incompatible Worker release (blocked until the 6-step staging backup+restore rehearsal for `APK-13` passes).

---

## 4. Sign-Off

`role-security-risk` **APPROVES** the Design Gate package (`ADR-0002` v1.1, `auto-linked-packages-api.md` v1.0, `auto-linked-packages-migration.md` v1.0) to proceed to `role-judge` Design Gate review and Tier 2 Owner approval.
