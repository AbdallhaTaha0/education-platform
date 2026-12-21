---
owner: role-pm
status: approved
inputs:
  - PROJECT.md
  - docs/01-requirements/product-brief.md
  - docs/03-architecture/system-overview.md
  - docs/04-risk/risk-register.md
  - docs/05-test/build-verification-report.md
  - docs/handoffs/judge-onboarding-001.md
  - docs/handoffs/judge-release-001.md
version: 1.1
date: 2026-12-20
---

# Project Backlog: education-platform (FAYQ)

| ID | Task | Owner | Depends On | Acceptance Criteria | Judge Verdict | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T-001 | Build project and execute full CI verification suite (client, server, D1 integration, Wrangler dry-run, audits) | `role-qa` / `role-devops-sre` | Clone | Zero build/typecheck/test failures; evidence recorded in `docs/05-test/build-verification-report.md` | ACCEPTED (`judge-onboarding-001.md`) | Done |
| T-002 | Capture authoritative product & functional baseline from codebase | `role-ba` / `role-sa` | Clone | `docs/01-requirements/product-brief.md` complete with roles, modules, state machines, and flags | ACCEPTED (`judge-onboarding-001.md`) | Done |
| T-003 | Document live Cloudflare Workers + D1/R2/KV/DO architecture & data baseline | `role-architect` / `role-data-engineer` | Clone | `docs/03-architecture/system-overview.md` covers topology, 54-model schema, migrations `0001..0011`, and legacy vs active map | ACCEPTED (`judge-onboarding-001.md`) | Done |
| T-004 | Complete STRIDE threat model & baseline risk register | `role-security-risk` | Clone | `docs/04-risk/risk-register.md` documents verified controls, STRIDE, and scored `RISK-01`..`RISK-12` | ACCEPTED (`judge-onboarding-001.md`) | Done |
| T-005 | Set up Company OS project charter, status, backlog, decision log, and pass `role-judge` onboarding gate | `role-pm` -> `role-judge` | T-001..T-004 | `PROJECT.md`, `STATUS.md`, `BACKLOG.md`, `decision-log.md`, and `docs/handoffs/judge-onboarding-001.md` (`ACCEPTED`) | ACCEPTED (`judge-onboarding-001.md`) | Done |
| T-006 | Remediate `RISK-01` (Critical): encrypt D1 backups, remove unencrypted GitHub Artifact SQL dumps, isolate backup R2 bucket, move to daily cadence + restore runbook | `role-devops-sre` + `role-security-risk` | `D-004` | Zero unencrypted prod SQL artifacts in CI; fail-closed `age`-encrypted daily backup workflow + `scripts/backup-d1.ps1` + restore runbook | ACCEPTED (`judge-release-001.md`) | Done (Owner ops pending) |
| T-007 | Remediate `RISK-02` (High): block Admin Google OAuth & provide Cloudflare Access Zero Trust MFA runbook | `role-backend` + `role-security-risk` | `D-004` | Admin Google OAuth returns `403 ADMIN_GOOGLE_LOGIN_DISABLED` (tested); Cloudflare Access runbook published | ACCEPTED (`judge-release-001.md`) | Done (Owner ops pending) |
| T-008 | Resolve `RISK-03` (High): write Password Hashing ADR (`adr-0001`) and implement backward-compatible `PASSWORD_PEPPER` + CAS login rehash | `role-architect` + `role-backend` | `D-004` | `adr-0001` approved; `$pbkdf2-sha256-p1$` + CAS rehash verified by unit tests | ACCEPTED (`judge-release-001.md`) | Done (Owner secret pending) |
| T-009 | Remediate `RISK-04` (High): patch `semver` (`GHSA-rfgr-cjwv-66j6`) and restore CI High/Critical prod audit gate with dated CLI-only allowlist | `role-devops-sre` + `role-backend` | `D-004` | `semver@7.8.6` patched; `scripts/audit-server-prod.mjs` fails closed (`6/6` tests) and runs in CI | ACCEPTED (`judge-release-001.md`) | Done |
| T-010 | Remediate `RISK-06` (Medium): confirm `AbdallhaTaha0/education-platform` GitHub privacy (`D-005`) and configure scoped `.gitleaks.toml` | `role-pm` + `role-security-risk` | `D-005` | Owner confirmed Private; `gitleaks dir` exits `0` (`no leaks found`) | ACCEPTED (`judge-release-001.md`) | Done |
| T-011 | Reconcile stale repo root `AGENTS.md` and `RISK-07` (document mandatory D1 DO-lock + compensating-write pattern for `$transaction(fn)`) | `role-pm` + `role-architect` | T-005 | Repo `AGENTS.md` aligns with `wrangler.toml`, Company OS, and D1 `$transaction(fn)` guardrail | ACCEPTED (`judge-release-001.md`) | Done |
| T-012 | Harden `RISK-08`–`RISK-12` (tighter `HTML_CSP`, WS CSRF via `Sec-WebSocket-Protocol`, `REGISTRATION_CONFLICT`, `audit_write_failed` logging, `AUTH_JWT_SECRET_PREVIOUS`) & extract `docs/04-risk/threat-model.md` | `role-backend` + `role-frontend` + `role-security-risk` | `D-004` | All 5 hardenings implemented, cross-verified, tested; `threat-model.md` approved | ACCEPTED (`judge-release-001.md`) | Done |
| T-013 | Remediate `RISK-05` (Medium / Tier 2 Privacy): implement audited step-up `POST /admin/students/:studentId/anonymize` scrubbing PII & R2 proofs/essay photos while preserving financial ledgers | `role-backend` + `role-security-risk` | `D-004` | 5-step D1 crash-safe anonymization implemented & covered by unit + D1 integration tests | ACCEPTED (`judge-release-001.md`) | Done |
| T-014 | Author PRD & acceptance criteria for Auto-Linked Pre-Creation Course Packages (3 monthly academic-metadata slots, presale, auto-binding on course publish, optional admin override) | `role-ba` | Owner intake | `docs/01-requirements/auto-linked-packages-prd.md` complete with user stories, bilingual rules, backward-compatibility rules, and testable ACs | ACCEPTED (`judge-spec-001.md`) | Done |
| T-015 | Author functional spec (state transitions, auto-linking algorithm, presale entitlement provisioning, edge cases) and threat/risk review for Auto-Linked Packages | `role-sa` + `role-security-risk` | T-014 | `docs/02-specs/auto-linked-packages-spec.md` & `docs/04-risk/auto-linked-packages-risk.md` audited and `ACCEPTED` by `role-judge` | ACCEPTED (`judge-spec-001.md`) | Done |
| T-016 | Author ADR, API contract, and D1 forward-only migration design (`0012`) for Auto-Linked Packages; pass design security & `role-judge` gates | `role-architect` + `role-data-engineer` + `role-security-risk` | T-015 | `adr-0002`, `auto-linked-packages-api.md`, `auto-linked-packages-migration.md` audited and `ACCEPTED` by `role-judge`; Tier 2 Decision Request submitted to Owner | ACCEPTED (`judge-design-001.md`) | Done |
| T-017 | Implement backend schema migration (`0012`), auto-linking service, publish hook, presale purchase/fulfillment, student dashboard upcoming slots, and unit + D1 integration tests | `role-backend` | `D-007` (Tier 2) | All backend ACs met, D1 crash-safe with DO locks, zero regressions across unit & D1 integration suites | ACCEPTED (`judge-packages-001.md`) | Done |
| T-018 | Implement bilingual Admin package creation/editing (academic metadata + 3 teaching months + optional override) and Student/Public package cards, detail page, and dashboard upcoming-slot UI + tests | `role-frontend` | `D-007` (Tier 2) | Admin can create packages before courses exist; public/student UI renders bound & upcoming slots cleanly in AR/EN; client tests & Cloudflare build pass | ACCEPTED (`judge-packages-001.md`) | Done |
| T-019 | Execute independent code review, QA test plan/suite, security check (`secret-scan.ps1`), and final `role-judge` audit for Auto-Linked Packages | `role-code-reviewer` + `role-qa` + `role-security-risk` -> `role-judge` | T-017, T-018 | `role-code-reviewer` APPROVED, QA report PASS, security check PASS, `role-judge` `ACCEPTED` | ACCEPTED (`judge-packages-001.md`) | Done |
| T-020 | Implement guarded hard-delete (`DELETE /admin/catalog/packages/:id` + Admin UI) allowing delete only when `PackagePurchase` count is `0` (`409 PACKAGE_HAS_PURCHASES` otherwise) | `role-backend` + `role-frontend` -> `role-judge` | `D-008` | Locked on `package:{id}`, `PACKAGE_DELETED` audit, cache purge, bilingual Delete button/dialog gated on `existingPurchaseCount === 0`, tests & builds green | ACCEPTED (`judge-package-delete-001.md`) | Done (Deploy pending Tier 3) |
