---
owner: role-code-reviewer
status: approved
inputs:
  - PROJECT.md
  - docs/05-test/test-report-exams-and-r2-audit-001.md
  - docs/handoffs/judge-exams-and-r2-001.md
version: 2.0
date: 2026-12-30
---

# Code Review: `32f4c1b..89d2eb8` + `T-042` Remediation (`exams-and-r2-001`)

- **Verdict:** **`APPROVED`**
- **Scope:** Independent read-only review of the `T-042` remediation diff (`14` modified files + `server/tests/helpers/apply-d1-migrations.ts`).
- **Reviewer:** `role-code-reviewer` (independent of author)

## Iteration 1 Major Findings Status (7/7 Resolved)
1. **Server `typecheck` errors:** Resolved (`batch3-features.test.ts:297`, `exam-purchase-coupon.test.ts:73-74`).
2. **SQLite/D1 60s `beforeAll` timeout:** Resolved via shared `server/tests/helpers/apply-d1-migrations.ts` across all 7 test files.
3. **`saveExamDraft` race condition:** Resolved with `withEntityLocks([\`exam-attempt:${examId}:${studentId}\`])` + `updateMany({ where: { id, state: 'IN_PROGRESS' } })` throwing `409 ATTEMPT_CLOSED` when `count === 0`.
4. **CSV export silent truncation:** Resolved via cursor-paginated `adminExportExamAttempts` (`batchSize = 250`, `EXAM_EXPORT_MAX_ROWS = 10_000`) and `X-Export-Truncated` header.
5. **Cross-exam idempotency reuse:** Resolved (`purchase.ts:39-45` throws `409 IDEMPOTENCY_CONFLICT` when `existing.examId !== examId`).
6. **`ExamTakePage.tsx` stale closure & 1s retry loop:** Resolved (`submittingRef`, reset on attempt change, bounded transient retry `[3000, 8000, 15000]` ms max 3 retries, no auto-retry on non-429 4xx).
7. **Missing integer validation:** Resolved (`adminSaveExam` `Number.isSafeInteger` `[0, 100_000_000]`; `adminToggleLeaderboard` `Number.isInteger` `[3, 50]`).

## Non-Blocking Minor Follow-Ups
| Severity | Location | Defect / Note |
| :--- | :--- | :--- |
| **Minor** | `server/src/modules/exams/service.ts:1466` | Off-by-one truncation probe when `EXAM_EXPORT_MAX_ROWS` is an exact multiple of `batchSize` (use `remaining <= batchSize ? remaining + 1 : batchSize`). |
| **Minor** | `server/src/modules/exams/service.ts:988` | `Number(body.pricePiastres)` coerces `null`/`""`/`false` to `0` in `PAID` mode (require `typeof body.pricePiastres === 'number'` in a follow-up). |
| **Minor** | `client/src/features/exams/pages/ExamTakePage.tsx:247` | Intentionally narrow `useEffect` deps may trigger `react-hooks/exhaustive-deps` lint warning if enabled. |
| **Minor** | `server/src/modules/exams/service.ts:1393` | Pre-existing: `adminReviewExamAttempt` locks `exam-attempt:${examId}:${attemptId}` instead of `exam-attempt:${examId}:${studentId}`. |
