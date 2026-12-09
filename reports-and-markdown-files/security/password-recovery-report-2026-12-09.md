# Password Recovery Implementation Report (2026-12-09)

- **Branch:** `dev` (uncommitted, awaiting owner review — no commit or push performed)
- **Plan:** [password-recovery-implementation-plan.md](password-recovery-implementation-plan.md)
- **Decision recorded:** [decisions.md](../decisions.md) — 2026-12-09 owner approval of Phase A + Phase B (superseding D09 password-recovery exclusion)
- **Hard-rule compliance:** Single Express backend, STUDENT & ADMIN roles only, cookie-only auth (no `localStorage`/`sessionStorage` token storage), `education-drm-service/` untouched, no Cloudflare tokens/DNS modified, no secrets in git.

---

## 1. Summary of Changes

### Decision Register & Schema
- `reports-and-markdown-files/decisions.md`: Recorded the 2026-12-09 owner decision approving Phase A and Phase B.
- `server/prisma/schema.prisma`:
  - Added `User.mustChangePassword Boolean @default(false)` and `User.passwordChangedAt DateTime?`.
  - Added `PasswordResetToken` (`id`, `userId`, `tokenHash @unique`, `expiresAt`, `usedAt`, `requestedIp`, `createdAt`) with indexes on `userId`, `expiresAt`, `createdAt`.
  - Added `PASSWORD_CHANGED` to `enum NotificationType`.
- `server/migrations/0005_password_recovery.sql`: Additive D1/SQLite migration for the new columns, table, and indexes.

### Phase A: Admin-Assisted Reset (Students Only)
- `server/src/modules/identity/password-recovery.ts` (`adminResetStudentPassword`, `generateTemporaryPassword`):
  - Generates a 14-character temporary password via `crypto.randomInt` from an unambiguous alphabet (no `0/O/1/l/I`).
  - Enforces per-admin rate limit (10/hour) in addition to IP rate limit, `requireOrigin`, `requireAuth`, `requireAdmin`, `requireSessionCsrf`.
  - Requires step-up verification of the admin's own password (`401 INVALID_CREDENTIALS` on mismatch) and an audit reason (3–300 chars).
  - Refuses `ADMIN` targets (`403 FORBIDDEN`) and missing users (`404 NOT_FOUND`).
  - Atomically updates `passwordHash` (Argon2), sets `mustChangePassword=true` and `passwordChangedAt=now`, revokes all active `AuthSession` rows (`revokeReason: 'admin-password-reset'`), invalidates unused `PasswordResetToken`s, writes an `AuditEvent` (`ADMIN_PASSWORD_RESET`), sets session tombstones, and records an in-app `PASSWORD_CHANGED` notification.
  - Returns `{ temporaryPassword }` with `Cache-Control: no-store`. Never logs the temporary password.
- `server/src/modules/identity/middleware.ts` & `profile.ts` & `store.ts`:
  - Exposed `mustChangePassword` in `SafeUser` / `GET /auth/me`.
  - Blocked all `requireAuth` endpoints with `403 PASSWORD_CHANGE_REQUIRED` while `mustChangePassword=true`, allowing only `GET /auth/me`, `PATCH /auth/profile` (with a new password), `POST /auth/logout`, and `POST /auth/logout-all` (plus unauthenticated `/auth/refresh` and `/auth/csrf`).
  - `PATCH /auth/profile` clears `mustChangePassword=false` and updates `passwordChangedAt` when a new password is saved.

### Email Infrastructure (`server/src/infra/email.ts`)
- Implemented `sendEmail({ to, subject, html, text })` with:
  - `console` driver: stores messages in an in-memory test outbox (`getEmailOutbox()` / `clearEmailOutbox()`) and logs only `{ messageId, status: 'console' }` (never body/token/link).
  - `cloudflare` driver: `POST https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/email/sending/send` with `Authorization: Bearer {CF_EMAIL_API_TOKEN}`, `{ to: [to], from: { address, name }, subject, html, text }`, 5s timeout, up to 2 retries on `429`/5xx/network errors, no retry on 4xx.
- Implemented bilingual (Arabic primary RTL + English) HTML and plain-text templates (`buildPasswordResetEmail`, `buildPasswordChangedEmail`) using single-column inline-styled tables with `#070a0d` Obsidian header and `#00c8dc` Cyan CTA button.
- Added env configuration & validation in `server/src/config.ts` and `.env.example` (`EMAIL_DRIVER`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `APP_PUBLIC_URL`, `CF_ACCOUNT_ID`, `CF_EMAIL_API_TOKEN`).

### Phase B: Self-Service Email Recovery (STUDENT & ADMIN)
- `POST /auth/password-reset/request`:
  - IP rate limit (5/hr) + per-identifier rate limit (3/hr, keyed before lookup to prevent enumeration) + `requireOrigin` + `requireAnonymousCsrf`.
  - Uniform `200 { ok: true }` response with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
  - Applies to both `STUDENT` and `ADMIN` accounts; invalidates prior unused tokens, stores only SHA-256 hash of 32-byte `base64url` token with 30-minute expiry, builds reset link strictly from `APP_PUBLIC_URL` (never `Host` header), and dispatches email asynchronously.
- `POST /auth/password-reset/confirm`:
  - IP rate limit (10/hr) + `requireOrigin` + `requireAnonymousCsrf`.
  - Validates password policy, consumes token via conditional `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } } })` (returning `400 RESET_TOKEN_INVALID` on missing, expired, used, or concurrent double-submit), updates Argon2 hash, clears `mustChangePassword`, revokes all sessions (`revokeReason: 'password-reset'`), writes `AuditEvent` (`PASSWORD_RESET_CONFIRMED`), sends confirmation email + in-app `PASSWORD_CHANGED` notification, and does **not** auto-login.
- `server/src/worker.ts`: Wired `cleanupExpiredPasswordResetTokens(prisma)` (deletes tokens older than 24h) into the daily `0 2 * * *` cron.
- `docker/nginx/nginx.conf`: Added `redacted_uri` access log format (`$uri` without query string) alongside existing `Referrer-Policy: no-referrer`.

### Frontend UI & Bilingual Copy
- `client/src/locales/ar.ts` & `en.ts`: Added all §6 copy keys in Arabic and English.
- `client/src/features/identity/pages/ForgotPasswordPage.tsx` (`#/forgot-password`)
- `client/src/features/identity/pages/ResetPasswordPage.tsx` (`#/reset-password?token=…`; reads token once into React state and immediately strips it via `window.history.replaceState`, never touches `localStorage`/`sessionStorage`; redirects to `#/login` with shared `useSuccessFeedback()` popup on success)
- `client/src/features/identity/pages/ForceChangePasswordPage.tsx` (automatically rendered by `App.tsx` whenever `user?.mustChangePassword === true`)
- `client/src/features/identity/components/AdminPasswordResetDialog.tsx` + wired into `StudentDirectoryPage.tsx`
- Updated `LoginPage.tsx` (forgot link → `#/forgot-password`), `HelpPages.tsx` (§6 4-step recovery guide + security warning), `routes.ts`, `pageTitles.ts`, `screens.tsx`, `App.tsx`, `auth.tsx`, and `features/notifications/types.ts`.

---

## 2. Support Identity Verification Checklist (Implemented per §3.4 — For Owner Review)

Before an admin can submit a Phase A student password reset, all 5 checkboxes are required in `AdminPasswordResetDialog.tsx`:

1. **Registered mobile number:** The student is contacting support from their registered mobile number (support calls back on that number if unsure).
2. **Registered email & full name:** The student correctly states their registered email and full name.
3. **Account fact:** The student confirms one account fact — the name of a course they're subscribed to **or** the amount of their last recharge request.
4. **Parent phone fallback (under 18):** If the student is under 18 and anything doesn't match, confirm with the registered `parentPhone`.
5. **Self-service tried first:** The student was asked to try "نسيت كلمة المرور؟" first, and could not use it (lost Gmail access).

---

## 3. Cloudflare Setup Required From Owner (Not Performed Automatically)

1. Ensure `fayqedu.com` is on Cloudflare DNS and enable **Cloudflare Email Sending** (`Dashboard → Email Service` or `npx wrangler email sending enable fayqedu.com`).
2. Add the SPF, DKIM, and DMARC DNS records Cloudflare displays for `fayqedu.com` (start DMARC at `p=none`, then move to `quarantine`).
3. Create a Cloudflare API token scoped **only** to **Email Sending**.
4. Configure production Worker/server secrets & vars (never in git):
   - `EMAIL_DRIVER=cloudflare`
   - `EMAIL_FROM=no-reply@fayqedu.com`
   - `EMAIL_FROM_NAME=FAYQ`
   - `APP_PUBLIC_URL=https://fayqedu.com`
   - `CF_ACCOUNT_ID=<your-account-id>`
   - `CF_EMAIL_API_TOKEN=<email-sending-only-token>`
5. Apply `server/migrations/0005_password_recovery.sql` to D1 (`fayq-platform-db`) before deploying the updated Worker.

---

## 4. Security & Web Design Guideline Review

### `security-review` Checklist
- [x] **No secrets in code or git:** All Cloudflare credentials read from env/secrets; `.env.example` holds placeholders only.
- [x] **No raw token or temporary password persistence/logging:** `PasswordResetToken` stores only `sha256Hex(rawToken)`; `email.ts` logs only `{ messageId, status }`; integration test asserts zero occurrences of raw tokens or temporary passwords in captured pino logs.
- [x] **No enumeration:** `POST /auth/password-reset/request` returns `200 { ok: true }` identically for known and unknown identifiers, keys per-identifier rate limit before DB lookup, and dispatches emails asynchronously.
- [x] **Single-use + concurrency safety:** `confirmPasswordReset` uses conditional `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } } })`; concurrent double-submit test verified exactly one 200 and one `400 RESET_TOKEN_INVALID`.
- [x] **Session revocation:** Both Phase A and Phase B revoke all active `AuthSession` rows and write Redis/KV tombstones.
- [x] **Authorization boundary:** Phase A enforces `requireAdmin`, step-up admin password check, rejects `ADMIN` targets with `403`, and is covered by `security-route-surface.test.ts`.
- [x] **Client token handling:** `ResetPasswordPage.tsx` reads `token` once into memory, clears the URL via `history.replaceState`, and never writes to `localStorage`/`sessionStorage`.

### `web-design-guidelines` Review (New Pages)
- [x] **Visual consistency & semantic tokens:** Exact `LoginPage.tsx` card/header/form structure; grep across all 4 new UI files confirmed **0 raw hex colors** and **0 `localStorage`/`sessionStorage` calls**.
- [x] **Focus & keyboard navigation:** `useTitleFocus()` moves focus to `<h1 tabIndex={-1}>` on page load; all icon toggles and buttons meet `min-h-[44px]` touch targets; disabled buttons include localized `disabledReason` text.
- [x] **RTL/LTR & Dark/Light:** Logical spacing (`text-start`, `ps-5`), `dir="ltr"` on email/phone/password inputs, semantic tokens for both themes, icons paired with text for status/error notices.

---

## 5. Verification Evidence (Commands & Outputs)

| Check | Command | Result |
|---|---|---|
| Prisma client generate | `Push-Location server; npx prisma generate` | **PASS** — Generated Prisma Client v6.19.3 |
| Server typecheck | `Push-Location server; npm run typecheck` | **PASS** — 0 errors (`tsconfig.json` + `tsconfig.tests.json`) |
| Password recovery integration + route surface | `Push-Location server; npx vitest run tests/integration/password-recovery.test.ts tests/unit/security-route-surface.test.ts` | **PASS** — 2 files, **377/377 tests passed** (`password-recovery.test.ts` 4/4, `security-route-surface.test.ts` 373/373) |
| Full server unit suite | `Push-Location server; npm run test:unit` | **PASS** — 42 files, **706/706 tests passed** |
| Client typecheck + full test suite | `Push-Location client; npm run typecheck; npm test` | **PASS** — `tsc -b` 0 errors; 10/10 node script tests + 48 Vitest files (**420/420 tests passed**) |
| Client production + SSR build | `Push-Location client; npm run build` | **PASS** — SPA (`dist/`) and SSR (`dist-ssr/`) built cleanly |
| Hex color & browser storage audit | `Select-String -Path ForgotPasswordPage.tsx, ResetPasswordPage.tsx, ForceChangePasswordPage.tsx, AdminPasswordResetDialog.tsx -Pattern "#[0-9a-fA-F]{3,8}\|localStorage\|sessionStorage"` | **PASS** — 0 matches |
| Docker Compose & Playwright E2E | `docker info --format '{{.ServerVersion}}'` | **BLOCKED** — Docker Desktop daemon is not running (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`). Start Docker Desktop to run the Docker Compose stack and Playwright browser E2E suite. |
