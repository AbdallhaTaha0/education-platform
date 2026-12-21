---
owner: role-judge
status: approved
inputs:
  - docs/status/BACKLOG.md
  - docs/handoffs/judge-ux-sweep-001.md
version: 1.1
date: 2026-12-21
---

# Judge Verdict: `T-024` (Smart Routing System — 11 Files)

- **Verdict:** **`ACCEPTED`**
- **Iteration:** `2` (max 3 before Tier 2 Owner escalation; Iteration 1 was `REJECTED` with 2 Majors, both resolved below)
- **Reviewed Artifacts / Files (11 uncommitted working-tree files):**
  - Client routing & SEO (5): `client/src/routes.ts`, `client/src/routes.test.ts`, `client/src/seo/paths.ts`, `client/src/seo/paths.test.ts`, `client/src/App.tsx`
  - Client login return (2): `client/src/features/identity/loginReturn.ts`, `client/src/features/identity/loginReturn.test.ts`
  - Server Google OAuth & SEO (4): `server/src/modules/identity/google-oauth.ts`, `server/tests/unit/wp-p2-2-outline-and-google-login.test.ts`, `server/src/modules/seo/router.ts`, `server/tests/unit/seo-public.test.ts`
  - Cross-checked context: `client/src/features/purchase/loginRedirect.ts`, `server/src/modules/identity/routes.ts` (`appendNext` and all `res.redirect` sites), `client/src` imports of `routes.ts`, `href="#` anchors, and `window.location.search` callers (`PublicCatalogPage.tsx`, `Pagination.tsx`, `i18n.tsx`).
  - No source, test, `STATUS.md`, or `BACKLOG.md` files were modified by `role-judge`.
- **Checks Executed Independently by `role-judge`:**
  - Iteration 1:
    - `git -C "F:\Work\projects\education-platform" status --short` & `diff --stat` -> clean 11-file scope.
    - `git diff --check` -> **exit `0`**; UTF-8 BOM check -> **`0 / 11` files with BOM** (`client/src/routes.ts` is LF; other 10 files are CRLF).
    - Server targeted Vitest (`tests/unit/seo-public.test.ts`, `tests/unit/wp-p2-2-outline-and-google-login.test.ts`) -> **exit `0`**, **`2/2` files, `61/61` tests passed**.
    - Client targeted Vitest (`src/routes.test.ts`, `src/seo/paths.test.ts`, `src/features/identity/loginReturn.test.ts`) -> **exit `0`**, **`3/3` files, `57/57` tests passed**.
    - Import-cycle, anchor, and OAuth redirect audits -> clean (zero cycles, every `res.redirect` is Google OAuth URL or same-origin `/#/...`).
  - Iteration 2 (re-audit of `client/src/App.tsx`, `client/src/routes.ts`, `client/src/routes.test.ts`):
    - Inspected full diff of all 3 updated files; `git diff --check` -> **exit `0`** (harmless LF/CRLF notice on `client/src/routes.ts`).
    - UTF-8 BOM check on all 3 updated files -> **`0 / 3` files with BOM** (`App.tsx` CRLF, `routes.test.ts` CRLF, `routes.ts` LF).
    - Client targeted Vitest (`src/routes.test.ts`) -> **exit `0`**, **`1/1` file, `45/45` tests passed** (includes new `does not set canonicalHash for in-page DOM anchors on public SEO routes`).
- **Caller-Reported Verification Evidence (not re-run in full by `role-judge`):**
  - Iteration 1 full suite: Server `npm run test:unit` (`66/66` files, `918/918` tests), server `typecheck` & `build` exit `0`.
  - Iteration 2: Client `npm run typecheck` exit `0`; Client `npm test` (`62/62` Vitest files, `routes.test.ts` `45/45`, + `10/10` patch tests); `build:cloudflare` exit `0` (`9.92s` SSR); `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` exit `0` (`13083.06 KiB / gzip: 2792.07 KiB`); `gitleaks.exe detect --config .gitleaks.toml` on `routes.ts`, `App.tsx`, `routes.test.ts` -> `0` leaks.

## Area-by-Area Audit Summary
1. **Open-Redirect, XSS & Header Safety — PASS:**
   - `server/src/modules/seo/router.ts`: rejects `//` and `/\` at line 228 (`404`); `packagesList` (line 251) redirects strictly to `/(ar|en)/courses` (`308`); `privateMatch` (line 278) redirects strictly to `/(ar|en)#/<appPath><qs>` (`302`) with `X-Robots-Tag: noindex, follow` and protocol-relative guard.
   - `server/src/modules/identity/google-oauth.ts`: `sanitizeGoogleNext()` (lines 28-53) trims, enforces `MAX_NEXT_LENGTH = 256`, rejects ASCII control chars (`<= 0x1f || === 0x7f`), requires `#/` prefix, collapses/strips slashes before checking `lower.startsWith('#/admin')`, preserves param casing for `#/learn/`, `#/package/`, `#/purchase/`, `#/assessment/`, and validates against `SAFE_STUDENT_RETURN`.
   - `client/src/features/identity/loginReturn.ts`: normalizes via `normalizeHash()`, rejects non-`#/` and `#/admin`, and validates against `SAFE_STUDENT_RETURN`.
2. **Routing Correctness & Edge Cases — PASS (Iteration 2 verified):**
   - Trailing slashes, duplicate slashes (`#//wallet//recharge//`), case insensitivity with preserved param/token casing (`#/learn/Aim-Course/?lesson=L1`, `#/reset-password/?token=AbC_123`), slash-less known routes (`#wallet`), aliases (`#/signin`, `#/signup`, `#/profile`, `#/packages`, `#/packages/:id`, `#/home`, `#/my-courses`, `#/my-learning`), strict single-segment param rejection (`#/learn/aim/extra` -> `not-found`), and zero circular imports between `routes.ts` and `seo/paths.ts` all **PASS**.
   - **DOM anchor `#main` fix verified:** `client/src/routes.ts:237,249` now sets `canonicalHash: normalizedInput.startsWith('#/') ? normalizedEffective : ''`, and `client/src/App.tsx:131` guards with `if (!rawHash || !normalizeHash(rawHash).startsWith('#/')) return;`. Regression test in `client/src/routes.test.ts:170-180` passes.
3. **Browser History & Loop Safety — PASS (Iteration 2 verified):**
   - Loop safety & history cleanliness: **PASS** — uses `replaceState` (no `pushState` pollution), terminates cleanly once `targetUrl === currentUrl`.
   - **Query string preservation fix verified:** `client/src/App.tsx:138-145` preserves `window.location.search` in `currentUrl` and `targetUrl` on same-path canonicalization (`?page=2`, `?q=...`, `?utm_source=...`), and clears `targetSearch` only when stripping a stale deep public path beneath a private hash route (`isStaleDeepPath === true`).
4. **Code Quality & Cleanliness — PASS:**
   - `git diff --check` exits `0`, zero BOM across all 11 files, minimal well-scoped diff, clean route table refactor in `client/src/routes.ts`.

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (`0` Blockers; open redirects, `#/admin`, `X-Robots-Tag`, and secret scan verified)
- [x] Zero defects, logic bugs, or unhandled edge cases (`0` Blockers, `0` Majors; both Iteration 1 Majors resolved and verified)
- [x] Zero duplication (DRY — minor pre-existing `SAFE_STUDENT_RETURN` cross-package mirror noted)
- [x] Clean, minimal, maintainable code/docs
- [x] Acceptance criteria & frontmatter complete (`ACCEPTED`)

## Resolved Findings (Iteration 1 -> Iteration 2)
| Severity | File / Section | Prior Defect | Iteration 2 Resolution |
| :--- | :--- | :--- | :--- |
| Major | `client/src/App.tsx:140-143` | `history.replaceState` dropped `window.location.search` on canonicalization. | **RESOLVED:** `currentSearch = window.location.search`, `targetSearch = isStaleDeepPath ? '' : currentSearch`, both included in `currentUrl` and `targetUrl`. |
| Major | `client/src/routes.ts:218,237,249` & `client/src/App.tsx:130-145` | Non-route DOM anchors (`#main`) on public SEO paths were overwritten with the public route hash. | **RESOLVED:** `canonicalHash` uses `normalizedInput.startsWith('#/') ? normalizedEffective : ''` at lines 237 & 249, `App.tsx:131` guards with `!normalizeHash(rawHash).startsWith('#/')`, and `routes.test.ts:170-180` verifies both `/ar/courses/python-101#main` and `/ar#main`. |

## Open Minor Findings (Non-Blocking)
| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `client/src/App.tsx:128-149` | No mounted component test covering `App.tsx`'s `useEffect` `replaceState` query-string preservation (no existing `App.test.tsx`). | Non-blocking follow-up: extract or cover via a small browser/E2E check when touching `App.tsx` routing next. |
| Minor | `server/src/modules/seo/router.ts:251-277` | Prefixed `/ar/packages/:id` and `/en/packages/:id` return `404` (missed by `packagesList` anchored with `$` and `unprefixed` lacking `(ar|en)/`), unlike `/packages/:id` -> `308 /ar/package/:id` and `/ar/packages` -> `308 /ar/courses`. | Non-blocking parity polish: handle `/^\/(?:(ar|en)\/)?packages\/([^/]+)$/i` redirecting `308` to `/${lang}/package/${id}` (preserving query string) and add a test in `seo-public.test.ts`. |
| Minor | `server/src/modules/seo/router.ts:237-250` | Trailing/duplicate-slash alias and private paths (e.g., `/ar/packages/`, `/wallet/`) take a 2-hop redirect (`308` strip slash -> `308`/`302` target); first hop removes `X-Robots-Tag`, second hop sets `noindex, follow` on private targets. | Non-blocking polish: acceptable as-is, or match `packagesList`/`privateMatch` before emitting the slash-normalization redirect for single-hop redirects. |
| Minor | `server/src/modules/identity/google-oauth.ts:25`, `client/src/features/identity/loginReturn.ts:5` | `SAFE_STUDENT_RETURN` uses `learn\/[^?#]+` (allows `/`), unlike `package/`, `purchase/`, and `assessment/` (`[^/?#]+`), so `#/learn/aim/extra` passes `sanitizeGoogleNext` even though `routes.ts` resolves it to `not-found`. Also mirrors the same regex across separate `server` and `client` packages. | Non-blocking follow-up: tighten `learn\/[^?#]+` to `learn\/[^/?#]+` in both packages together (unless multi-segment learn routes are planned). |
| Minor | `client/src/features/identity/loginReturn.ts:7-11` | `isSafeStudentReturn()` does not explicitly reject embedded ASCII control chars (`<= 0x1f || === 0x7f`), unlike `sanitizeGoogleNext()`, and `[^?#]+`/`[^/?#]+`/`[^#]*` allow `\r`/`\n`. Low client risk (`URLSearchParams` encodes; server validates). | Non-blocking hardening: add the same control-char check as `google-oauth.ts:32-35`. |
| Minor | `server/src/modules/seo/router.ts:278`, `server/src/modules/identity/google-oauth.ts:44-50` | Minor alias parity gap: `privateMatch` omits `my-courses`/`my-learning` and `sanitizeGoogleNext` omits student aliases (`profile`, `my-courses`, `my-learning`), both failing closed safely (`404` / `null`). | Non-blocking parity polish: add those aliases only if direct server-path or OAuth-`next` entry via alias names is desired. |
| Minor | `client/src/routes.ts` | File uses LF line endings while all 10 other modified files preserve CRLF, triggering a harmless git autocrlf warning on `diff`. | Non-blocking cleanup: leave as-is or normalize line endings via `.gitattributes`. |
