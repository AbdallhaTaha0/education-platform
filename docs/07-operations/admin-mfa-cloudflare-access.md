---
owner: role-security-risk
status: approved
inputs:
  - server/src/modules/identity/service.ts
  - docs/04-risk/risk-register.md
  - docs/status/decision-log.md
version: 1.0
date: 2026-12-20
---

# Operations Runbook: Admin MFA via Cloudflare Access Zero Trust (`RISK-02`)

## 1. Application-Layer Control (Enforced in Code)
- `server/src/modules/identity/service.ts` (`loginWithGoogle`) rejects any `ADMIN` account attempting passwordless Google OAuth login with `403 ADMIN_GOOGLE_LOGIN_DISABLED`.
- All `ADMIN` sessions must authenticate with email/phone + strong password (PBKDF2-SHA256 + `PASSWORD_PEPPER`) over HTTPS cookies with session-bound CSRF and single-session enforcement.

## 2. Edge MFA Control (Cloudflare Access Zero Trust — One-Time Owner Dashboard Setup)
Because the admin SPA uses hash routes (`/#/admin/*`) while all admin APIs live under `/api/admin/*`, configure **Cloudflare Zero Trust -> Access -> Applications** on `fayqedu.com`:

1. **Create Self-Hosted Access Application:**
   - **Application Name:** `FAYQ Admin API`
   - **Session Duration:** `8 hours` (or `4 hours`)
   - **Paths Protected:**
     - `fayqedu.com/api/admin/*`
     - *(Optional additional defense)* `fayqedu.com/api/support/contact` (`PUT` is admin-only; note `GET /api/support/contact` is public so do **not** gate `/api/support/contact` globally with Access).
2. **Create Allow Policy (`FAYQ Admins Only`):**
   - **Action:** `Allow`
   - **Include:** Exact admin email allowlist (`Emails`: list of approved FAYQ admin emails only).
   - **Require:** Hardware key / TOTP / One-Time PIN or IdP with MFA enforced (`Authentication Method` / `One-time PIN` + IdP MFA).
3. **CORS / Cookie Compatibility:**
   - Keep `SameSite=Lax`, `HttpOnly`, and `Secure` enabled on Access cookies (`CF_Authorization`).
   - Because `fayqedu.com` is same-origin for both SPA and `/api/admin/*`, browser `fetch(..., { credentials: 'include' })` automatically attaches `CF_Authorization`.
4. **Verification Checklist:**
   - Unauthenticated `curl -i https://fayqedu.com/api/admin/users` returns `302` redirect to Cloudflare Access login (never reaches the Worker).
   - Authenticated admin passing Cloudflare Access MFA + FAYQ password login accesses `/#/admin` cleanly.
   - If the browser lacks a valid `CF_Authorization` cookie when opening `/#/admin/...`, `AdminWorkspace` detects the opaque redirect on `/api/admin/*` fetches (without weakening CSP `connect-src`) and displays a bilingual verification banner linking to `GET /api/admin/access-entry?lang=ar|en&returnTo=#/admin/...`, which completes Access MFA and returns to the allowlisted `#/admin/...` route.
   - Attempting Google OAuth login with an `ADMIN` email returns `403 ADMIN_GOOGLE_LOGIN_DISABLED` (never creates a session).
