---
owner: role-pm
status: approved
inputs:
  - PROJECT.md
  - docs/status/BACKLOG.md
  - docs/status/decision-log.md
  - docs/04-risk/risk-register.md
  - docs/06-release/release-2026-12-20-security-hardening.md
  - docs/handoffs/judge-release-001.md
version: 2.7
date: 2026-12-21
---

# Project Status: education-platform (FAYQ)

- **Stage:** Production — Paymob Unified Checkout & Full Refund/Revoke Live (`D-015`–`D-022`, `PAYMOB_ENABLED = "false"`)
- **Health:** On Track (All live checks pass; Worker Version ID `550d517a-f4d1-4367-9933-a18c4d5bd3f9`)
- **Last Updated:** 2026-12-21

## Done
- Completed `T-035` (`docs/handoffs/judge-paymob-refunds-001.md` v2.0 **`ACCEPTED`**, **NOT deployed yet** — no D1 migration needed): caught & fixed **3 High + 2 Medium** bugs in the refund/revoke flow (`BUG-1` mark all refunded `PackagePurchaseItem` rows `REFUNDED` to allow re-purchase, `BUG-2` ignore failed refund/void webhooks, `BUG-3` crash-safe revoke-before-status-flip order, `BUG-4` `CheckoutResultPage` `REFUNDED`/`VOIDED` UI, `BUG-5` 15s `AbortController` timeout on outbound Paymob `fetch` calls). Verified: server `72/72` (`995/995`), D1 integration `4/4` (`34/34`, `paymob-d1` `13/13`), client `66/66` (`535/535` + `10/10` patch), `gitleaks` `0`, `audit-server-prod` PASS, dry-run `7041.69 KiB`.
- Deployed `main @ 405f805` (`D-022` / `T-032`–`T-034` — `docs/handoffs/judge-paymob-refunds-001.md` **`ACCEPTED`**): applied `0017_paymob_refunds.sql` to remote D1 (`fayq-platform-db`, `6` commands, `10.17 ms`), deployed Worker Version ID `550d517a-f4d1-4367-9933-a18c4d5bd3f9` (`74 ms` startup, `38` assets uploaded, `7040.32 KiB` / gzip `1733.93 KiB`, `PAYMOB_ENABLED = "false"`). Live checks passed: `/api/health/ready` `200`, `/api/payments/paymob/config` `enabled: false`, `/ar/package/45000000-0000-4000-8000-000000000001` `200`, `GET /api/admin/payments/paymob` `401`, `POST /api/admin/payments/paymob/:id/refund` `403`.
- Deployed `main @ f428fc2` (`D-020` / `T-030`–`T-031` — resolved `SEC-01` `CheckoutPage` `courseGrade`/`packageGrade` field bug + `confirmGradeMismatch` forwarding, `SEC-02` `startPaymobCheckout` `rejectUnknownFields` + `checkGradeMismatch` + `evaluateCoverage` presale duplicate guard, `SEC-03` `MANUAL_RECHARGE_ENABLED` fail-closed `410` gate on dormant student recharge endpoints & `8mb` body parser exemption, `SEC-04` `fulfillPaidCoursePlan` coupon increment reorder; `docs/handoffs/judge-paymob-security-002.md` v2.0 **`ACCEPTED`**; no D1 migration): Worker Version ID `a481bb18-5262-439d-b3b4-32800283d9c0` (`50 ms` startup, `38` assets uploaded, `7026.23 KiB` / gzip `1731.54 KiB`).
- Deployed `main @ bfdc853` (`D-019` — fixed `HIGH-1` crash-safe `fulfillPaidPackage`, `HIGH-2` cross-grade `GradeMismatchConfirmDialog` in `CheckoutPage`, `MEDIUM-1` post-paid refund/void webhook audit logging, `MEDIUM-2` `?coupon=` auto-apply, `cloudflare-d1-platform.test.ts` `60s` timeout; `paymob-d1` `8/8`, `cloudflare-d1-platform` `7/7`, `auto-linked-packages` `9/9`, `coupon-d1` `5/5`, client `64/64` / `530/530`): Worker Version ID `f03cd98a-e9ac-4bdf-b3e0-7706fe84f615` (`50 ms` startup, `38` assets uploaded, `7023.79 KiB` / gzip `1730.89 KiB`).
- Deployed `main @ 4fc6886` (`D-018` — removed all manual-verification/InstaPay/Vodafone Cash copy, unified 0 EGP/100% coupon/voucher-credit checkout, Paymob `ALREADY_SUBSCRIBED` distinct-course guard & referral reward parity, full server `71/71` + `5/5` D1 integration & client `64/64` green; no D1 migration): Worker Version ID `03f260e6-6d80-4030-ac23-8bf6ea131100` (`204 ms` startup, `39` assets uploaded, `7021.89 KiB` / gzip `1730.54 KiB`).
- Deployed `main @ 1b1f5d0` (`D-017` — disabled student `#/wallet/recharge` routing redirecting to `/courses`, removed manual recharge UI & old wallet-checkout CTAs, made `#/checkout` Paymob-only; no D1 migration): Worker Version ID `d7244129-cd89-4273-ac86-7327d1069e6a` (`133 ms` startup, `39` assets uploaded, `7022.22 KiB` / gzip `1730.55 KiB`).
- Completed & Deployed `T-025`–`T-029` — Paymob compliance pages, Footer payment logos, Unified Checkout, Accept Intention API & HMAC-SHA512 webhook (`D-015`, `D-016`, `docs/handoffs/judge-paymob-checkout-001.md` **`ACCEPTED`**):
  - Remote D1 (`fayq-platform-db`): applied `0016_paymob_payments.sql` (`6` commands, `1.87 ms`) and seeded UUID package `45000000-0000-4000-8000-000000000001` (`450 EGP` `TERM_END`, linking `9754d04b-5352-4af5-bb7a-fe13eee90d50` + 2 upcoming slots) & `200 EGP` `TERM_END` course plan `20000000-0000-4000-8000-000000000001` (bookmark `000019df-00000016-00005148-b3a979c82c39b24d63a29e3f37905cf6`).
  - Deployed `main @ 63c2427` via local `wrangler deploy`: Worker Version ID `b27e1fcb-bb82-4a9f-b15d-db8664b97446` (`82 ms` startup, `42` uploaded assets, `7027.49 KiB` / gzip `1731.38 KiB`, `PAYMOB_ENABLED = "false"`).
  - Live smoke checks passed: all 14 AR/EN pages (`/`, `/about`, `/delivery`, `/terms`, `/privacy`, `/refunds`, `/support`) `200` with zero pending copy, `/shipping`/`/contact`/`/about-us` `308`, `/ar/package/45000000-0000-4000-8000-000000000001` & `/en/package/...` `200`, `/checkout?...` `302`, `/api/health/ready` `ready` (D1 `20ms` / KV `50ms`), `/api/payments/paymob/config` `enabled: false`.
  - Docs & ADR: `adr-0002-paymob-checkout.md`, `paymob-onboarding-and-integration.md`, and Paymob STRIDE section in `threat-model.md`.
  - Compliance & SEO: `/about` & `/delivery` SSR pages, `/shipping` / `/contact` / `/about-us` `308` aliases, adopted metadata (removed stale "pending adoption" labels), No-DRM + Paymob policy copy, `sitemap.xml`, Worker `isSsrPath`, and shared `PaymentBadges.tsx` (Visa, Mastercard, Meeza, Wallets) in `Footer.tsx` & `CheckoutPage.tsx`.
  - Backend & D1: `0016_paymob_payments.sql` (applied locally, 6 commands), `PaymobPayment` Prisma model, `server/src/modules/payments/` (`config`, `hmac`, `client`, `service`, `routes`) behind `PAYMOB_ENABLED = "false"`, rate-limit scopes registered.
  - UI & Seed: Bilingual `CheckoutPage.tsx` (anonymous auditor + student flows) & `CheckoutResultPage.tsx` (owner-scoped status polling), linked from `OfferPage`/`PackagePage`, plus `server/scripts/seed-paymob-package.sql` (450 EGP `TERM_END` 3-course package linking `9754d04b-5352-4af5-bb7a-fe13eee90d50`).
  - Verified: server `typecheck`, `test:unit` + re-run (`rate-limit-scopes` `4/4`, `submission-review-concurrency` `3/3`), D1 integration (`paymob-d1` `4/4`, `cloudflare-d1-platform` `7/7`, `auto-linked-packages` `9/9`), `build`, client `typecheck` + `npm test` (`63/63` / `522/522` + `10/10` patch) + `build:cloudflare`, `wrangler deploy --dry-run` (`13248.58 KiB` / gzip `2823.72 KiB`), `gitleaks` (`0` leaks in new Paymob files).
- Completed Company OS onboarding (`T-001`–`T-005`, `docs/handoffs/judge-onboarding-001.md` `ACCEPTED`).
- Logged Owner Tier 2 (`D-004`), GitHub privacy confirmation (`D-005`), and Tier 3 local Wrangler deploy authorization (`D-006`).
- Implemented and verified all `RISK-01`–`RISK-12` fixes (`T-006`–`T-013`):
  - Encrypted daily isolated R2 D1 backups & removed unencrypted CI SQL artifact (`ci-deploy.yml`, `d1-backup.yml`, `scripts/backup-d1.ps1`, restore runbook).
  - Blocked `ADMIN` Google OAuth (`403 ADMIN_GOOGLE_LOGIN_DISABLED`) + Cloudflare Access Zero Trust runbook.
  - Approved `adr-0001` and implemented optional `PASSWORD_PEPPER` (`$pbkdf2-sha256-p1$`) with CAS transparent login rehash.
  - Patched `semver@7.8.6` and restored CI High/Critical prod audit gate (`scripts/audit-server-prod.mjs`, `6/6` tests).
  - Implemented step-up-verified, D1 crash-safe `POST /admin/students/:studentId/anonymize` scrubbing PII & R2 proofs/essay photos while preserving append-only ledger totals.
  - Added scoped `.gitleaks.toml` (`0` leaks), reconciled repo `AGENTS.md` with D1 `$transaction(fn)` guardrails, narrowed `HTML_CSP` across `_headers`/`nginx.conf`/`seo/router.ts`, moved WS CSRF strictly into `Sec-WebSocket-Protocol`, unified `/auth/register` conflicts to `409 REGISTRATION_CONFLICT`, added `audit_write_failed` structured error logging, implemented dual-secret `AUTH_JWT_SECRET_PREVIOUS` rotation, and extracted standalone `docs/04-risk/threat-model.md`.
- Passed all review gates: independent `role-code-reviewer` (`APPROVED`), independent `role-security-risk` (`APPROVED`), full client (`473` Vitest + `10` patch) & server (`906` unit + `22` D1 integration) suites, `wrangler deploy --dry-run`, `gitleaks dir` (`0` leaks), and `role-judge` (`docs/handoffs/judge-release-001.md` **`ACCEPTED`**).
- Merged `security/hardening-risk-01-12` to `main` (`0939384`, `c5f20e5`), pushed to private `origin/main`, deployed to `https://fayqedu.com` via local `wrangler deploy` (`Version ID: 6151fd63-855c-44ce-bdf4-a96ce80d78cd`, `109ms` startup), and passed live production smoke checks (`GET /ar` `200` with narrowed CSP, `GET /api/health/ready` `200` D1 `33ms` / KV `39ms`, `GET /api/catalog/courses` `200`).

- Completed Auto-Linked Pre-Creation Course Packages (`T-014`–`T-019`, `D-007`):
  - Spec & Risk Gate (`judge-spec-001.md` **`ACCEPTED`**), Design & Migration Gate (`security-design-001.md` **`APPROVED`**, `judge-design-001.md` **`ACCEPTED`**).
  - Backend & D1 migration `0012_auto_linked_packages.sql` (`T-017`): 3-slot academic-metadata packages (`PackageMember` & `PackagePurchaseItem` PK rebuild with nullable `courseId` and `onDelete: SetNull`, `PackagePurchase.completedAt` additive without rebuilding `PackagePurchase`, `ReconcileState`), `ELIGIBLE` predicate & single allowlisted serializer, lifecycle/deletion auto-link hooks, cursor-based presale fulfillment & `*/15` cron reconciler with shared `packageReconcileProbeSql`, `SUBSCRIPTION_GRANTED` notifications, dashboard `upcomingPackageSlots`, and SEO updates.
  - Bilingual AR/EN Frontend (`T-018`): zero-course Admin package creation/editing with optional `MANUAL` overrides & `mixedScope`/`scopeException`/`AUTO`/`MANUAL` badges, public `PackageCards`/`PackagePage` presale UX, shared `PackageReceiptItems` keyed by `position`, and dashboard `upcomingPackageSlots`.
  - Independent Code Gate (`T-019`): `role-code-reviewer` (`review-packages-001.md` v1.1 **`APPROVED`**), `role-security-risk` (`security-packages-001.md` **`APPROVED`**), `role-qa` (`auto-linked-packages-verification.md` **`PASS`**: server `906/906` unit + `30/30` D1 integration + `typecheck`/`build`/Wrangler dry-run; client `491/491` Vitest + `typecheck`/`build:cloudflare`), and `role-judge` (`judge-packages-001.md` **`ACCEPTED`**).

- Completed `APK-13` rehearsal & live browser E2E (`docs/05-test/apk-13-rehearsal-report.md` **`PASS`**):
  - Read-only production D1 pre-flight (`fayq-platform-db`, bookmark `0000199c-00000000-00005147-5234bcd55886e90c9b328200e1069190`): `0` legacy package rows (`CoursePackage`/`PackageMember`/`PackagePurchase`/`PackagePurchaseItem` = `0`, `Subscription` = `14`), `PF-01`–`PF-06` all `0`.
  - Local snapshot rehearsal: `0012` applied in `164 ms`, `V-01`–`V-06` passed (exact parity, `0` FK errors, `10/10` indexes, all 3 query plans use indexed `SEARCH`), rollback restored in `5,844 ms` (`0` FK errors), re-applied in `169 ms`. Backup copy immediately deleted.
  - Local `cf:dev` live AR/EN browser E2E (`http://127.0.0.1:8787`): Admin created & published 3-month package with 1 existing course (`AUTO` + 2 upcoming), public AR/EN detail rendered cleanly with zero null links, Student purchased presale (`201`, balance `1,000` -> `700 EGP`), `#/purchases` & `#/dashboard` rendered active + 2 `upcomingPackageSlots` with zero JS errors.

- Deployed Auto-Linked Pre-Creation Course Packages to production (`D-008`, `docs/06-release/release-2026-12-20-auto-linked-packages.md`):
  - Pre-cutover D1 bookmark `0000199c-00000000-00005147-5234bcd55886e90c9b328200e1069190`; applied `0012_auto_linked_packages.sql` (`32` commands, `23.63 ms`); `V-01`–`V-06` passed (`Subscription: 14`, `0` FK errors, `10/10` indexes, covering index confirmed).
  - Deployed Worker `539a204e-a085-4cdf-ac92-a0721aa6decf` (`53 ms` startup, `38` updated static assets).
  - Live smoke checks passed: `GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200` (D1 `25 ms`, KV `51 ms`), `GET /api/catalog/packages` `200`.

- Completed `T-020` — Guarded hard-delete for 0-purchase packages (`docs/handoffs/judge-package-delete-001.md` **`ACCEPTED`**):
  - `DELETE /admin/catalog/packages/:id` (DO lock `package:{id}`, checks total `PackagePurchase` count including incomplete rows -> `409 PACKAGE_HAS_PURCHASES`, cascades `PackageMember`, emits zero-PII `PACKAGE_DELETED` audit, purges edge caches; no D1 migration needed).
  - Admin UI bilingual **Delete** (`حذف`) button + `ConfirmDialog` gated on `existingPurchaseCount === 0` (`AdminPackagesPage.tsx`), full server (`906/906` unit, `auto-linked-packages` `9/9`, `cloudflare-d1-platform` `7/7`, `d1-hardening-integration` `6/6`, `build`, `wrangler deploy --dry-run`) and client (`59/59` incl. `packages.test.ts` `11/11`, `build:cloudflare`) green, `gitleaks` `0` leaks.
  - Deployed live (`D-010`): Worker Version ID `dfbde493-6421-4f3d-910e-4573399f2098` (`77 ms` startup, `38` updated static assets); smoke checks passed (`GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200`, `GET /api/catalog/packages` `200`).

- Completed `T-021` — 2-step Google registration & consistent owned-course `Open course` UX (`docs/handoffs/judge-ux-refactors-001.md` v1.1 **`ACCEPTED`**):
  - `RegisterPage.tsx`: Step 1 focused **Verify with Google** card (hiding disabled form & email input); Step 2 verified email pill (`dir="ltr"`) + `Change` link without redundant Email input (fallback preserved when Google OAuth is disabled; loading skeleton avoids flash).
  - `useOwnedCourseIds.ts` / `activeCourseIdsFromSubscriptions` (0 calls for anon/loading/ADMIN) wired across `CourseCard.tsx`, `PublicCatalogPage.tsx`, `HomeCourseCarousel.tsx` (dark-mode-safe Tailwind `Owned` pill + `aria-label`), `OfferPage.tsx`, and `PurchasePage.tsx` (friendly non-error info card + `Open course` CTA on `COURSE_ALREADY_SUBSCRIBED`).
  - Verified: client `typecheck` exit `0`, `npm test` `62/62` (`500/500` Vitest + `10/10` patch), `build:cloudflare` exit `0`, `wrangler deploy --dry-run` exit `0`, `gitleaks` `0` leaks.
  - Deployed live (`D-011`): Worker Version ID `75c47932-9a18-43e0-9463-5dcaa17a91ec` (`81 ms` startup, `38` updated static assets, `46` already uploaded, zero backend/DB changes); smoke checks passed (`GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200` D1 `20 ms` / KV `54 ms`, `GET /api/catalog/packages` `200`).

- Completed `T-022` — Block already-registered Google accounts during registration (`docs/handoffs/judge-google-register-exists-001.md` **`ACCEPTED`**):
  - `server/src/modules/identity/routes.ts`: `GET /google/callback` (`intent === 'register'`) now checks `prisma.user.findUnique({ where: { email: result.email }, select: { id: true } })`; if found, clears both Google state and verified-email cookies (covering Step 2 `"Change"`), sets zero session cookies, and redirects to `/#/register?google=exists` without revealing role or disabled status.
  - `client/src/features/identity/pages/RegisterPage.tsx`: reads `?google=exists` (`readInitialGoogleError()` + optional `initialErrorCode` prop), renders bilingual EN/AR warning banner (`Notice kind="pending"`) with a `#/login` link, and keeps Step 1 **Verify with Google** visible (hiding the registration form).
  - Verified: server targeted Vitest (`2/2` files, `12/12` tests), server `typecheck` & `build` exit `0`, client `typecheck` exit `0`, client `npm test` `62/62` (`501/501` Vitest + `10/10` patch), `build:cloudflare` exit `0`, `wrangler deploy --dry-run` exit `0`, `gitleaks` (`.gitleaks.toml`) `0` leaks.
  - Deployed live (`D-012`): Worker Version ID `4688a20d-ee31-456e-ab55-52c81a226904` (`138 ms` startup, `38` updated static assets, `46` already uploaded, no D1 migration); smoke checks passed (`GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200` D1 `16 ms` / KV `51 ms`, `GET /api/catalog/packages` `200`).

- Completed `T-023` — Full 23-item UX, redirect, and best-practices sweep (`docs/handoffs/judge-ux-sweep-001.md` **`ACCEPTED`**, `0` Blocker, `0` Major, `5` non-blocking Minor; 27 files, no D1 migration needed):
  - **Auth & Redirects:** Safe `sanitizeGoogleNext` allowlist & signed JWT state preservation through Google OAuth `login`/`register` callbacks, distinct `google=account_disabled` for frozen students, `?next=` forwarding on `LoginPage`/`RegisterPage`/`Header`/`PurchaseHistoryPage`/`AccountProfile`/`PackagePage`, authenticated redirect off `#/login` & `#/register`, `ForceChangePasswordPage` role-aware redirect + `Header` `locked` mode, clean `/#/login` logout clearing legal consent cookie first, `LoginPage` Google box below form (no CLS), `RegisterPage` subtitle skeleton & client-side validation.
  - **Purchase, Packages & Wallet:** `PurchasePage` coupon box always shown when `price > 0`, `OfferPage` admin student-only guard, `PackagePage` calm owned state + partial-ownership badges + Enter-submit coupon form + checkout return cleanup, `PackageCards` owned state (0 anon requests), `RechargePage` auth guard + `useUnsavedChanges` + return-to-checkout link, package-aware `WalletPage` return label.
  - **Learning, Dashboard, Notifications & Admin:** `AssessmentPage` `CODING`/`PROGRAM` answered-state submit fix + `useUnsavedChanges` + `PENDING_REVIEW` preview snapshot + non-`replace` post-pass navigation, `CourseLearningPage` mobile assessments tab switch + `SUBSCRIPTION_REQUIRED` guard/copy, `DashboardPage` learnable hero filter + upcoming slot package links, `NotificationEntry` `ASSESSMENT_APPROVED` copy, `NotificationsPage` admin labels + read-on-click, `AccountProfile` admin copy, `AdminPackagesPage` scroll-to-form + success feedback, `AdminDetailPage`/`DeletionPanel` recovery links.
  - Verified: server `66/66` (`907/907`), `typecheck`/`build` exit `0`; client `typecheck` exit `0`, `62/62` (`502/502` Vitest + `10/10` patch), `build:cloudflare` exit `0`; `wrangler deploy --dry-run` exit `0` (`13075.50 KiB` / gzip `2789.85 KiB`); `gitleaks` (`.gitleaks.toml`) `0` leaks.
  - Deployed live (`D-013`): Worker Version ID `8db5c00f-ce0a-408f-9edf-79d02707e604` (`102 ms` startup, `38` updated static assets, `46` already uploaded, no D1 migration); smoke checks passed (`GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200` D1 `20 ms` / KV `45 ms`, `GET /api/catalog/packages` `200`).

- Completed `T-024` — Canonical smart routing system (`docs/handoffs/judge-smart-routing-001.md` v1.1 **`ACCEPTED`**, `0` Blocker, `0` Major, `7` non-blocking Minor; 11 files, no D1 migration needed):
  - `client/src/routes.ts`: unified `normalizeHash()` + declarative `STATIC_ROUTES` / `STATIC_ALIASES` / strict single-segment `PARAM_ROUTES` + `resolveRoute()`, delegating all 12 route/param/query extractors to it; fixes `#/wallet/`, `#//wallet//recharge//`, `#/Wallet`, `#wallet`, aliases (`#/signin`, `#/signup`, `#/profile`, `#/packages`, `#/packages/:id`, `#/home`, `#/my-courses`, `#/my-learning`), multi-segment rejection, and preserves DOM anchors (`#main`) on public SEO routes.
  - `client/src/seo/paths.ts`, `client/src/App.tsx`, `client/src/features/identity/loginReturn.ts`: normalized `publicLocation()`/`publicHref()` (case-insensitive lang prefix, trailing/duplicate slashes), silent `history.replaceState` canonicalization preserving `window.location.search` & cleaning stale deep paths beneath private routes, and normalized `loginHashWithReturn`/`afterLoginHash`.
  - `server/src/modules/seo/router.ts` & `server/src/modules/identity/google-oauth.ts`: `308` redirects for `/packages` & `/{ar|en}/packages` -> `/{lang}/courses`, `302` `noindex, follow` redirects for direct clean visits to private app routes (`/wallet`, `/en/login`, `/ar/learn/...`, `/admin/catalog`, etc.) -> `/<lang>#/<path>`, and leading/trailing/duplicate-slash normalization in `sanitizeGoogleNext`.
  - Verified: server `66/66` (`918/918`) + targeted OAuth re-test (`13/13`), `typecheck`/`build` exit `0`; client `typecheck` exit `0`, `62/62` (`507/507` Vitest + `10/10` patch), `build:cloudflare` exit `0`; `wrangler deploy --dry-run` exit `0` (`13083.06 KiB` / gzip `2792.07 KiB`); `gitleaks` (`.gitleaks.toml`) `0` leaks.
  - Rebased cleanly onto `2dc516c` (redesigned landing page, `63/63` / `510/510` client tests green), deployed (`D-014`), caught and fixed `server/src/worker.ts` `isSsrPath()` forwarding (`81fdb32`, `worker-runtime` + `seo-public` `59/59`), and redeployed live: Worker Version ID `e263eff8-c9aa-40d8-af95-4bbb6c213a6e` (`57 ms` startup, `37` static assets uploaded on initial `9521cdf` push, no D1 migration).
  - Live checks passed: `GET /ar` `200`, `GET /en` `200`, `GET /api/health/ready` `200` (D1 `19 ms` / KV `47 ms`), `GET /api/catalog/packages` `200`, `GET /wallet` `302` → `/ar#/wallet` (`X-Robots-Tag: noindex, follow`), `GET /packages` `308` → `/ar/courses`.

## In Progress
- None.

## Blocked
- None (awaiting Paymob website review approval & API keys before flipping `PAYMOB_ENABLED = "true"`).

## Decisions Needed
- **Tier 3 Approval (`T-035`):** Approve deploying the `BUG-1`–`BUG-5` fixes (no D1 migration needed) to `https://fayqedu.com` via local `wrangler deploy`.
- *(External dependency: still awaiting Paymob website review approval & API keys before sandbox refund verification and flipping `PAYMOB_ENABLED = "true"`.)*

## Post-Deploy Owner Activations (One-Time, Zero Outage)
- **`RISK-03`:** Run `npx --prefix server wrangler secret put PASSWORD_PEPPER --config wrangler.toml` (`>= 32` chars).
- **`RISK-01`:** Provision isolated `fayq-db-backups-prod` R2 bucket + set GitHub secret `D1_BACKUP_AGE_PUBLIC_KEY` (`docs/07-operations/d1-backup-restore-runbook.md`).
- **`RISK-02`:** Enable Cloudflare Access Zero Trust MFA policy on `fayqedu.com/api/admin/*` (`docs/07-operations/admin-mfa-cloudflare-access.md`).
