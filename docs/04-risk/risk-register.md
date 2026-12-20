---
owner: role-security-risk
status: approved
inputs:
  - wrangler.toml
  - .github/workflows/ci-deploy.yml
  - .github/workflows/d1-backup.yml
  - server/src/worker.ts
  - server/src/app.ts
  - server/prisma/schema.prisma
  - client/public/_headers
version: 1.0
date: 2026-12-20
---

# Security & Risk Baseline Register: FAYQ (`education-platform`)

## 1. Security Posture Summary
Application-layer engineering is strong: `HttpOnly`/`Secure`/`SameSite=Lax` cookies, D1-backed single-session auth, refresh token rotation with reuse family revocation, exact `Origin` allowlisting + session-bound CSRF (HTTP header + WebSocket `Sec-WebSocket-Protocol`), strict 2-role RBAC (`STUDENT`/`ADMIN`), AES-256-GCM encrypted Egyptian national IDs with HMAC-SHA256 blind indexing, magic-byte upload checks, parameterized SQL/Prisma (zero `$queryRawUnsafe`/`$executeRawUnsafe`), bounded Worker request bodies, and automatic log redaction.

**Remediation Update (`2026-12-20`, `D-004`):** Code, CI, and documentation remediations for `RISK-01` through `RISK-12` have been implemented on branch `security/hardening-risk-01-12` and verified by automated tests. Three one-time Owner dashboard/secret activations remain post-deploy (`D1_BACKUP_AGE_PUBLIC_KEY` + isolated R2 bucket for `RISK-01`, Cloudflare Access Zero Trust policy for `RISK-02`, and `wrangler secret put PASSWORD_PEPPER` for `RISK-03`).

## 2. STRIDE Threat Model Summary (Onboarding Baseline)
*Full standalone threat model authored in `docs/04-risk/threat-model.md`.*
| Category | Primary Surface | Verified Controls | Residual Exposure |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Login, Google OAuth, JWT cookies, WS upgrade | `HttpOnly/Secure/SameSite=Lax` cookies, HS256+iss+aud, D1 session authority, PKCE+state OAuth, dummy hash timing defense, IP+account rate limits | No `ADMIN` MFA; `ADMIN` allowed via Google OAuth; PBKDF2-SHA256 100k weaker than Argon2id/600k |
| **Tampering** | Wallet, coupons, purchases, uploads, D1 writes | Server-side integer piastres, DO `withEntityLocks`, conditional SQL updates, unique ledger keys, magic-byte checks, CSRF+Origin, CSV formula escaping | Interactive `prisma.$transaction(fn)` is non-atomic on D1 (`worker.ts:232-238`) |
| **Repudiation** | Admin recharges, freezes, resets, enrollments, exports | `AuditEvent` logs actor, action, entity, sanitized metadata (365d retention) | Several audit writes use `.catch(() => undefined)` without error telemetry |
| **Info Disclosure** | D1 backups, PII exports, logs, R2 media, WS URL | Encrypted national IDs, `sanitizeForLog` in Worker shim, `Cache-Control: no-store`, `sandbox` CSP on downloads/proofs | Unencrypted D1 SQL dumps in GitHub Artifacts (14d) & shared media R2 bucket; `?csrf=` in WS URL; register field-specific conflict codes |
| **Denial of Service** | Public APIs, uploads, auth, WS, crons | 6 native `[[ratelimits]]` + fail-closed DO rate limits, body caps (`256 KiB`/`12 MiB`), 10 WS/user cap, bounded pagination & 5,000-row CSV cap | Moderate `semver@7.8.5` ReDoS in `jsonwebtoken` prod dep |
| **Elevation of Privilege** | Student -> Admin, IDOR, expired access | Strict 2-role enum, `rejectPrivilegeFields`, default-deny `requireAdmin`/`requireStudent`, server-side enrollment/course checks, last-admin protection | Single-factor `ADMIN` compromise grants full privilege |

## 3. Risk Register (Likelihood x Impact)
| ID | Risk | Likelihood | Impact | Rating | Status (`2026-12-20`) | Concrete Mitigation |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **RISK-01** | **Unencrypted production D1 SQL dumps** in GitHub Artifacts & shared R2 (`ci-deploy.yml`, `d1-backup.yml`) | Medium | Critical | **Critical** | **Code Fixed / Ops Pending** | Removed unencrypted CI artifact; switched `d1-backup.yml` to daily fail-closed `age`-encrypted dumps to isolated R2 bucket + restore runbook (`docs/07-operations/d1-backup-restore-runbook.md`); Owner to provision R2 bucket & `D1_BACKUP_AGE_PUBLIC_KEY` |
| **RISK-02** | **No MFA for `ADMIN`** and Google OAuth login permitted for `ADMIN` (`server/src/modules/identity/service.ts`) | Medium | High | **High** | **Code Fixed / Ops Pending** | Blocked Admin Google OAuth (`403 ADMIN_GOOGLE_LOGIN_DISABLED`); authored Cloudflare Access Zero Trust runbook (`docs/07-operations/admin-mfa-cloudflare-access.md`); Owner to enable Access policy on `/api/admin/*` |
| **RISK-03** | **Password hashing standard deviation** (`PBKDF2-SHA256` 100k in `server/src/modules/identity/password.ts`) | Low | Critical | **High** | **Code Fixed / Secret Pending** | Approved ADR `adr-0001-password-hashing-pbkdf2-pepper.md`; implemented optional `PASSWORD_PEPPER` (`$pbkdf2-sha256-p1$`) + transparent login rehash; Owner to run `wrangler secret put PASSWORD_PEPPER` |
| **RISK-04** | **CI server prod audit relaxed to `--audit-level=critical`** + unpatched `semver@7.8.5` | Medium | High | **High** | **Mitigated** | Patched `semver` in `server/package-lock.json`; restored High/Critical CI gate via `scripts/audit-server-prod.mjs` (allowlisting only dated CLI-only `GHSA-7589-6fvf-x4pw` until `2027-03-31`) |
| **RISK-05** | **No student PII erasure / right-to-deletion workflow** (`server/src/modules/identity/profile.ts`) | Medium | Medium | **Medium** | **Mitigated** | Implemented step-up-verified `POST /admin/students/:studentId/anonymize` scrubbing PII & R2 proofs/essay photos while preserving append-only ledger totals + unit/D1 tests |
| **RISK-06** | **Secret scan fixture hits & GitHub repo privacy unverified** | High | Medium | **Medium** | **Mitigated** | Owner confirmed repo is Private (`D-005`); added scoped `.gitleaks.toml` (working-tree `gitleaks dir` exits `0`, `no leaks found`) |
| **RISK-07** | **Non-transactional D1 interactive `$transaction(fn)` shim** (`server/src/worker.ts:232-238`) | Low | High | **Medium** | **Mitigated (Documented)** | Reconciled repo `AGENTS.md` with mandatory `withEntityLocks` + CAS + compensating-write guardrail for D1 mutations |
| **RISK-08** | **Overly permissive `HTML_CSP` directives** (`client/public/_headers`, `client/nginx.conf`, `server/src/modules/seo/router.ts`) | Low | Medium | **Medium** | **Mitigated** | Narrowed `connect-src`, `img-src`, `media-src` to exact R2/Cloudflare Insights origins and removed `'wasm-unsafe-eval'` across all 3 header sources |
| **RISK-09** | **Session CSRF token passed in WS query string (`?csrf=`)** (`server/src/modules/notifications/realtime-do.ts`, `client/src/features/notifications/realtime.ts`) | Medium | Low | **Low** | **Mitigated** | Moved WS CSRF strictly to `Sec-WebSocket-Protocol` (`fayq.realtime`, `fayq.csrf.<token>`), echoing only `fayq.realtime` and rejecting `?csrf=` query param |
| **RISK-10** | **Field-specific registration conflict codes** (`server/src/modules/identity/service.ts`) | Medium | Low | **Low** | **Mitigated** | Unified public `/auth/register` conflicts (email/phone/nationalId) to `409 REGISTRATION_CONFLICT` with bilingual client translations |
| **RISK-11** | **Silent failure of `AuditEvent` writes** | Low | Medium | **Low** | **Mitigated** | Replaced silent `.catch(() => undefined)` audit writes across `server/src/modules/` with structured `audit_write_failed` error logging (`server/src/modules/catalog/audit.ts`) |
| **RISK-12** | **Single `AUTH_JWT_SECRET` without rotation & 15-min R2 video lease** (`server/src/modules/identity/tokens.ts`, `server/src/modules/learning/playback/service.ts`) | Low | Low | **Low** | **Mitigated** | Implemented dual-secret `AUTH_JWT_SECRET_PREVIOUS` verification for zero-downtime JWT rotation; documented 15-min R2 presign window as accepted No-DRM trade-off in `threat-model.md` |
