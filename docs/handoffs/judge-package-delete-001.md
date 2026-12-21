---
owner: role-judge
status: approved
inputs:
  - docs/03-architecture/auto-linked-packages-api.md
  - docs/handoffs/judge-packages-001.md
version: 1.0
date: 2026-12-21
---

# Judge Verdict: `T-020` (Guarded Hard-Delete of 0-Purchase Packages)

- **Verdict:** **`ACCEPTED`**
- **Iteration:** `1` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files:**
  - `server/src/modules/catalog/packages.ts` (`deletePackage`)
  - `server/src/modules/catalog/routes/packages.ts` (`DELETE /catalog/packages/:id`)
  - `server/tests/integration/auto-linked-packages.test.ts`
  - `client/src/features/academic/api.ts` (`deleteSchoolPackage`)
  - `client/src/features/academic/AdminPackagesPage.tsx` (`removePackage`, Delete gating, `ConfirmDialog`, `PACKAGE_HAS_PURCHASES` notice)
  - `client/src/features/academic/packages.test.ts`
  - `docs/03-architecture/auto-linked-packages-api.md`
  - Cross-checked context: `server/src/modules/catalog/routes/guards.ts`, `server/src/modules/catalog/audit.ts`, `server/src/modules/catalog/packages-public.ts`, `server/src/modules/catalog/packages-hooks.ts`, `server/src/modules/wallet/purchase/packages.ts`, `server/src/modules/identity/rateLimit.ts`, `server/prisma/schema.prisma`, `client/src/components/ui/Dialog.tsx`.
  - Source files, `STATUS.md`, and `BACKLOG.md` untouched by `role-judge`.
- **Checks Executed Independently by `role-judge`:**
  - `git -C F:/Work/projects/education-platform status` & `diff` -> clean scope across the 7 listed files only.
  - `git -C F:/Work/projects/education-platform diff --check` -> **exit `0`** (zero conflict markers or trailing whitespace errors).
  - `server`: `npm run typecheck` -> **exit `0`**.
  - `client`: `npm run typecheck` -> **exit `0`**.
  - `server`: `npx vitest run tests/integration/auto-linked-packages.test.ts` -> **exit `0`**, **`1/1` file, `9/9` tests passed** (`4.55s`).
  - `client`: `npx vitest run src/features/academic/packages.test.ts` -> **exit `0`**, **`1/1` file, `11/11` tests passed** (`71ms`).
  - Secret scan (`gitleaks stdin` on full `T-020` git diff, `17.71 KB`) -> **exit `0`**, **`0` leaks found**.
  - Secret scan (`gitleaks dir` individually on all 7 modified files) -> **exit `0`**, **`0` leaks found**. (Note: full-repo `scripts/secret-scan.ps1` reported `10` dir / `6` git-history pre-existing hits outside these 7 files before cancellation; unrelated to `T-020`.)
  - Encoding check on modified files -> **all `BOM=false`** (existing CRLF checkout matches repo convention).
- **Caller-Reported Suite Evidence (not re-run in this judge pass):**
  - Server: `cloudflare-d1-platform` `7/7`, `d1-hardening-integration` `6/6`, `test:unit` `66/66` (`906/906`), `build` exit `0`, `wrangler deploy --dry-run` exit `0`.
  - Client: `npm test` `59/59`, `build:cloudflare` exit `0`.

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (`writeGuard` = `requireOrigin`, `requireAuth`, `requireAdmin`, `requireSessionCsrf` + `limit()` at `20/300s` on `'catalog-create'`; `assertUuid`; zero PII in `PACKAGE_DELETED` audit metadata `{ status, version }`; `0` secret leaks in `T-020` diff and modified files)
- [x] Zero defects, logic bugs, or unhandled edge cases (`package:{id}` serializes with `purchasePackage`, `savePackage`, and `reconcileSlot`; `signal.aborted` -> `503 LOCK_UNAVAILABLE`; purchase guard counts ALL `PackagePurchase` rows including `completedAt: null` -> `409 PACKAGE_HAS_PURCHASES`; missing UUID -> `404 NOT_FOUND`; `PackageMember` cascades via `onDelete: Cascade`; `PackagePurchase` has no FK to `CoursePackage`; `auditBestEffort` + `purgePackageEdgeCaches([id])` called post-delete; client hides Delete when `existingPurchaseCount > 0`, confirms via bilingual `ConfirmDialog`, resets form when deleting currently edited package, guards `onCancel` while `busy`, and renders bilingual `PACKAGE_HAS_PURCHASES` notice)
- [x] Zero duplication (DRY — reuses `assertUuid`, `withEntityLocks`, `auditBestEffort`, `purgePackageEdgeCaches`, `writeGuard`, `limit`, `apiFetch`, `ConfirmDialog`)
- [x] Clean, minimal, maintainable code/docs (zero new dependencies, zero dead code, zero unrelated changes)
- [x] Acceptance criteria & frontmatter complete (`0` Blockers, `0` Majors)

## Findings
| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `server/src/modules/catalog/packages.ts:784,804` | `signal.aborted` is checked upon acquiring `package:{id}` lock, not re-checked immediately before `prisma.coursePackage.delete({ where: { id } })`. | Non-blocking follow-up: mirror `savePackage:533` by checking `signal.aborted` right before the destructive delete if extra lease-expiry margin is desired. |
| Minor | `server/src/modules/catalog/packages.ts:713` & `client/src/features/academic/AdminPackagesPage.tsx:1122` | `fetchPurchaseCounts` counts only completed purchases (`completedAt: { not: null }`), while `deletePackage` rightly guards ALL `PackagePurchase` rows (including incomplete). A package with only incomplete checkouts shows the Delete button and then cleanly surfaces `PACKAGE_HAS_PURCHASES` on confirm. | Non-blocking: acceptable behavior that preserves accurate "sold" counts while enforcing strict server-side protection. |
| Minor | `client/src/features/academic/packages.test.ts:201-209` | New client test verifies the `deleteSchoolPackage` HTTP call shape (`DELETE /admin/catalog/packages/:id`, `retryOnAuth: false`), not rendered `AdminPackagesPage` gating/`ConfirmDialog`/`PACKAGE_HAS_PURCHASES` banner. | Non-blocking follow-up if `AdminPackagesPage` gains component-render tests. |
| Minor | `client/src/features/academic/AdminPackagesPage.tsx:450` | Minor ternary indentation drift (`? errorDetail || ...`) inside `errorBannerText`. | Non-blocking formatting cleanup in next edit touching this file. |
| Minor | Repo-wide scan note | Pre-existing `gitleaks` warnings (`10` dir / `6` commit) surfaced during full-tree scan; unrelated to `T-020` (`0` leaks in diff and all 7 modified files). | Non-blocking for `T-020`; track separately if not already triaged by `role-security-risk`. |
