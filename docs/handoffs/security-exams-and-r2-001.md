---
owner: role-security-risk
status: approved
inputs:
  - PROJECT.md
  - docs/04-risk/risk-register.md
  - docs/05-test/test-report-exams-and-r2-audit-001.md
version: 1.0
date: 2026-12-30
---

# Security & Risk Review: `32f4c1b..89d2eb8` (`exams-and-r2-001`)

- **Verdict:** **`APPROVED`** *(0 Blocker / Critical / High findings; 6 Minor defense-in-depth hardening items)*
- **Scope:** Independent read-only STRIDE & OWASP review of commits `32058c6`, `4dbebe7`, `5f7d72e`, `1df88ce`, and `89d2eb8`.
- **Automated Scans:**
  - `gitleaks git . --config .gitleaks.toml --log-opts='32f4c1b..89d2eb8' --no-banner --redact`: **`0` leaks** (`EXIT:0`)
  - `npm --prefix client audit --omit=dev --audit-level=high`: **`0` vulnerabilities** (`EXIT:0`)
  - `node scripts/audit-server-prod.mjs`: **PASS** (`EXIT:0`, only dated allowlisted CLI-only `GHSA-7589-6fvf-x4pw`)

## STRIDE & OWASP Verified Controls
1. **Direct-to-R2 Presigned Uploads:** Prefix-bound to authenticated `studentId` (`recharge-proofs/${studentId}/...`, `essay-answers/${studentId}/${assessmentId}/...`), Content-Type & 5 MiB size enforced, serving routes send `CSP: default-src 'none'; sandbox` + `X-Content-Type-Options: nosniff` + `Cache-Control: no-store`, and cleanup strictly guards `state: 'PENDING'`.
2. **Comprehensive Exams Authorization & Isolation:** Admin endpoints mounted under `/admin/exams` (`requireAuth`, `requireAdmin`, covered by Cloudflare Access `RISK-02`). Student endpoints enforce `req.user.id` ownership. Rate-limit scopes (`exam-purchase`, `exam-start`, `exam-draft`, `exam-submit`, `admin-exam-write`) are registered in `rate-limit-scopes.ts:88-107` and applied.
3. **Wallet & Coupon Safety:** `purchaseComprehensiveExam` locks `wallet:${studentId}`, `exam-purchase:${examId}:${studentId}`, and `coupon:${couponCode}`, clamps `finalPricePiastres` with `Math.max(0, ...)`, uses conditional coupon redemption increment, and runs compensating rollback on failure.
4. **Zero Answer-Key Leakage:** `publicExamContent` strips answers/explanations, hashes matching right-side IDs per attempt, and `redactResultForStudent` gates results on `state !== 'IN_PROGRESS'` and `isResultReleased`.
5. **Leaderboard / Honor Roll Privacy:** Public callers receive only `rank`, `displayName`, `governorate`, `scorePercent`, `earnedPoints`, `totalPoints`, `timeSpentSeconds`, and `submittedAt` (zero email/phone/IDs). `HonorRollPoster.ts` uses Canvas 2D `fillText()`; `CodeBlockView.tsx` uses pure React JSX text nodes.
6. **Injection & Load-Test Hygiene:** `at-risk.ts` uses parameterized `Prisma.sql`; `exports.ts` and `exams/service.ts` neutralize CSV formula injection; `scripts/load-test/*` contain zero production secrets or `fayqedu.com` defaults.

## Minor Defense-in-Depth Findings

| Severity | Risk | Location | Defect | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **Minor** | Medium | `server/src/modules/exams/routes.ts:157-174` | `GET /exams/:id/question-image` does not verify `exam.status === 'PUBLISHED'` or student access/attempt. | Enforce `ADMIN` or `evaluateStudentExamAccess` / existing attempt for `examId`. |
| **Minor** | Medium | `server/src/modules/exams/service.ts:983-984` | `adminSaveExam` does not reject `NaN`/`Infinity`/>`MAX_SAFE_INTEGER` for `pricePiastres` (negative debit blocked by `purchase.ts:109`). | Strictly validate with `Number.isSafeInteger(n) && n >= 0` and max bound. |
| **Minor** | Low | `server/src/modules/wallet/recharge/service.ts:179`, `assessments/service.ts:280,403` | Missing/empty `head.contentType` passes MIME checks (mitigated on serve by `nosniff` + sandbox CSP). | Fail closed on missing or mismatched `head.contentType`. |
| **Minor** | Low | `server/src/modules/exams/service.ts:597-617` | `submitExamAttempt` silently ignores missing/`DELETE`-state `MaterialObject` rows. | Throw `400` if `objects.length !== uniqueImageKeys.length`. |
| **Minor** | Low | `server/src/modules/exams/routes.ts:124-140`, `service.ts:707` | Public `GET /catalog/exams/:slug/leaderboard` has no `rateLimit` and triggers write-side `finalizeExpiredExamAttempts`. | Attach `RL_PUBLIC` and move write-side finalization off unauthenticated GETs. |
| **Minor** | Low | `server/src/modules/wallet/recharge/service.ts:48-51` | `isValidDirectProofKey` interpolates `studentId` into `new RegExp(...)` without escaping. | Use `key.startsWith(...)` + static regex on filename segment. |
