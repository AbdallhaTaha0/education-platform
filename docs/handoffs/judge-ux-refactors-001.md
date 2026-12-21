---
owner: role-judge
status: approved
inputs:
  - docs/status/BACKLOG.md
version: 1.1
date: 2026-12-21
---

# Judge Verdict: `T-021` (2-Step Google Registration & Consistent "Open course" Ownership UX)

- **Verdict:** **`ACCEPTED`**
- **Iteration:** `2` (max 3 before Tier 2 Owner escalation)
- **Reviewed Artifacts / Files:**
  - `client/src/features/identity/pages/RegisterPage.tsx`
  - `client/src/features/identity/pages/RegisterPage.test.ts`
  - `client/src/features/catalog/hooks/useOwnedCourseIds.ts`
  - `client/src/features/catalog/hooks/useOwnedCourseIds.test.ts`
  - `client/src/features/catalog/components/CourseCard.tsx`
  - `client/src/features/catalog/components/CourseCard.test.ts`
  - `client/src/features/catalog/pages/PublicCatalogPage.tsx`
  - `client/src/features/home/components/HomeCourseCarousel.tsx`
  - `client/src/features/catalog/pages/OfferPage.tsx`
  - `client/src/features/purchase/pages/PurchasePage.tsx`
  - Cross-checked context: `client/src/features/home/styles/homeLanding.css`, `client/src/styles.css`, `client/src/components/ui/Notice.tsx`, `client/src/features/purchase/api/client.ts`, `client/src/features/purchase/types/models.ts`, `server/src/modules/identity/service.ts`, `server/src/modules/wallet/routes/student.ts`, `server/src/modules/wallet/purchase/service.ts`, `wrangler.toml`.
  - Source files, `STATUS.md`, and `BACKLOG.md` untouched by `role-judge`.
- **Checks Executed Independently by `role-judge` (Iteration 2):**
  - `git -C F:/Work/projects/education-platform status --short` & `diff` -> clean scope across the 6 modified and 4 untracked source/test files (plus this verdict file).
  - `git -C F:/Work/projects/education-platform diff --check` -> **exit `0`** (zero conflict markers or trailing whitespace errors).
  - `client`: `npm run typecheck` -> **exit `0`**.
  - `client`: `npm test` -> **exit `0`**, **`62/62` Vitest files (`500/500` tests)** + `8/8` `patch-braces` + `2/2` `patch-dashjs` (`10/10` patch tests).
  - `client`: `npm run build:cloudflare` -> **exit `0`** (client `281` modules, SSR `284` modules).
  - `wrangler deploy --config wrangler.toml --dry-run` -> **exit `0`** (temp outdir cleaned afterward).
  - Secret scan (`gitleaks dir` on all 10 source/test files + `gitleaks stdin` on full `48.20 KB` `git diff`, using `.gitleaks.toml`) -> **exit `0`**, **`0` leaks found** in every file and in the diff.
  - Encoding check on all Iteration 2 changed files -> **all `BOM=false`** (modified files preserve repo CRLF; 4 new files are LF).

## Iteration 1 Rework Resolution
| Prev Severity | Finding | Iteration 2 Verification |
| :--- | :--- | :--- |
| Major | Dark-mode CSS specificity bug on `HomeCourseCarousel.tsx:277` (`.hl-media-pill`) | **RESOLVED:** Dropped `.hl-media-pill` and reused the Tailwind pill classes matching `CourseCard.tsx:38` (`border-success-fg/40 bg-success-bg/95 text-success-fg`); `[data-theme=dark] .hl-media-pill` can no longer override it. |
| Major | Missing test coverage for `useOwnedCourseIds.ts` & `RegisterPage` Step 1/2 | **RESOLVED:** Extracted pure `activeCourseIdsFromSubscriptions` tested in `useOwnedCourseIds.test.ts` (`2/2` pass: active, open-ended `null` expiry, expired, exact boundary, future `startsAt`); expanded `RegisterPage.test.ts` (`4/4` pass: loading skeleton, Step 1 Google gate hiding form/`#reg-email`, Step 2 `dir="ltr"` verified pill + `Change` link omitting `#reg-email`, disabled-Google fallback). |
| Minor | `HomeCourseCarousel.tsx` CTA `<a>` missing `aria-label` | **RESOLVED:** Lines `318-321` add bilingual `aria-label` with localized course title. |
| Minor | Duplicated subscription active check missing `startsAt <= now` in `OfferPage` & `PurchasePage` | **RESOLVED:** Both `OfferPage.tsx:70` and `PurchasePage.tsx:173` now reuse `activeCourseIdsFromSubscriptions`. |
| Minor | Brief Step 2 fallback flash before `/auth/google/status` resolves | **RESOLVED:** `googleStatusLoaded` flag renders an `aria-busy="true"` loading skeleton until fetch completes (with graceful error fallback). |
| Minor | `PurchasePage.tsx:356` receipt CTA copy/URL mismatch | **RESOLVED:** Lines `351-353` now say `Open course` / `افتح الكورس` and navigate to `#/learn/${encodeURIComponent(courseMeta?.slug || receipt.courseId)}`. |

## Audit Checklist
- [x] Best practices & `company/standards/*` compliance
- [x] Zero unmitigated security, privacy, or operational risk (`0` secret leaks; no passwords/PII in browser storage; `encodeURIComponent` on all `#/learn/` links; hardcoded same-origin `/api/auth/google/start`; `useOwnedCourseIds` skips requests for `anonymous`/`loading`/`ADMIN`)
- [x] Zero defects, logic bugs, or unhandled edge cases (`0` Blockers, `0` Majors)
- [x] Zero duplication (DRY — `activeCourseIdsFromSubscriptions` shared across `useOwnedCourseIds`, `OfferPage`, and `PurchasePage`)
- [x] Clean, minimal, maintainable code/docs (minimal optional `initialGoogleState` test prop with zero caller impact)
- [x] Acceptance criteria & frontmatter complete (`ACCEPTED`)

## Findings
| Severity | File / Section | Defect | Required Fix |
| :--- | :--- | :--- | :--- |
| Minor | `client/src/features/identity/pages/RegisterPage.tsx:201` | Header subtitle briefly displays fallback copy (`Fields marked with * are required.`) while `!googleStatusLoaded` before `/auth/google/status` resolves. | Non-blocking polish: gate the subtitle on `googleStatusLoaded` (or show `t.loading`) in a future edit. |
| Minor | `client/src/features/identity/pages/RegisterPage.tsx:113-118` | Defensive `if (googleEnabled && !googleVerifiedEmail)` guard inside `submit()` is unreachable once Step 1 hides the `<form>`. | Harmless defense-in-depth; keep as-is. |
| Minor | `client/src/features/catalog/hooks/useOwnedCourseIds.test.ts` | Tests cover the extracted pure helper `activeCourseIdsFromSubscriptions`, not a mounted hook verifying a `fetchMySubscriptions` spy is uncalled for `anonymous`/`loading`/`ADMIN` (guard verified by inspection at `useOwnedCourseIds.ts:26-32`). | Non-blocking follow-up if a DOM test environment is later added to `client`. |
