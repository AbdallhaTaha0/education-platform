---
owner: role-judge
status: approved
inputs:
  - docs/status/BACKLOG.md
  - docs/handoffs/judge-google-register-exists-001.md
version: 1.0
date: 2026-12-21
---

# Judge Verdict: `T-023` (UX, Redirect & Best-Practices Sweep — 27 Files)

- **Verdict:** **`ACCEPTED`**
- **Iteration:** `1` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files (27 uncommitted working-tree files):**
  - Server (3): `server/src/modules/identity/google-oauth.ts`, `server/src/modules/identity/routes.ts`, `server/tests/unit/wp-p2-2-outline-and-google-login.test.ts`
  - Auth & Shell (6): `client/src/App.tsx`, `client/src/auth.tsx`, `client/src/components/layout/Header.tsx`, `client/src/features/identity/components/LegalConsentModal.tsx`, `client/src/features/identity/pages/ForceChangePasswordPage.tsx`, `client/src/features/identity/pages/AccountProfile.tsx`
  - Login & Register (3): `client/src/features/identity/pages/LoginPage.tsx`, `client/src/features/identity/pages/RegisterPage.tsx`, `client/src/features/identity/pages/RegisterPage.test.ts`
  - Purchase, Packages & Wallet (7): `client/src/features/purchase/pages/PurchasePage.tsx`, `client/src/features/purchase/pages/PurchaseHistoryPage.tsx`, `client/src/features/catalog/pages/OfferPage.tsx`, `client/src/features/academic/PackagePage.tsx`, `client/src/features/academic/PackageCards.tsx`, `client/src/features/wallet/pages/RechargePage.tsx`, `client/src/features/wallet/pages/WalletPage.tsx`
  - Assessments, Learning, Dashboard & Notifications (5): `client/src/features/assessments/AssessmentPage.tsx`, `client/src/features/learning/pages/CourseLearningPage.tsx`, `client/src/features/learning/pages/DashboardPage.tsx`, `client/src/features/notifications/components/NotificationEntry.tsx`, `client/src/features/notifications/pages/NotificationsPage.tsx`
  - Admin (3): `client/src/features/academic/AdminPackagesPage.tsx`, `client/src/features/catalog/pages/AdminDetailPage.tsx`, `client/src/features/catalog/pages/DeletionPanel.tsx`
  - Cross-checked context: `client/src/features/identity/loginReturn.ts`, `client/src/features/catalog/hooks/useOwnedCourseIds.ts`, `client/src/features/identity/components/StudentDetailsFields.tsx`.
  - No source, test, `STATUS.md`, or `BACKLOG.md` files were modified by `role-judge`.
- **Checks Executed Independently by `role-judge`:**
  - `git -C "F:\Work\projects\education-platform" status --short` & full `git diff` across all 27 files -> clean scope (`946 insertions(+), 292 deletions(-)`).
  - `git -C "F:\Work\projects\education-platform" diff --check` -> **exit `0`** (zero conflict markers or trailing whitespace errors; harmless LF/CRLF notice on `RegisterPage.test.ts`).
  - UTF-8 BOM check across all 27 modified files -> **`0 / 27` files with BOM**.
  - Targeted grep checks: all `res.redirect` calls in `server/src/modules/identity/routes.ts`, all `fayq_return_purchase_hash` references, all `mustChangePassword` references, and all `LegalConsentModal` callers.
  - Server targeted Vitest (`wp-p2-2-outline-and-google-login.test.ts` + `google-oauth.test.ts`) -> **exit `0`**, **`2/2` files, `13/13` tests passed**.
  - Client targeted Vitest (`RegisterPage.test.ts`) -> **exit `0`**, **`1/1` file, `6/6` tests passed**.
  - Inspected full diff for secret hygiene -> `0` hardcoded secrets/tokens/keys.
- **Caller-Reported Verification Evidence (not re-run in full by `role-judge`):**
  - Server `npm run test:unit` -> `66/66` files, `907/907` tests passed.
  - Server `npm run typecheck` -> exit `0`.
  - Server `npm run build` -> exit `0`.
  - Client `npm run typecheck` -> exit `0`.
  - Client `npm test` (from `F:\Work\projects\education-platform\client`) -> `62/62` Vitest files (`502/502` tests) + `10/10` patch tests passed.
  - Client `build:cloudflare` -> exit `0` (`13.60s` + `11.15s`).
  - `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` -> exit `0` (`13075.50 KiB / gzip: 2789.85 KiB`).
  - `gitleaks.exe detect --config .gitleaks.toml` on all 27 modified files -> `0` leaks.

## Area-by-Area Audit Summary
1. **Open-Redirect & OAuth Safety — PASS:**
   - `sanitizeGoogleNext()` (`server/src/modules/identity/google-oauth.ts:28-37`) rejects non-strings, empty strings, length `> 256`, ASCII control chars (`<= 0x1f || === 0x7f`), anything not starting with `#/`, `#/admin*`, and anything failing `SAFE_STUDENT_RETURN`.
   - `next` is stored inside the `HS256`-signed `google-oauth-state` JWT and re-sanitized in both `readGoogleStateMeta()` and `completeGoogleCallback()`.
   - Every `res.redirect(302, ...)` in `server/src/modules/identity/routes.ts` targets either Google's OAuth URL (`redirectUrl`) or a relative same-origin `/#/...` path via `appendNext()` with `encodeURIComponent`.
   - `ACCOUNT_DISABLED` redirects to `#/login?google=account_disabled` while `ADMIN_GOOGLE_LOGIN_DISABLED` redirects to `#/login?google=disabled`; both clear `GOOGLE_STATE_COOKIE` and `GOOGLE_VERIFIED_COOKIE` with zero session cookies. `LoginPage.tsx` displays distinct copy (`ACCOUNT_DISABLED` error vs Google-unavailable info notice).
2. **Auth & Logout Lifecycle — PASS:**
   - `App.tsx` skips `redirectFromAuth` when `user?.mustChangePassword` is true, preventing loops during forced password change; authenticated redirects go to `#/admin/summary` or `afterLoginHash(window.location.hash)`, which never resolves back to `#/login` or `#/register`.
   - `auth.tsx` clears auth state first, then `redirectToLogin()` clears the legal consent cookie and calls `window.location.assign('/#/login')` (reloading only if already at `/` + `#/login`), cleanly leaving SEO paths such as `/ar/courses`.
   - `Header.tsx` honors `locked={Boolean(user?.mustChangePassword)}` by disabling brand link, nav, admin badge, notifications, auth actions, theme toggle, and mobile dock while keeping the in-place EN/AR `<button>` switcher working.
   - `ForceChangePasswordPage.tsx` awaits `reload()` before navigating and preserves safe student `next` targets.
3. **Purchase, Packages & Recharge — PASS:**
   - `PurchasePage.tsx` renders the coupon box whenever `price > 0` (independent of `needsRecharge`), clears `INSUFFICIENT_FUNDS` when a coupon brings the price within balance, and removes `fayq_return_purchase_hash` on purchase success.
   - `PackagePage.tsx` renders a calm owned state (`data-testid="package-already-owned"`) with `#/dashboard` CTA for `ALREADY_SUBSCRIBED`, marks owned slots from `review?.existingAccess?.courseIds`, uses `<form onSubmit>` for coupons, gates authenticated calls on `status === 'authenticated' && user?.role === 'STUDENT'`, and clears `fayq_return_purchase_hash` on purchase success.
   - `PackageCards.tsx` gates both `packageHistory()` and `useOwnedCourseIds()` (`fetchMySubscriptions()`) on `isStudent` -> zero anonymous network calls; checks active `endsAt > now` package purchases and all-available-slots ownership (does not falsely mark `COMING_SOON` presale packages as owned).
   - `OfferPage.tsx` blocks admin checkout CTA with student-only info notice; `WalletPage.tsx` distinguishes package vs course return copy; `PurchaseHistoryPage.tsx` uses `loginHashWithReturn('#/purchases', expired)`.
   - `RechargePage.tsx` declares `useUnsavedChanges` before early returns (valid Rules of Hooks), guards `loading` and `anonymous` states cleanly, and validates `fayq_return_purchase_hash` starts with `#/purchase/` or `#/package/` before rendering the return CTA.
4. **Assessments, Learning, Dashboard & Notifications — PASS:**
   - `AssessmentPage.tsx` extracts `isQuestionAnswered()` covering `ESSAY`, `CODING`/`PROGRAM` (non-whitespace across `html`/`css`/`javascript`/`python`), and `CHOICE`, removing 4 duplicated inline checks; adds `useUnsavedChanges(dirty || anyUploading, ...)`; cleanly transfers `PENDING_REVIEW` blob URL ownership from `localPreviewsRef` to `pendingPreviewsRef` with revocation on replace, non-pending submit, assessment change, and unmount; replaces `window.location.replace(...)` on `assessment-continue` with `window.location.hash = ...`.
   - `CourseLearningPage.tsx` handles `playback.errorCode === 'SUBSCRIPTION_REQUIRED'` with distinct copy/CTA label vs expired, and switches `belowPlayerTab` to `'assessments'` before scrolling on mobile.
   - `DashboardPage.tsx` excludes `availableForLearning === false` courses from the featured card and links upcoming package titles to `#/package/<id>`.
   - `NotificationEntry.tsx` & `NotificationsPage.tsx` show result wording for `ASSESSMENT_APPROVED`, use `isAdmin` for admin announcement destination/copy, and mark unread announcements read on click.
5. **Account & Admin — PASS:**
   - `AccountProfile.tsx` preserves `#/account/profile` return hash on anonymous login CTA and omits "name" from the admin read-only note.
   - `AdminPackagesPage.tsx` adds success feedback (`useSuccessFeedback`) for create/edit/archive/delete and scrolls `formCardRef` into view on open/edit.
   - `AdminDetailPage.tsx` wraps error/empty states in `<main id="main">` with back-to-catalog links and a retry button on error.
   - `DeletionPanel.tsx` renders a back-to-catalog link after course deletion completes.

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (`0` Blockers; open-redirect checks, signed OAuth state, cookie cleanup, and secret scan verified)
- [x] Zero defects, logic bugs, or unhandled edge cases (`0` Blockers, `0` Majors)
- [x] Zero duplication (DRY — `isQuestionAnswered`, `redirectToLogin`, `appendNext`, `readGoogleStateMeta`, `failField`, `loginHashWithReturn` reused cleanly; cross-package regex note logged as Minor)
- [x] Clean, minimal, maintainable code/docs (targeted fixes without speculative bloat)
- [x] Acceptance criteria & frontmatter complete (`ACCEPTED`)

## Findings
| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `client/src/features/identity/pages/RegisterPage.tsx:276`, `:546` | Both `"Sign in"` links (`GOOGLE_ACCOUNT_EXISTS` banner and bottom footer) hardcode `#/login` without preserving `nextParam`, unlike `LoginPage.tsx:36-38` (`registerHref`). | Non-blocking polish: build `loginHref = nextParam ? \`#/login?next=\${encodeURIComponent(nextParam)}\` : '#/login'` and reuse it for both links so students keep their return destination across Register -> Login toggles. |
| Minor | `client/src/features/identity/pages/RegisterPage.tsx:500-501`, `client/src/features/identity/components/StudentDetailsFields.tsx:122-123` | When `failField()` rejects `parentPhone`, `schoolYear`, or `governorate`, the top `Notice` displays the exact `localFieldError`, while the inline field error falls back to generic `studentDataError('VALIDATION_ERROR', ar)`. | Non-blocking polish: pass an optional `errorOverride` / `localFieldError` prop into `StudentDetailsFields` so inline errors match the top notice for those three fields too. |
| Minor | `client/src/features/identity/components/LegalConsentModal.tsx:15`, `client/src/App.tsx:185` | `onSignedOut?: () => void` remains in `LegalConsentModalProps` and is passed from `App.tsx`, but is no longer used after `logout()` switched to `redirectToLogin()`. | Non-blocking cleanup: remove the unused `onSignedOut` prop from `LegalConsentModalProps` and the call site in `App.tsx`. |
| Minor | `server/src/modules/identity/google-oauth.ts:24-25`, `client/src/features/identity/loginReturn.ts:3-4` | `SAFE_STUDENT_RETURN` regex is mirrored across separate `server` and `client` packages (cannot import directly without a shared package). | Non-blocking maintenance note: update both regexes together whenever a new student return route is added. |
| Minor | `client/src/features/identity/pages/RegisterPage.test.ts` | File uses LF line endings while modified neighbors preserve CRLF, triggering a harmless git autocrlf warning on `diff`. | Non-blocking cleanup: leave as-is or normalize line endings via `.gitattributes`. |
