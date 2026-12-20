---
owner: role-pm
status: approved
inputs:
  - docs/status/decision-log.md
  - docs/05-test/apk-13-rehearsal-report.md
  - docs/05-test/auto-linked-packages-verification.md
  - docs/handoffs/judge-packages-001.md
version: 1.0
date: 2026-12-20
---

# Release Note: Auto-Linked Pre-Creation Course Packages (`2026-12-20`)

- **Authorization:** `D-008` (Tier 3 explicit Owner approval: `"Approve Option A Go production"`)
- **Source Commit Deployed:** `main @ 7cad002`
- **Production Worker Version ID:** `539a204e-a085-4cdf-ac92-a0721aa6decf`
- **Worker Startup Time:** `53 ms` (`13,036.22 KiB` / gzip `2,783.30 KiB`; `38` new/modified assets uploaded)
- **Live Triggers:** `fayqedu.com`, `www.fayqedu.com`, `*/15 * * * *`, `0 2 * * *`

## 1. D1 Migration (`0012_auto_linked_packages.sql`)

- **Database:** `fayq-platform-db` (`3dab8ac6-cada-4dfe-ade2-d06fca2d4d38`)
- **Pre-Cutover Time Travel Bookmark:** `0000199c-00000000-00005147-5234bcd55886e90c9b328200e1069190`
- **Execution:** `32` commands executed in `23.63 ms`
- **Post-Migration Verification (`V-01`–`V-06`):**
  - `V-01` parity: `CoursePackage: 0`, `PackageMember: 0`, `PackagePurchase: 0`, `PackagePurchaseItem: 0`, `Subscription: 14`, `ReconcileState: 0` (exact match with `PF-07`)
  - `V-02` 3-slot invariant violations: `0`
  - `V-04` `PRAGMA foreign_key_check`: `0` rows
  - `V-05` index presence: `10/10` indexes present
  - `V-06` `EXPLAIN QUERY PLAN`: all 3 queries use indexed `SEARCH` (`PackagePurchaseItem_fulfill_scan_idx` is a `COVERING INDEX`)

## 2. Live Production Smoke Checks

| Endpoint | HTTP Status | Evidence |
| :--- | :---: | :--- |
| `GET https://fayqedu.com/ar` | `200` | HTML `29,040` bytes |
| `GET https://fayqedu.com/en` | `200` | HTML `29,073` bytes |
| `GET https://fayqedu.com/api/health/ready` | `200` | `status: ready`, D1 `25 ms`, KV `51 ms` |
| `GET https://fayqedu.com/api/catalog/packages` | `200` | `{"data":{"packages":[]}}` |

## 3. Rollback Procedure (If Ever Required)

1. Restore D1 to pre-cutover bookmark:
   ```powershell
   npx --prefix server wrangler d1 time-travel restore fayq-platform-db --bookmark=0000199c-00000000-00005147-5234bcd55886e90c9b328200e1069190 --config wrangler.toml
   ```
2. Redeploy the previous Worker version (`6151fd63-855c-44ce-bdf4-a96ce80d78cd`) via Cloudflare Dashboard / `wrangler rollback`.
