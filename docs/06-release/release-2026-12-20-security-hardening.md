---
owner: role-devops-sre
status: approved
inputs:
  - PROJECT.md
  - wrangler.toml
  - docs/status/decision-log.md
  - docs/04-risk/risk-register.md
  - docs/04-risk/threat-model.md
  - docs/05-test/build-verification-report.md
version: 1.0
date: 2026-12-20
---

# Release Plan & Checklist: Security & Privacy Hardening (`2026-12-20`)

- **Branch:** `security/hardening-risk-01-12` -> merged to `main` (pushed to private `origin/main` ONLY so `deployment` branch CI does not double-deploy)
- **Target Production:** `https://fayqedu.com` via local `npx --prefix server wrangler deploy --config wrangler.toml`
- **Owner Authorization:** Explicit Tier 2 (`D-004`) + Tier 3 (`D-006`) approval in active session (`2026-12-20`), gated on `role-judge` `ACCEPTED`.

## 1. Release Scope (`RISK-01`–`RISK-12`)
- **CI & Backups (`RISK-01`, `RISK-04`):** Removed unencrypted `pre-deploy-d1-backup` CI artifact; switched `d1-backup.yml` to daily `age`-encrypted isolated R2 backups (fail-closed); patched `semver` (`GHSA-rfgr-cjwv-66j6`); restored CI High/Critical prod audit gate (`scripts/audit-server-prod.mjs`).
- **Auth & Cryptography (`RISK-02`, `RISK-03`, `RISK-12`):** Disabled Admin Google OAuth (`403 ADMIN_GOOGLE_LOGIN_DISABLED` -> `/#/login?google=disabled`); added optional `PASSWORD_PEPPER` (`$pbkdf2-sha256-p1$`) with backward-compatible login rehash; added optional `AUTH_JWT_SECRET_PREVIOUS` for zero-downtime JWT key rotation.
- **Privacy & Auditability (`RISK-05`, `RISK-10`, `RISK-11`):** Added audited step-up `POST /admin/students/:studentId/anonymize` scrubbing PII & R2 proofs/essay photos while preserving append-only financial ledgers; unified public registration conflicts to `409 REGISTRATION_CONFLICT`; replaced silent audit `.catch()` handlers with structured `audit_write_failed` logging.
- **Edge & Realtime Hardening (`RISK-06`, `RISK-07`, `RISK-08`, `RISK-09`):** Scoped `.gitleaks.toml` (0 leaks); reconciled repo `AGENTS.md` with live Cloudflare + D1 `$transaction(fn)` DO-lock guardrails; narrowed `HTML_CSP` across `_headers`, `nginx.conf`, and `seo/router.ts`; moved WebSocket CSRF out of query string into `Sec-WebSocket-Protocol` (`fayq.realtime`, `fayq.csrf.<token>`).
- **Schema / Migrations:** **Zero** D1 schema migrations required for this release.

## 2. Pre-Deploy Verification Gate
- [x] `npm --prefix client run typecheck` + `build:cloudflare` (`exit 0`)
- [x] `npm --prefix client test` (`10/10` patch + `58/58` Vitest / `473/473` tests)
- [x] `npm --prefix server run build` + `typecheck` (`exit 0`)
- [x] `npm --prefix server run test:unit` (`66/66` files / `906/906` tests)
- [x] Server D1 integration suite (`4/4` files / `22/22` tests)
- [x] `node --test scripts/audit-server-prod.test.mjs` (`6/6`) + `node scripts/audit-server-prod.mjs` (`exit 0`) + client prod audit (`0` vulns)
- [x] `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` (clean)
- [x] `gitleaks dir` clean (`no leaks found`, `exit 0`) + `0` forbidden secret files
- [x] Independent `role-code-reviewer` sign-off (`APPROVED`, 0 Blockers / 0 Majors / 0 open Minors)
- [x] Independent `role-security-risk` release sign-off (`APPROVED`)
- [x] Mandatory `role-judge` `ACCEPTED` verdict (`docs/handoffs/judge-release-001.md`)

## 3. Deployment & Post-Deploy Smoke Checks (Completed `2026-12-20`)
1. Merged `security/hardening-risk-01-12` into `main` (`0939384`, `c5f20e5`) and pushed `origin/main` (private repo confirmed in `D-005`).
2. Deployed with local Wrangler (`npx --prefix server wrangler deploy --config wrangler.toml`):
   - **Worker Version ID:** `6151fd63-855c-44ce-bdf4-a96ce80d78cd` (`109 ms` startup, `37` updated static assets uploaded).
3. Verified live production endpoints:
   - `GET https://fayqedu.com/ar` -> `HTTP 200` + narrowed `Content-Security-Policy` (`'wasm-unsafe-eval'` absent, exact R2/Cloudflare Insights origins).
   - `GET https://fayqedu.com/api/health/ready` -> `HTTP 200` (`status: "ready"`, D1 `33ms`, KV `39ms`).
   - `GET https://fayqedu.com/api/catalog/courses` -> `HTTP 200` (`1,383` bytes).

## 4. Rollback Plan
Because this release adds **zero D1 schema migrations** and maintains backward compatibility for existing password hashes and JWTs:
- **Immediate Edge Rollback (< 30 seconds):**
  `npx --prefix server wrangler rollback --config wrangler.toml`
  (or redeploy previous commit `1b991ca` via `git checkout 1b991ca` -> `build:cloudflare` -> `wrangler deploy`).
- **Rollback Verification:** Re-run the 3 live smoke checks (`https://fayqedu.com/ar`, `/api/health/ready`, `/api/catalog/courses`) and confirm `HTTP 200`.

## 5. Post-Deploy Owner Dashboard Actions (One-Time, Zero Outage)
The Worker deploys safely before these secrets/policies are added:
1. **Activate Password Pepper (`RISK-03`):** Run `npx --prefix server wrangler secret put PASSWORD_PEPPER --config wrangler.toml` with a 32+ char random secret (all existing logins continue working and transparently upgrade to `$pbkdf2-sha256-p1$`).
2. **Enable Encrypted Daily D1 Backups (`RISK-01`):** Follow `docs/07-operations/d1-backup-restore-runbook.md` (create isolated `fayq-db-backups-prod` R2 bucket + set GitHub secret `D1_BACKUP_AGE_PUBLIC_KEY`).
3. **Enable Admin MFA at Edge (`RISK-02`):** Follow `docs/07-operations/admin-mfa-cloudflare-access.md` (Cloudflare Access Zero Trust policy on `fayqedu.com/api/admin/*`).
