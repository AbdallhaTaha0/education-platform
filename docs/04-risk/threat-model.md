---
owner: role-security-risk
status: approved
inputs:
  - docs/03-architecture/system-overview.md
  - docs/04-risk/risk-register.md
  - docs/status/decision-log.md
  - wrangler.toml
version: 1.0
date: 2026-12-20
---

# Threat Model: FAYQ Education Platform (`education-platform`)

## 1. System & Trust Boundaries
- **Public Edge (`https://fayqedu.com`):** Cloudflare Worker serving SSR HTML, static SPA assets, public catalog APIs, and `www` -> apex redirects. Untrusted internet clients.
- **Authenticated API (`/api/*`) & WebSockets (`/api/notifications/ws`):** Protected by `HttpOnly; Secure; SameSite=Lax` cookies (`edu_access`, `edu_refresh`), exact `Origin` allowlist, session-bound CSRF (`x-csrf-token` for HTTP; `Sec-WebSocket-Protocol` `fayq.csrf.<token>` for WebSockets), and durable D1 `AuthSession` lookup.
- **Role Boundary (`STUDENT` vs `ADMIN`):** Strict 2-role Prisma enum enforced by `requireAdmin` and `requireStudent`. `ADMIN` Google OAuth login is disabled (`RISK-02`), and `/admin` + `/api/admin/*` are designed to sit behind Cloudflare Access Zero Trust (`docs/07-operations/admin-mfa-cloudflare-access.md`).
- **Data & Secret Stores:**
  - Cloudflare D1 (`fayq-platform-db`): users, sessions, catalog, append-only wallet ledger, subscriptions, assessments, notifications, audit logs. Egyptian National IDs encrypted with AES-256-GCM + HMAC-SHA256 blind index (`STUDENT_DATA_*_KEY_B64`).
  - Cloudflare R2 (`fayq-lesson-files-prod`): private lesson videos, attachments, recharge proofs, covers, essay photos. Never publicly exposed; accessed via Worker proxy or short-lived SigV4 presigned URLs.
  - Cloudflare Durable Objects (`MutexDurableObject`, `UserRealtimeDurableObject`): entity locking, persistent rate limiting, and hibernating per-user WebSocket push.
  - Cloudflare Worker Secrets: `AUTH_JWT_SECRET`, `AUTH_JWT_SECRET_PREVIOUS` (optional rotation secret), `PASSWORD_PEPPER`, `STORAGE_*`, `STUDENT_DATA_*`, `GOOGLE_CLIENT_*`.

## 2. STRIDE Analysis & Mitigations
| Threat | Attack Vector | Active Controls & Hardening Status |
| :--- | :--- | :--- |
| **Spoofing** | Credential stuffing, session hijacking, admin takeover, WS spoofing | `HttpOnly/Secure/SameSite=Lax` cookies; HS256+iss+aud JWTs with dual-secret rotation (`RISK-12`); single-session login + refresh reuse family revocation; PBKDF2-SHA256 100k + `PASSWORD_PEPPER` (`RISK-03`); Admin Google OAuth blocked + Cloudflare Access MFA runbook (`RISK-02`); IP + account rate limits |
| **Tampering** | Price/coupon manipulation, double-spend, IDOR, file upload spoofing | Server-side integer piastres; `MutexDurableObject` locks (`wallet:*`, `course:*`, `coupon:*`) + conditional SQL CAS + compensating rollbacks (`RISK-07`); magic-byte upload checks; CSV formula neutralization; strict Origin + session CSRF |
| **Repudiation** | Disputed admin recharges, freezes, anonymizations, password resets | `AuditEvent` records actor, action, target entity, and sanitized metadata (365d retention); structured `audit_write_failed` error telemetry on DB failure (`RISK-11`) |
| **Info Disclosure** | Backup leaks, PII leaks, WS URL logging, XSS/exfiltration, registration probing | Unencrypted CI SQL artifacts removed + `age`-encrypted isolated R2 daily backups (`RISK-01`); audited student PII anonymization (`RISK-05`); narrowed `HTML_CSP` without `'wasm-unsafe-eval'` (`RISK-08`); WS CSRF moved out of query string into `Sec-WebSocket-Protocol` (`RISK-09`); registration conflict hardening (`RISK-10`); Worker log redaction (`sanitizeForLog`) |
| **Denial of Service** | Flooded logins, oversized uploads, ReDoS, WS connection exhaustion | 6 native `[[ratelimits]]` bindings + fail-closed DO rate limits; streaming body caps (`256 KiB`/`12 MiB`); 10 WS/user cap; `semver` ReDoS patched & CI High-CVE gate restored (`RISK-04`) |
| **Elevation of Privilege** | Mass-assignment, cross-role route access, expired subscription bypass | `rejectPrivilegeFields`; `requireAdmin`/`requireStudent`; server-side entitlement & course/lesson binding checks; last-admin freeze protection; step-up admin password required for student password reset & anonymization |

## 2b. Paymob Payment Gateway Threats (`ADR-0002` / `D-015`)
| Threat | Attack Vector | Active Controls |
| :--- | :--- | :--- |
| **Spoofed Webhook (Forged Payment)** | Attacker posts fake `success: true` to `/api/payments/paymob/webhook` | Mandatory Paymob canonical 20-field **HMAC-SHA512** verified with `crypto.timingSafeEqual` against `PAYMOB_HMAC_SECRET`; invalid/missing HMAC returns `401` before any DB write |
| **Price / Currency Tampering** | Client sends fake amount or replays intention for wrong currency | Server computes integer `amountPiastres` from authoritative D1 plan/package/coupon rows; webhook asserts `amount_cents === payment.amountPiastres` and `currency === 'EGP'` before fulfilling |
| **Replay / Double Entitlement** | Duplicate webhook delivery or concurrent redirect + webhook | `MutexDurableObject` lock (`paymob:<merchantOrderId>`), unique `merchantOrderId` & `paymobTransactionId`, idempotent `status === 'PAID'` short-circuit, and `deterministicPurchaseId` |
| **Redirect Trust Bypass** | Student edits `#/checkout/result?success=true` | Redirect params never grant access; result page strictly polls owner-scoped `GET /api/payments/paymob/status/:merchantOrderId` backed by webhook-confirmed D1 state |
| **Cardholder Data Exposure** | Storing or proxying PAN/CVV on FAYQ servers | Hosted **Unified Checkout** redirect (SAQ-A); zero card fields exist in FAYQ UI, APIs, logs, or D1; `PAYMOB_SECRET_KEY`/`PAYMOB_HMAC_SECRET` live only in Worker secrets |
| **Unauthorized Refund / Post-Refund Access** | Forged admin refund call, double refund, or refunded presale package auto-unlocking future courses | Step-up admin password verification (`POST /api/admin/payments/paymob/:paymentId/refund`), `MutexDurableObject` lock (`paymob:<merchantOrderId>`), `status === 'PAID'` check, idempotent `REFUNDED`/`VOIDED` transition, automatic revocation of linked `Subscription` rows + `skipReason = 'REFUNDED'` on unfulfilled `PackagePurchaseItem` slots, and deduplicated `PAYMOB_PAYMENT_REFUNDED_OR_VOIDED` / `ADMIN_PAYMOB_REFUND_ISSUED` audit events |
| **In-Flight Webhook Drain (`PAYMOB_ENABLED="false"`)** | Disabling checkout mid-flight while Paymob finishes settling a payment | `handlePaymobWebhook` checks `PAYMOB_HMAC_SECRET` (returns `503` when unset), not `PAYMOB_ENABLED`, so signed callbacks continue draining/revoking safely when checkout is paused |

## 3. Accepted Trade-Offs (Documented)
- **No-DRM 15-Minute R2 Presigned Video Lease (`RISK-12`):** In No-DRM mode, a presigned R2 video URL remains valid up to 15 minutes after subscription revocation or account freeze (renewals at 12 minutes are immediately blocked, and single-stream sessions are terminated). Accepted by Owner until/unless commercial Widevine/FairPlay DRM is adopted.
- **Workers WebCrypto PBKDF2-SHA256 `100k` Ceiling (`RISK-03`):** Formal exception documented in `docs/03-architecture/adr/adr-0001-password-hashing-pbkdf2-pepper.md`, mitigated with `PASSWORD_PEPPER`.
- **Prisma 6.19.3 CLI-Only `effect` Advisory (`RISK-04`):** `GHSA-7589-6fvf-x4pw` is CLI-only (`prisma -> @prisma/config`), not bundled into the Cloudflare Worker runtime; allowlisted with an explicit review expiry date (`2027-03-31`) in `scripts/audit-server-prod.mjs`.
