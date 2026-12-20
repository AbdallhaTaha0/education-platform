---
owner: role-pm
status: approved
inputs:
  - PROJECT.md
  - docs/04-risk/risk-register.md
version: 1.0
date: 2026-12-20
---

# Project Decision Log: education-platform (FAYQ)

| ID | Date | Tier | Decision | Rationale | Approved By | Reference |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | 2026-12-20 | Tier 1 | Clone `AbdallhaTaha0/education-platform` (`main @ 1b991ca`) into `projects/education-platform/`, set repo-local Git identity, and onboard with Company OS documentation (`PROJECT.md`, `docs/status/*`, specialist baselines) without modifying application source code or pushing commits | Establishes canonical Company OS state, verified build/test baseline, and full architectural/functional/security visibility before any feature or remediation work | `role-pm` (Owner requested onboarding) | `PROJECT.md`, `docs/handoffs/onboarding-001.md` |
| D-002 | 2026-12-20 | Tier 1 | Treat live Cloudflare Workers + D1 + R2 + KV + DO codebase (`wrangler.toml`, `server/src/worker.ts`, `server/migrations/`) as authoritative over legacy repo `AGENTS.md` and pre-Cloudflare docs in `reports-and-markdown-files/` | Prevents agents from acting on superseded Docker/PostgreSQL/external-DRM instructions while preserving historical records untouched until reconciled in `T-011` | `role-pm` | `docs/03-architecture/system-overview.md` |
| D-003 | 2026-12-20 | Tier 2 | Escalate 5 baseline security/privacy findings (`RISK-01` Critical D1 backup exposure, `RISK-02` High Admin MFA, `RISK-03` High PBKDF2 100k password hashing deviation, `RISK-04` High CI audit downgrade, `RISK-05` Medium PII erasure policy) to Owner before modifying production security/privacy/CI controls | Per `company/policy/permissions-and-escalation.md`, all High/Critical risks and auth/security/privacy/PII/CI policy changes require explicit Owner approval | Approved via `D-004` | `docs/04-risk/risk-register.md`, `docs/status/STATUS.md` |
| D-004 | 2026-12-20 | Tier 2 | Owner approved recommended Option A for all 5 security/privacy findings (`RISK-01` encrypted daily isolated R2 backups & remove CI SQL artifact; `RISK-02` block Admin Google OAuth + Cloudflare Access Zero Trust policy; `RISK-03` ADR exception for Workers PBKDF2 100k + backward-compatible `PASSWORD_PEPPER` secret; `RISK-04` patch `semver` + targeted CI High-CVE gate allowing only dated CLI-only `GHSA-7589-6fvf-x4pw`; `RISK-05` audited step-up Admin student anonymization endpoint) plus Tier 0/1 hardening (`RISK-06`–`RISK-12`) | Closes all Critical, High, Medium, and Low onboarding security & privacy risks with minimal production disruption | Owner (explicit session approval) | `docs/03-architecture/adr/adr-0001-password-hashing-pbkdf2-pepper.md`, `docs/04-risk/threat-model.md`, `docs/07-operations/` |
| D-005 | 2026-12-20 | Tier 1 | Owner confirmed `https://github.com/AbdallhaTaha0/education-platform.git` is Private on GitHub | Satisfies Company OS private-repository rule (`T-010`, `RISK-06`) while `gh` CLI is not installed on this host | Owner | `docs/04-risk/risk-register.md` |
| D-006 | 2026-12-20 | Tier 3 | Owner authorized pushing verified commits to private `origin/main` and deploying to production (`https://fayqedu.com`) via local `wrangler deploy` ONLY after all specialist reviews and `role-judge` `ACCEPTED` pass | Prevents double-deployment from `deployment` branch auto-deploy and enforces full Company OS release gate before touching production | Owner (explicit session approval) | `docs/06-release/` |
