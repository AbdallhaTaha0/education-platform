---
owner: role-pm
status: approved
inputs:
  - PROJECT.md
  - docs/status/decision-log.md
  - docs/03-architecture/adr/adr-0001-password-hashing-pbkdf2-pepper.md
  - docs/04-risk/threat-model.md
  - docs/04-risk/risk-register.md
  - docs/06-release/release-2026-12-20-security-hardening.md
version: 1.0
date: 2026-12-20
---

# Handoff: Security Hardening Code & Release Gate (`release-001`)

- **From:** `role-pm` (integrating deliverables from `role-backend`, `role-frontend`, `role-devops-sre`, `role-architect`, `role-security-risk`, and `role-qa`)
- **To:** `role-code-reviewer` + `role-security-risk` -> `role-judge` (Code + Release Gate)
- **Branch:** `security/hardening-risk-01-12` (based on `main @ 1b991ca`)
- **Artifacts & Changes Produced:**
  - `RISK-01`: `.github/workflows/ci-deploy.yml`, `.github/workflows/d1-backup.yml`, `docs/07-operations/d1-backup-restore-runbook.md`
  - `RISK-02`: `server/src/modules/identity/service.ts`, `server/src/modules/identity/routes.ts`, `docs/07-operations/admin-mfa-cloudflare-access.md`
  - `RISK-03`: `docs/03-architecture/adr/adr-0001-password-hashing-pbkdf2-pepper.md`, `server/src/config.ts`, `server/src/worker.ts`, `server/src/modules/identity/password.ts` + callers, `.env.example`
  - `RISK-04`: `server/package-lock.json` (`semver` patched), `scripts/audit-server-prod.mjs`, `scripts/audit-server-prod.test.mjs`, `.github/workflows/ci-deploy.yml`
  - `RISK-05`: `server/src/modules/identity/profile.ts`, `server/src/modules/identity/routes.ts`, `server/src/infra/rate-limit-scopes.ts`, `server/src/app.ts`
  - `RISK-06` & `RISK-07`: `.gitleaks.toml`, `AGENTS.md`
  - `RISK-08`: `client/public/_headers`, `client/nginx.conf`, `server/src/modules/seo/router.ts`
  - `RISK-09`: `client/src/features/notifications/realtime.ts`, `server/src/modules/notifications/realtime-do.ts`
  - `RISK-10`: `server/src/modules/identity/service.ts`, `client/src/locales/{ar,en}.ts`
  - `RISK-11`: `server/src/modules/catalog/audit.ts` + all audit write callers
  - `RISK-12`: `server/src/config.ts`, `server/src/worker.ts`, `server/src/modules/identity/tokens.ts`, `server/src/modules/notifications/realtime-do.ts`, `docs/04-risk/threat-model.md`
  - Release Plan: `docs/06-release/release-2026-12-20-security-hardening.md`
- **Definition of Done Evidence (Unified Post-Integration Run):**
  - `client`: `typecheck` PASS, `build:cloudflare` PASS, `test` PASS (`10/10` patch + `58/58` Vitest / `473/473` tests), `audit --omit=dev --audit-level=high` (`0` vulns)
  - `server`: `build` PASS, `typecheck` PASS, `test:unit` PASS (`66/66` files / `906/906` tests), D1 integration PASS (`4/4` files / `22/22` tests), `node scripts/audit-server-prod.mjs` PASS (`6/6` unit tests)
  - `wrangler deploy --dry-run`: PASS
  - `gitleaks dir`: PASS (`no leaks found`)
  - Independent `role-code-reviewer` sign-off: `APPROVED` (`0` Blockers / `0` Majors / `0` open Minors)
  - Independent `role-security-risk` release sign-off: `APPROVED`
- **Open Operational Dependencies (Post-Deploy One-Time Owner Setup):**
  - `wrangler secret put PASSWORD_PEPPER` (safe zero-outage activation after deploy)
  - Isolated `fayq-db-backups-prod` R2 bucket + `D1_BACKUP_AGE_PUBLIC_KEY` GitHub secret
  - Cloudflare Access Zero Trust policy on `fayqedu.com/api/admin/*`
