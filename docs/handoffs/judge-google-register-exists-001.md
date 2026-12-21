---
owner: role-judge
status: approved
inputs:
  - docs/status/BACKLOG.md
  - docs/handoffs/judge-ux-refactors-001.md
version: 1.0
date: 2026-12-21
---

# Judge Verdict: `T-022` (Block Already-Registered Google Accounts on Register)

- **Verdict:** **`ACCEPTED`**
- **Iteration:** `1` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files:**
  - `server/src/modules/identity/routes.ts`
  - `server/tests/unit/wp-p2-2-outline-and-google-login.test.ts`
  - `client/src/features/identity/pages/RegisterPage.tsx`
  - `client/src/features/identity/pages/RegisterPage.test.ts`
  - Cross-checked context: `server/src/modules/identity/google-oauth.ts`, `server/src/modules/identity/service.ts`, `client/src/components/ui/Notice.tsx`, `client/src/features/identity/pages/LoginPage.tsx`.
  - No source, test, `STATUS.md`, or `BACKLOG.md` files were modified by `role-judge`.
- **Checks Executed Independently by `role-judge`:**
  - `git -C "F:/Work/projects/education-platform" status --short` & full `git diff` -> clean 4-file scope.
  - `git -C "F:/Work/projects/education-platform" diff --check` -> **exit `0`** (zero conflict markers or trailing whitespace errors; harmless CRLF/LF notice on `RegisterPage.test.ts`).
  - Encoding check across all 4 modified files -> **all `BOM=False`** (`RegisterPage.test.ts` is LF; the other 3 modified files preserve existing CRLF).
  - Server targeted Vitest (`wp-p2-2-outline-and-google-login.test.ts` + `google-oauth.test.ts`) -> **exit `0`**, **`2/2` files, `12/12` tests passed**.
  - Client targeted Vitest (`RegisterPage.test.ts`) -> **exit `0`**, **`1/1` file, `5/5` tests passed**.
  - Inspected full diff for secret hygiene (`0` hardcoded secrets/tokens/keys).
- **Caller-Reported Verification Evidence (not re-run by `role-judge`):**
  - Server `npm run typecheck` -> exit `0`.
  - Server `npm run build` -> exit `0`.
  - Client `npm run typecheck` -> exit `0`.
  - Client `npm test` -> `62/62` Vitest files (`501/501` tests) + `10/10` patch tests passed (`RegisterPage.test.ts` `5/5`).
  - Client `build:cloudflare` -> exit `0` (`12.98s` + `9.98s`).
  - `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` -> exit `0` (`13049.07 KiB / gzip: 2785.35 KiB`).
  - `gitleaks.exe detect --config .gitleaks.toml --source <file> --no-git --redact --no-banner` on all 4 modified files -> `0` leaks.

## Account Enumeration & Leakage Assessment
- **Trade-off verdict: Acceptable as explicitly requested by the Owner.**
- The `User` lookup in `server/src/modules/identity/routes.ts:283-294` executes **only after** `completeGoogleCallback(...)` validates the signed `HS256` state JWT, constant-time state match, PKCE `code_verifier`, Google token/userinfo exchange, strict `userInfo.email_verified === true`, and `normalizeEmail(userInfo.email)`. An unauthenticated caller cannot probe arbitrary email addresses — only an email whose live Google ownership they just proved.
- This introduces no new enumeration surface relative to the existing `login` intent (`routes.ts:263-270`), which already differentiates known vs. unknown Google-verified accounts.
- **Zero role / disabled / PII leakage:** The query projects only `select: { id: true }` and redirects every matching row (`STUDENT`, `ADMIN`, active, or disabled) identically to `/#/register?google=exists`. No email, ID, display name, role, or account status appears in the redirect URL, cookies, or UI banner.
- **Cookie & session safety:** Emits `clearGoogleStateCookie` (`Path=/api/auth/google/callback`, `Max-Age=0`) and `clearGoogleVerifiedCookie` (`Path=/api/auth`, `Max-Age=0`), clearing any prior Step 2 verified-email cookie during the `"Change"` flow, and issues zero `ACCESS_COOKIE`, `REFRESH_COOKIE`, or `CSRF_COOKIE` cookies.
- **Server-side enforcement intact:** Direct `POST /api/auth/register` without a valid verified cookie still fails with `GOOGLE_EMAIL_REQUIRED` (`service.ts:244`), and duplicate registrations still return generic `409 REGISTRATION_CONFLICT`.

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (`0` Blockers; enumeration risk bounded to verified Google ownership; zero role/disabled/PII leakage; zero secret leaks)
- [x] Zero defects, logic bugs, or unhandled edge cases (`0` Blockers, `0` Majors; Step 1/2 flow, Step 2 `"Change"` cookie clearing, `#/login` link, and EN/AR copy verified)
- [x] Zero duplication (DRY — `readInitialGoogleError()` extracted and shared between state initializer and `useEffect`; reuses existing `clearGoogleStateCookie`, `clearGoogleVerifiedCookie`, `Notice`, and `IconInfo`)
- [x] Clean, minimal, maintainable code/docs (minimal 4-file diff with zero speculative bloat)
- [x] Acceptance criteria & frontmatter complete (`ACCEPTED`)

## Findings
| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `server/tests/unit/wp-p2-2-outline-and-google-login.test.ts:500` | `expect(hasCookieWithValue(reCookies, GOOGLE_VERIFIED_COOKIE)).toBe(false)` passes both when the cookie is explicitly cleared (`Max-Age=0`) and if no `Set-Cookie` clearing header were emitted at all. | Non-blocking follow-up: send a prior `edu_google_verified_email` cookie (simulating Step 2 `"Change"`) and assert a `Set-Cookie` header clears `edu_google_verified_email=` with `Path=/api/auth` and `Max-Age=0`. |
| Minor | `server/src/modules/identity/routes.ts:312` | Pre-existing register-intent `catch` block (outside `T-022` diff) clears `GOOGLE_STATE_COOKIE` but does not clear `GOOGLE_VERIFIED_COOKIE`. | Non-blocking defense-in-depth: clear `GOOGLE_VERIFIED_COOKIE` in the register `catch` branch too if a Step 2 `"Change"` attempt hits a transient DB/Google failure. |
| Minor | `server/tests/unit/wp-p2-2-outline-and-google-login.test.ts:489-507` | Test exercises an existing `STUDENT` row only; `ADMIN` and disabled accounts are structurally indistinguishable via `select: { id: true }`, but not explicitly asserted in this test case. | Non-blocking follow-up: add a brief assertion for an `ADMIN` or disabled account returning the identical `/#/register?google=exists` redirect. |
| Minor | `client/src/features/identity/pages/RegisterPage.test.ts:1-112` | Uses LF line endings while the other 3 modified files preserve CRLF (causing a harmless git autocrlf warning), and injects `initialErrorCode` rather than exercising `readInitialGoogleError()` against a stubbed `window.location.hash`. | Non-blocking follow-up: keep consistent line endings if desired and optionally add a unit check for `readInitialGoogleError()` parsing `?google=exists` / `?google=error`. |
