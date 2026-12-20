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
version: 1.1
date: 2026-12-20
---

# Project Status: education-platform (FAYQ)

- **Stage:** Production — Security Hardening Release (`RISK-01`–`RISK-12`)
- **Health:** On Track (All code, CI, backup, and privacy remediations verified and `role-judge` `ACCEPTED`; 3 one-time Owner dashboard/secret activations remain post-deploy)
- **Last Updated:** 2026-12-20

## Done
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

## In Progress
- None (release deployed and verified live).

## Blocked
- None.

## Decisions Needed
- None (all Tier 2 & Tier 3 decisions approved in `D-004`–`D-006`).

## Post-Deploy Owner Activations (One-Time, Zero Outage)
- **`RISK-03`:** Run `npx --prefix server wrangler secret put PASSWORD_PEPPER --config wrangler.toml` (`>= 32` chars).
- **`RISK-01`:** Provision isolated `fayq-db-backups-prod` R2 bucket + set GitHub secret `D1_BACKUP_AGE_PUBLIC_KEY` (`docs/07-operations/d1-backup-restore-runbook.md`).
- **`RISK-02`:** Enable Cloudflare Access Zero Trust MFA policy on `fayqedu.com/api/admin/*` (`docs/07-operations/admin-mfa-cloudflare-access.md`).
