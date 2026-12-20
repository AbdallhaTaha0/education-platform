---
owner: role-judge
status: approved
inputs:
  - docs/01-requirements/auto-linked-packages-prd.md
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/04-risk/auto-linked-packages-risk.md
version: 1.1
date: 2026-12-20
---

# Judge Verdict: Requirements & Spec Gate (`T-014` / `T-015`)

- **Verdict:** `ACCEPTED`
- **Iteration:** `2` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files:** `docs/01-requirements/auto-linked-packages-prd.md` (v1.0), `docs/02-specs/auto-linked-packages-spec.md` (v1.1), `docs/04-risk/auto-linked-packages-risk.md` (v1.1)
- **Checks Executed:**
  - Re-read PRD v1.0, Spec v1.1, and Risk Assessment v1.1 in full and verified every Iteration 1 finding (`S-01`..`S-12`).
  - Spot-checked real codebase & schema against Spec v1.1 and Risk v1.1 claims: `server/prisma/schema.prisma` (`User.disabledAt`/`disabledReason`, `CoursePackage`, `PackageMember` PK & `onDelete: Cascade`, `PackagePurchase`, `PackagePurchaseItem` `titleAr`/`titleEn` & PK, `Subscription @@unique([packagePurchaseId, courseId])` & `onDelete: Cascade`, `CouponRedemption`, `WalletLedgerEntry`, `NotificationAudience`), `server/src/modules/notifications/presentation.ts` (`presentNotification` custom-copy branch on `ADMIN_ANNOUNCEMENT || RECHARGE_SUBMITTED`), and `server/src/modules/catalog/audit.ts` (`auditBestEffort` / `logAuditWriteFailure` emitting `audit_write_failed`).
  - Verified frontmatter validity on all 3 docs; verified UTF-8 without BOM (`BOM=False`) and LF line endings (`CRLF=False`) on all 3 docs.
  - Verified zero secrets or PII in all 3 docs; did not edit any audited doc.

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance (frontmatter, UTF-8 no BOM, LF, escalation tiers)
- [x] Zero unmitigated security, privacy, or operational risk without explicit Tier 2/Design gate controls & reconciliation
- [x] Zero defects, logic bugs, or unhandled edge cases (all Iteration 1 Majors resolved; 2 non-blocking Minors logged below)
- [x] Zero duplication (DRY) and cross-doc alignment between PRD, Spec v1.1, and Risk v1.1
- [x] Clean, minimal, maintainable docs
- [x] Acceptance criteria (`AC-01..AC-30`) and risk controls (`APK-01..13`) fully traceable and verified

## Iteration 1 Finding Verification (`S-01`..`S-12`)

| ID | Prior Severity | Status | Verification Evidence |
| :-- | :--- | :--- | :--- |
| S-01 | Major | **Resolved** | Spec 1.6 & 8.3 step 7 now use real `NotificationEvent` (`eventKey = "pkgslot:" + purchaseId + ":" + position`, `type = SUBSCRIPTION_GRANTED`, `courseId`, `customTitleAr/En`, `customBodyAr/En`) + `NotificationAudience`, and explicitly specify extending `presentNotification` in `server/src/modules/notifications/presentation.ts` (confirmed against live code). |
| S-02 | Major | **Resolved** | Spec 1.2, 1.3, and 13 explicitly declare the SQLite/D1 table rebuild for `PackageMember` and `PackagePurchaseItem` PK changes (`(packageId, position)` / `(purchaseId, position)`), note Prisma query migration, protect `PackagePurchase -> Subscription` (`onDelete: Cascade`) by keeping `PackagePurchase` additive-only, state rollback is D1 restore-only, and require a staging backup/restore rehearsal (Tier 2/3 gate). Aligned with Risk v1.1 `APK-13`. |
| S-03 | Major | **Resolved** | Spec 1.2, 3.2, 3.3, T6, 12, and 13 specify `onDelete: SetNull` on `PackageMember.courseId`, `onCourseInvalidated` before hard delete, and a 3-slot invariant check + stale `MANUAL` cleanup in the cron slot sweep. |
| S-04 | Major | **Resolved** | Spec C-7, 1.3, 8.2, 8.3 step 1, and Risk v1.1 section 7.4 replace all fabricated columns with verified `schema.prisma` / `profile.ts` fields (`User.disabledAt`, `disabledReason = 'anonymized'`, `@anonymized.invalid`, `CouponRedemption`, no `PackagePurchase.revokedAt`), with distinct skip rules for frozen vs anonymized buyers. |
| S-05 | Major | **Resolved** | Spec 4.2 step 2 pre-clears invalidated slot bindings before the `CoursePackage` CAS write in step 3; Spec 6 (`publicSlotView`) and 7.3 step 3 enforce full-tuple `VALID(slot)` checks so wrong-scope courses have zero exposure window. |
| S-06 | Major | **Resolved** | Spec 16.1 and Risk v1.1 section 7 (7.1, 7.2, 7.3, 7.6) explicitly surface and reconcile all three departures ((a) rebind-on-archive, (b) post-sale edits, (c) `completedAt` vs derived predicate) as Tier 2 Owner decisions with aligned recommendations and residual risk ratings. |
| S-07 | Major | **Resolved** | Spec 16.2 maps `APK-01..13` 1-to-1; Spec 6 mandates single `publicPackageView`/`publicSlotView` serializer with full `ELIGIBLE` predicate; Spec 7.3 step 1 adds pre-lock rate limit + idempotency short-circuit; Spec 9 adds `purchase.studentId = session.userId` ownership check (`404`); Spec 11 mandates `auditBestEffort` / `logAuditWriteFailure` (`audit_write_failed`, never `.catch(() => undefined)`), `PACKAGE_PRESALE_SKIPPED`, and `studentIds` in `PACKAGE_PRESALE_FULFILLED`. |
| S-08 | Minor | **Resolved** | Spec 1.4 and 16 acknowledge existing `Subscription @@unique([packagePurchaseId, courseId])` (`schema.prisma:742`); dead dedupe step removed from section 13 pre-flight while retaining legacy item `courseId` check. |
| S-09 | Minor | **Resolved** | Spec 1.3 uses real `titleAr`/`titleEn` names; Spec C-5 defines `SYSTEM` sentinel; Spec 11 defines `actorUserId`, `entityType`, `entityId`, and allowlisted `metadata` for every action. |
| S-10 | Minor | **Resolved** | Spec 1.2 and 3.5 define canonical slot identity by `teachingMonth` with explicit carry-over example (`[2026-10, 2026-11, 2026-12] -> [2026-11, 2026-12, 2027-01]`). |
| S-11 | Minor | **Resolved** | Orphan `### 10.4` removed; `docs/04-risk/auto-linked-packages-risk.md` added to Spec `inputs`. (Cosmetic `docs/02-design/` reference in untouched PRD v1.0 noted as Minor `M-02`.) |
| S-12 | Minor | **Resolved** | Spec 12 replaces the unfounded throughput claim with an estimate to be measured in staging. |

## Remaining Findings (Iteration 2)

| ID | Severity | File / Section | Observation | Recommended Follow-Up |
| :-- | :--- | :--- | :--- | :--- |
| M-01 | Minor | Spec 8.3 step 1 vs Risk 7.4 / 5 | Spec 8.3 locks `sub:{studentId}:{courseId}` only, whereas `anonymizeStudent` locks `user:{studentId}`; Risk 7.4 correctly notes that closing the TOCTOU window requires either including `user:{studentId}` in `fulfillItem`'s lock set (bounded at 2 keys) or re-checking `User.disabledAt` after `Subscription` insert. | Carry forward to `role-architect` Lock Catalog ADR at the Design Gate (already listed in Risk v1.1 section 5). |
| M-02 | Minor | PRD section 6 (line 246) | PRD v1.0 still references `docs/02-design/` instead of `docs/02-specs/`. | Non-blocking cosmetic typo; fix if PRD is ever revised. |

## Blocker / Major Summary (for `role-pm`)
- **Blockers:** 0
- **Majors:** 0
- **Minors:** 2 (`M-01`, `M-02`)

**Gate Decision:** **`ACCEPTED`**. `role-pm` may advance `T-014` / `T-015` to the Design / Architecture stage and present the consolidated **Tier 2 Owner Decision Request** covering:
1. Spec departures 16.1(a), 16.1(b), and 16.1(c) (Risk 7.1, 7.2, 7.3),
2. Production D1 PK-rebuild migration (`PackageMember`, `PackagePurchaseItem`) & restore-only rollback / staging rehearsal gate (`APK-13`), and
3. Visibility on design-stage High risks (`APK-01, 03, 04, 05, 06, 08, 09, 10, 13`) to be closed by Design/Code/Release gates.
