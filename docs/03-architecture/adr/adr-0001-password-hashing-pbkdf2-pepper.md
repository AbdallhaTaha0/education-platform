---
owner: role-architect
status: approved
inputs:
  - server/src/modules/identity/password.ts
  - server/src/config.ts
  - wrangler.toml
  - docs/04-risk/risk-register.md
  - docs/status/decision-log.md
version: 1.0
date: 2026-12-20
---

# ADR-0001: Password Hashing on Cloudflare Workers (`PBKDF2-SHA256` 100k + `PASSWORD_PEPPER`)

## 1. Context
Company OS `company/standards/security-and-privacy.md` defaults to Argon2id or bcrypt for password hashing. However, FAYQ runs on Cloudflare Workers (`nodejs_compat`, `compatibility_date = "2025-09-23"`), where WebCrypto `crypto.subtle.deriveBits('PBKDF2', ...)` caps iterations at `100,000` in the Workers runtime and native C++ `argon2`/`bcrypt` addons cannot execute.

`RISK-03` (High) flagged that `PBKDF2-SHA256` at `100,000` iterations alone sits below OWASP's `600,000`-iteration PBKDF2 guideline and Company OS's Argon2id baseline if a D1 database dump were ever exposed.

## 2. Options Considered
- **Option A — Retain WebCrypto `PBKDF2-SHA256` (`100k`) + Server-Side HMAC `PASSWORD_PEPPER` (Selected):** Pre-hash the raw password with `HMAC-SHA256(PASSWORD_PEPPER, password)` before running WebCrypto `PBKDF2-SHA256` (`100,000` iterations, 16-byte random salt) under a new `$pbkdf2-sha256-p1$` envelope, while verifying legacy `$pbkdf2-sha256$` hashes and transparently rehashing them on next login.
- **Option B — Migrate to WASM Argon2id / scrypt:** Bundle a WebAssembly Argon2id implementation in the Worker. Rejected because memory-hard WASM KDFs add bundle weight and risk hitting Cloudflare Workers per-request CPU limits under concurrent student login bursts.
- **Option C — Accept Unpeppered `PBKDF2-SHA256` (`100k`) Only:** Rejected because a leaked D1 dump would remain offline-crackable at 100k SHA-256 iterations without a separate Worker-secret factor.

## 3. Decision (Tier 2 — Approved by Owner in `D-004`)
Adopt **Option A**:
1. Formal Company OS exception granted for Cloudflare Workers WebCrypto `PBKDF2-SHA256` (`100,000` iterations in production; `1,000` in `NODE_ENV=test`).
2. Introduce optional `PASSWORD_PEPPER` (`>= 32` characters when set) as a Cloudflare Worker Secret (never stored in D1 or backups).
3. When `PASSWORD_PEPPER` is configured, new passwords and transparent login rehashes use `$pbkdf2-sha256-p1$i=<iter>$<salt>$<hash>` where PBKDF2 input is `HMAC-SHA256(pepper, password)`.
4. Legacy `$pbkdf2-sha256$` hashes remain verifiable for zero-downtime migration and are automatically upgraded to `$pbkdf2-sha256-p1$` upon successful login (`needsPasswordRehash`).

## 4. Consequences & Operational Requirements
- **Zero-Downtime Rollout:** `PASSWORD_PEPPER` is accepted when present; deploying code before running `wrangler secret put PASSWORD_PEPPER` will not lock out users (logs a production startup warning until configured).
- **Offline Breach Protection:** Once `PASSWORD_PEPPER` is set in Cloudflare Worker Secrets, an attacker with a D1 backup cannot run offline password cracking without also compromising Cloudflare Worker secrets.
- **Rotation Constraint:** Changing `PASSWORD_PEPPER` later requires adding `PASSWORD_PEPPER_PREVIOUS` verification support before rotating the secret.
