---
owner: role-qa
status: approved
inputs:
  - docs/03-architecture/auto-linked-packages-migration.md
  - docs/05-test/auto-linked-packages-verification.md
  - docs/handoffs/judge-packages-001.md
version: 1.0
date: 2026-12-20
---

# APK-13 Rehearsal & Live Browser E2E Report: Auto-Linked Course Packages

- **Date:** `2026-12-20`
- **Target Database (Read-Only):** `fayq-platform-db` (`3dab8ac6-cada-4dfe-ade2-d06fca2d4d38`)
- **Migration Tested:** `server/migrations/0012_auto_linked_packages.sql`
- **Rehearsal Mode:** Option 2 (read-only production snapshot exported outside repo -> local `node:sqlite` forward migration + verification + rollback + re-apply + immediate cleanup; live AR/EN browser E2E on clean local `wrangler dev` + local D1).
- **Production Mutations Made:** **None** (no remote D1 write, no `wrangler deploy`).
- **Verdict:** **`PASS`** — ready for **Tier 3** Owner production cutover approval.

---

## 1. Pre-Flight & Time Travel Bookmark (`APK-13` Steps 1–2)

- **Pre-Migration D1 Time Travel Bookmark:** `0000199c-00000000-00005147-5234bcd55886e90c9b328200e1069190`
- **Exported Snapshot Size:** `972,145` bytes (remote `size_after`: `1,724,416` bytes)
- **Local Restore Time (RTO Baseline):** `5,728 ms`
- **Pre-Migration `PRAGMA foreign_key_check`:** `0` rows
- **Remote & Local `PF-07` Parity:** Exact match.

| Query | Type | Result | Status |
| :--- | :--- | :--- | :--- |
| `PF-01` | Blocker (packages != 3 members) | `0` rows | PASS |
| `PF-02` | Blocker (missing course / null tuple) | `0` rows | PASS |
| `PF-03` | Blocker (grade/subject/teacher mismatch or dup month) | `0` rows | PASS |
| `PF-04` | Info (`mixedScope` legacy packages) | `0` rows | INFO |
| `PF-05` | Blocker (dup month in `PackagePurchaseItem`) | `0` rows | PASS |
| `PF-06` | Info (orphaned legacy `PackagePurchaseItem`) | `0` rows | INFO |

**`PF-07` Pre-Migration Baseline Row Counts (Zero PII):**

| Table | Remote D1 | Restored Snapshot |
| :--- | ---: | ---: |
| `CoursePackage` | `0` | `0` |
| `PackageMember` | `0` | `0` |
| `PackagePurchase` | `0` | `0` |
| `PackagePurchaseItem` | `0` | `0` |
| `Subscription` | `14` | `14` |

*(Production currently has `0` legacy package rows, eliminating legacy backfill data-shape risk.)*

---

## 2. Forward Migration & Verification (`APK-13` Steps 3–4)

- **Forward Apply Duration (`0012_auto_linked_packages.sql`):** `164 ms`
- **`V-01` Row Count Parity:** `CoursePackage: 0`, `PackageMember: 0`, `PackagePurchase: 0`, `PackagePurchaseItem: 0`, `Subscription: 14`, `ReconcileState: 0` — **EXACT MATCH**.
- **`V-02` 3-Slot Invariant Violations:** `0` rows.
- **`V-03` Backfill Completeness:** `0` bad rows across all 5 checks (`CoursePackage_null_scope`, `PackagePurchase_null_completedAt`, `PackageMember_null_month_or_mode`, `PackageMember_scopeException_inconsistent`, `PackagePurchaseItem_null_fulfilledAt`).
- **`V-04` `PRAGMA foreign_key_check`:** `0` rows.
- **`V-05` Index Presence:** **`10/10`** expected indexes present:
  - `CoursePackage.CoursePackage_scope_status_idx`
  - `PackageMember.PackageMember_courseId_idx`
  - `PackageMember.PackageMember_packageId_courseId_key`
  - `PackageMember.PackageMember_packageId_teachingMonth_key`
  - `PackageMember.PackageMember_teachingMonth_courseId_idx`
  - `PackagePurchase.PackagePurchase_incomplete_createdAt_idx`
  - `PackagePurchaseItem.PackagePurchaseItem_bound_unfulfilled_idx`
  - `PackagePurchaseItem.PackagePurchaseItem_fulfill_scan_idx`
  - `PackagePurchaseItem.PackagePurchaseItem_purchaseId_courseId_key`
  - `PackagePurchaseItem.PackagePurchaseItem_purchaseId_teachingMonth_key`
- **`V-06` `EXPLAIN QUERY PLAN` Spot-Checks (All Indexed `SEARCH`, Zero Full Table `SCAN`):**
  - Fulfillment scan: `SEARCH PackagePurchaseItem USING INDEX PackagePurchaseItem_fulfill_scan_idx (grade=? AND subjectId=? AND teacherId=? AND academicYear=? AND term=? AND teachingMonth=?)`
  - Member course lookup: `SEARCH PackageMember USING INDEX PackageMember_courseId_idx (courseId=?)`
  - Incomplete purchase scan: `SEARCH PackagePurchase USING INDEX PackagePurchase_incomplete_createdAt_idx (createdAt<?)`

---

## 3. Rollback, Re-Apply & Cleanup (`APK-13` Steps 5–6)

- **Rollback Restore Duration (fresh DB from snapshot):** `5,844 ms`
- **Rollback Parity:** `CoursePackage: 0`, `PackageMember: 0`, `PackagePurchase: 0`, `PackagePurchaseItem: 0`, `Subscription: 14`, `PRAGMA foreign_key_check`: `0` rows.
- **Re-Apply Duration (`0012_auto_linked_packages.sql`):** `169 ms` (`Subscription: 14`, `ReconcileState` table created, `PRAGMA foreign_key_check`: `0` rows).
- **Sensitive Data Cleanup:** `prod-backup.sql`, `rehearsal.db`, `rollback.db`, and `rehearse.cjs` deleted immediately after verification. Note: Wrangler's signed export URL expires automatically after 1 hour.

---

## 4. Live Browser E2E Verification (Clean Local `wrangler dev` + Local D1)

- **Local Migrations (`npm run cf:migrate:local`):** All `12/12` migrations (`0001..0012`) applied cleanly on local workerd D1 (`32` statements executed for `0012_auto_linked_packages.sql`).
- **Environment:** Clean synthetic seed only (Admin, Student with `1,000.00 EGP` balance, 1 Subject, 1 Teacher, 1 published `2026-10` monthly course; `2026-11` and `2026-12` uncreated). No production data used.
- **Verified Origin:** `http://127.0.0.1:8787` (temporary `.dev.vars` removed and daemon stopped immediately after test).

| Flow | Result | Observed Evidence |
| :--- | :--- | :--- |
| Admin create & publish 3-month package with 1 existing course (`#/admin/packages`) | **PASS** | `"إنشاء باقة"` enabled; `POST -> 201` (`6788b696-8ceb-4c86-9d2d-2aa5ab8ef029`); `2026-10` auto-linked (`AUTO`); `2026-11`/`2026-12` show `"قريبًا — ينتظر النشر"`. |
| Public catalog & detail — Arabic RTL (`/ar/courses`, `/ar/package/:id`) | **PASS** | `"حجز مسبق"` badge, `300.00 ج.م`, Cairo deadline, 1 live link (`/ar/courses/prog-oct-2026`), 2 non-clickable `"قريبًا — ستُفتح تلقائيًا فور النشر"` slots, presale disclosure, zero `/courses/null` links. |
| Public detail — English LTR (`/en/package/:id`) | **PASS** | 1 live link (`/en/courses/prog-oct-2026`), 2 non-clickable `"Coming soon — unlocks automatically on publish"` slots, presale disclosure, zero `/courses/null` links. |
| Student presale purchase & receipt (`/en/package/:id`) | **PASS** | `POST /api/wallet/package-purchases -> 201` (`435d5686-76cd-4e15-a404-e1f47245b8a7`); balance `1,000.00` -> `700.00 EGP`; receipt shows 1 active link + 2 non-clickable `"Coming soon"` items. |
| Purchase History (`#/purchases`) & Dashboard (`#/dashboard`) | **PASS** | `#/purchases` renders single package payment + 1 active / 2 `"Coming soon"` items; `#/dashboard` (`GET /api/learning/dashboard -> 200`) renders active October course AND `"Upcoming package courses (2)"` for Nov & Dec with shared Cairo `endsAt`. |
| Console & Network Health | **PASS** | `0` JS console errors; `0` 4xx/5xx on package/catalog/checkout/dashboard APIs. (Expected unauthenticated `GET /api/auth/me -> 401`; local unconfigured `GET /api/wallet/instructions -> 503` on `#/wallet`.) |

- **Host-Verified Final Screenshot:** `browser_evidence/184aa8f0-ffef-4e8c-a48a-3b4c6303621b/final_step_77.png` (Student `#/dashboard` showing active October course + 2 upcoming package slots).

---

## 5. Production Cutover Checklist (Pending Tier 3 Owner Approval)

1. Take fresh production D1 Time Travel bookmark + encrypted export (`wrangler d1 time-travel info fayq-platform-db`).
2. Confirm `PF-01`–`PF-07` remain clear.
3. Apply `0012_auto_linked_packages.sql` (`npx --prefix server wrangler d1 migrations apply fayq-platform-db --remote --config wrangler.toml`).
4. Run `V-01`–`V-06` against production D1 immediately (on any failure, restore to step 1 bookmark before deploying).
5. Deploy updated Worker bundle (`npx --prefix server wrangler deploy --config wrangler.toml`).
6. Smoke-check `GET /ar`, `GET /api/health/ready`, `GET /api/catalog/packages`, and monitor `audit_write_failed` / `5xx` logs.
