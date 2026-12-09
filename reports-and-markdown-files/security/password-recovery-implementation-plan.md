# Password Recovery: Implementation Plan (Handoff)

> [!IMPORTANT]
> **Status: OWNER APPROVED Phase A + Phase B on 2026-12-09.** Before writing code, add this as a new decision in `reports-and-markdown-files/decisions.md`. It supersedes the password-recovery exclusion in **D09** and the 2026-10-02 note ("no admin password-reset process is inferred").
>
> **Owner answers (2026-12-09):**
> 1. Build **both** Phase A (admin-assisted) and Phase B (email self-service).
> 2. Support identity checklist: the owner has no preference, so use the **proposed default in §3.4** and show it to the owner in the final report.
> 3. Sending domain **`fayqedu.com`**, sender name **`FAYQ`**.
> 4. Email verification is already handled: registration requires a **Google OAuth-verified email** (`GOOGLE_EMAIL_REQUIRED`, `google-oauth.ts` checks `email_verified === true`). Every student email is real and owned by the student. **No new email-verification work.**
> 5. Phone-only students **can't exist**, because Google verification is mandatory at sign-up. **No SMS provider.**
> 6. Admins recover **the same way as students**: the Phase B email flow (see §4.4). Admins can never reset another admin through Phase A.

Before starting, read `AGENTS.md`, `reports-and-markdown-files/README.md`, `agent.md`, `rules.md`, `decisions.md` and `design.md`. All the rules apply: one Express backend, exactly two roles (STUDENT and ADMIN), auth tokens in cookies only (never localStorage), Arabic primary and English secondary, Docker for development and verification, and no edits to `education-drm-service/`.

---

## 0. Skills to install and use

The owner works with these agent skills. If you don't have them, install them first and **load the matching skill before each step** (read its `SKILL.md` and follow it).

| Skill | Use it for | How to get it |
|---|---|---|
| `security-review` | The whole feature: tokens, rate limits, enumeration, audit. Use it for the final review checklist too | Ask the owner for the folder; copy it into your skills directory |
| `cloudflare-email-service` | Cloudflare Email Sending setup, REST API, SPF/DKIM/DMARC, deliverability | Install the **Cloudflare** plugin from the Antigravity Agent Marketplace |
| `prisma-patterns` | New tables and migration, transactions, `updateMany` traps | Copy from the owner |
| `impeccable` + `ui-ux-pro-max` | Building the new pages so they match the existing FAYQ UI | Copy from the owner |
| `web-design-guidelines` | Accessibility and UX review of the new pages | Copy from the owner |
| `playwright-best-practices` | Browser end-to-end tests of the flow, in Arabic and English | Copy from the owner |
| `systematic-debugging` | Any failing test or bug while working | Copy from the owner |
| `verification-before-completion` | Before saying "done": run the checks and attach the evidence | Copy from the owner |
| `ponytail` | Keep changes minimal; don't over-engineer | Copy from the owner |

**Installing copied skills:** the owner's skills live in `C:\Users\<owner>\.gemini\config\skills\<skill-name>\`. Copy each folder to the same path on your machine (`%USERPROFILE%\.gemini\config\skills\`), then restart Antigravity. If you use a different agent, put the folders in that agent's skills directory.

---

## 1. Current state (what exists today)

| Scenario | Today | Files |
|---|---|---|
| Change password while logged in | ✅ Works. Requires the current password, hashes with Argon2, revokes all *other* sessions, uses an optimistic `OFFER_CHANGED` guard, plus a rate limit, Origin check and CSRF check | `server/src/modules/identity/profile.ts`, `routes.ts` → `PATCH /profile`, `client/.../AccountSettings.tsx` |
| Forgot password | ❌ Missing. The login page only shows the link "نسيت كلمة المرور؟ تواصل مع فريق الدعم" | `client/src/features/identity/pages/LoginPage.tsx` (~L129), `HelpPages.tsx` |
| Admin resets a student's password | ❌ Missing. `PATCH /admin/students/:id/profile` has no password field | `routes.ts` (~L294), `student-profile.ts` |

**Problem:** students are sent to support, but support has no tool to help them. The only option is editing the database by hand: no audit record, sessions stay signed in, and admins can be socially engineered.

---

## 2. Scope

- **Phase B: Self-service "Forgot password" by email (the main path)** through **Cloudflare Email Sending** from `no-reply@fayqedu.com` as `FAYQ`. The owner is on the Workers Paid \$5 plan: 3,000 emails/month included, about \$0.35 per extra 1,000. Available to **STUDENT and ADMIN** accounts.
- **Phase A: Admin-assisted reset (fallback)** for students who lost access to their Gmail. Students only.
- **Out of scope:** SMS, new email verification (Google already verifies emails), changing the login email or phone.

---

## 3. Phase A: Admin-assisted reset

### 3.1 Schema (Prisma migration)
- `User.mustChangePassword Boolean @default(false)`
- `User.passwordChangedAt DateTime?`
- Audit: reuse the existing admin audit pattern if one exists. Otherwise add `PasswordResetAudit { id, actorId, targetUserId, method ('ADMIN'|'EMAIL'), reason?, ip, createdAt }`.

### 3.2 Endpoint
`POST /admin/students/:studentId/password-reset`
- Middleware order matches the existing admin routes: `limit('admin-password-reset', …)` → `requireOrigin` → `requireAuth` → `requireAdmin` → `requireSessionCsrf`.
- Body: `{ adminPassword: string, reason: string (3–300 chars) }`.
- **Step-up:** verify `adminPassword` against the *admin's own* hash. If wrong, return `401 INVALID_CREDENTIALS`.
- The target must be a **STUDENT**. If it's an ADMIN, return `403 FORBIDDEN`. If it doesn't exist, return `404`.
- Generate a 12–16 character temporary password with `crypto.randomInt` from an alphabet without look-alikes (no `0/O/1/l/I`).
- **One transaction:** update `passwordHash` (Argon2 through the existing `hashPassword`), set `mustChangePassword=true` and `passwordChangedAt=now`, revoke **all** sessions (`revokeReason: 'admin-password-reset'`), write the audit row, and create an in-app notification for the student.
- Response: `{ temporaryPassword }` with `Cache-Control: no-store`. **Never log it.** It is shown once only.
- Rate limit: 10 per hour per admin.

### 3.3 Enforce the forced change
- When the session's user has `mustChangePassword=true`, allow only `GET /me`, `PATCH /profile` (password change), `POST /logout` and the refresh/CSRF endpoints. Every other endpoint returns `403 PASSWORD_CHANGE_REQUIRED`.
- `GET /me` returns `mustChangePassword` so the client can route to the forced-change screen.
- A successful `PATCH /profile` with a new password clears the flag and sets `passwordChangedAt`.

### 3.4 Support identity checklist (proposed default; the owner may revise it)
Phase A is only for students who **can't use the email flow** (they lost their Gmail). Before resetting, the admin must tick **all** of these required checkboxes in the dialog:
1. The student is contacting us **from the registered mobile number** (support calls back on that number if unsure).
2. The student correctly states the **registered email** and **full name**.
3. The student confirms **one account fact**: the name of a course they're subscribed to **or** the amount of their last recharge request.
4. If the student is under 18 and something doesn't match, confirm with the **registered parent phone** (`parentPhone`).
5. The student was told to try **"نسيت كلمة المرور؟" first**, and it didn't work.

If any check fails, **don't reset**. The temporary password is only ever sent to the registered mobile number (call or WhatsApp to that number), never to a different number or email.

---

## 4. Phase B: Self-service reset by email (Cloudflare)

### 4.1 One-time Cloudflare setup (the owner or you, with access)
1. `fayqedu.com` must be on Cloudflare DNS. Enable **Email Sending** (Dashboard → Email Service, or `npx wrangler email sending enable fayqedu.com`).
2. Add the SPF, DKIM and DMARC records Cloudflare shows for **`fayqedu.com`**. Start DMARC at `p=none`, then move to `quarantine`. Sender: **`no-reply@fayqedu.com`**, name **`FAYQ`**.
3. Create an **API token with the Email Sending permission only**.
4. Server secrets (never in git or the client): `CF_ACCOUNT_ID`, `CF_EMAIL_API_TOKEN`, `EMAIL_FROM=no-reply@fayqedu.com`, `EMAIL_FROM_NAME=FAYQ`, `APP_PUBLIC_URL=https://fayqedu.com`, `EMAIL_DRIVER` (`cloudflare` | `console`). Add them to `.env.example` with placeholders and to the config validation in `server/src/config.ts`.
5. New accounts start with a low daily limit that rises over time, so send real test emails before launch.

### 4.2 Email client: `server/src/infra/email.ts`
- `sendEmail({ to, subject, html, text })`.
- `cloudflare` driver: `POST https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/email/sending/send` with `Authorization: Bearer {CF_EMAIL_API_TOKEN}` and body `{ to, from: { address, name }, subject, html, text }`. Note that the REST API uses `address` and snake_case fields; check against the skill's `references/rest-api.md`.
- 5-second timeout, 2 retries with backoff on 429 and 5xx, no retry on 4xx. Log only the message id and status, **never the body or link**.
- `console` driver for Docker development and tests: writes to an in-memory or test outbox so tests can read the link.
- Always send **both HTML and text**. Use the student's UI language when known (Arabic by default).

### 4.3 Schema
```
PasswordResetToken {
  id          String   @id
  userId      String   (index)
  tokenHash   String   @unique   // SHA-256 of the raw token
  expiresAt   DateTime            // now + 30 min
  usedAt      DateTime?
  requestedIp String?
  createdAt   DateTime @default(now())
}
```

### 4.4 Endpoints
**`POST /auth/password-reset/request`** `{ identifier }` (email or phone, normalized with the same login normalizer)
- Always respond `200 { ok: true }` with the same body and similar timing, whether or not the account exists.
- Rate limits: 5 per hour per IP and 3 per hour per identifier, using the existing limiter (Redis in prod).
- If the user exists (**STUDENT or ADMIN**; admins recover the same way, per owner answer 6):
  - Invalidate previous unused tokens.
  - Create a 32-byte `crypto.randomBytes` token encoded base64url.
  - Store only its hash.
  - Queue the email through the existing outbox/async pattern (`notifications/delivery.ts` style) so response time doesn't reveal whether the account exists.
- Link: `${APP_PUBLIC_URL}/#/reset-password?token=…`. **Never build URLs from the `Host` header.**
- Requires `requireOrigin` and CSRF, matching the existing public auth POST pattern (login and register).

**`POST /auth/password-reset/confirm`** `{ token, newPassword }`
- Hash the token and look it up. If it's missing, expired or used, return `400 RESET_TOKEN_INVALID` (one code for all three cases).
- Apply the same password policy as registration (`validation.ts` and `passwordValidation.ts`).
- **One transaction:** update the hash, set `passwordChangedAt`, clear `mustChangePassword`, mark the token used (use a conditional update `where: { id, usedAt: null }` and check the count to stop double use), revoke **all** sessions (`'password-reset'`), and write the audit row.
- Afterwards, send a "password changed" email and an in-app notification.
- Don't log in automatically. Redirect to login with a success popup.
- Rate limit: 10 per hour per IP.

### 4.5 Hardening
- Remove the token from Nginx access logs. Set `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on the reset page and responses.
- The client must not store the token anywhere (no localStorage or sessionStorage). Read it from the URL once, then clear it with `history.replaceState`.
- A cleanup job deletes tokens older than 24 hours.

---

## 5. Frontend design: match the existing website

Follow `reports-and-markdown-files/design.md` (FAYQ cyan/black/white identity). **Reuse the existing components; don't create new visual styles.**

**Copy the structure of `LoginPage.tsx` exactly:**
- `<Container>` → `<Card elevated className="form-card mx-auto my-6 w-full max-w-[540px] rounded-2xl !p-6 text-start sm:my-10 sm:!p-8">`
- Header: `.auth-form-header` with `<BrandMark size="md" />` centered, and an `h1` with `ref={titleRef} tabIndex={-1}` and `text-2xl font-extrabold text-ink sm:text-3xl` (focus goes to it on page load, as on Login).
- Errors: `<Notice kind="error">` with `localize(t, errorCode)`.
- Inputs: `<Field>` + `textInputClassName(...)`. Identifier and password fields use `dir="ltr"`, while labels stay RTL in Arabic.
- Password fields: reuse `PasswordFields.tsx` (show/hide eye toggle, confirm field, `passwordValidation.ts`).
- Buttons: shared `<Button>`, primary for the main action and secondary for "back to login", inside a centered `.form-actions`.
- Success: the shared **success popup stack** (2026-10-08), not a new toast.
- Disabled buttons: show the reason next to the button (owner rule, 2026-10-04), for example "استنّى… بنبعت الرسالة".

**Tokens and rules:**
- Use semantic Tailwind tokens only (`text-ink`, `bg-canvas`, primary, success…). **No hex colors in the new code**, so owner color changes still apply everywhere.
- Must work in dark and light themes, RTL and LTR, and both the mobile bottom dock and desktop layouts.
- Arabic font Noto Sans Arabic, 16px/1.75, no letter-spacing on Arabic.
- Field and button radius 8px, card radius as on Login, spacing scale 4/8/12/16/24/32.
- Never rely on color alone: icons plus text for success and error.

**New pages and routes (register them in `screens.tsx` and the router):**
1. `#/forgot-password` → `ForgotPasswordPage.tsx`
2. `#/reset-password?token=` → `ResetPasswordPage.tsx`
3. Forced change → `ForceChangePasswordPage.tsx`, shown automatically when `/me.mustChangePassword` is true
4. Admin: a **"إعادة تعيين كلمة المرور"** button in the admin student profile → a dialog with the checklist, a reason field, the admin's password, and the result shown once with a copy button

**Edit:** in `LoginPage.tsx`, change the support link to `#/forgot-password`. In `HelpPages.tsx`, describe the real process (copy below).

---

## 6. Student-facing copy (Arabic first, matching the site's friendly Egyptian tone)

The site already speaks in a simple, friendly tone, for example "راجعهم وجرّب تاني" and "استنّى شوية". Keep the same style: short, clear, no technical terms. Add every key to `client/src/locales/ar.ts` **and** `en.ts`.

### صفحة "نسيت كلمة المرور" (`#/forgot-password`)
| Key | العربي | English |
|---|---|---|
| `forgotTitle` | نسيت كلمة المرور؟ | Forgot your password? |
| `forgotIntro` | ولا يهمك! اكتب الإيميل (Gmail) أو رقم الموبايل اللي سجّلت بيه، وهنبعت على الـ Gmail بتاعك لينك تعمل منه كلمة مرور جديدة. | No worries! Enter the Gmail or mobile number you signed up with, and we'll send a link to your Gmail to set a new password. |
| `forgotField` | البريد الإلكتروني أو رقم الموبايل | Email or mobile number |
| `forgotSubmit` | ابعتلي اللينك | Send me the link |
| `forgotSending` | استنّى… بنبعت الرسالة | Sending… |
| `forgotSent` | لو الحساب ده موجود عندنا، هتلاقي رسالة على الإيميل خلال دقايق. افتحها واضغط على اللينك. | If this account exists, you'll get an email within minutes. Open it and tap the link. |
| `forgotCheckSpam` | مش لاقي الرسالة؟ بص في الـ Spam أو الرسائل غير المرغوب فيها. | Can't find it? Check your Spam/Junk folder. |
| `forgotNoEmail` | مش قادر تفتح الإيميل (Gmail) اللي سجّلت بيه؟ كلّم الدعم من رقم موبايلك المسجّل وهيساعدوك. | Can't open the Gmail you signed up with? Contact support from your registered mobile number and they'll help. |
| `backToLogin` | رجوع لتسجيل الدخول | Back to sign in |

### صفحة "كلمة مرور جديدة" (`#/reset-password`)
| Key | العربي | English |
|---|---|---|
| `resetTitle` | اعمل كلمة مرور جديدة | Set a new password |
| `resetIntro` | اختار كلمة مرور جديدة وسهل تفتكرها، بس صعب حد يخمّنها. | Choose a new password that's easy for you to remember but hard to guess. |
| `resetSubmit` | حفظ كلمة المرور | Save password |
| `resetSuccess` | تمام! غيّرنا كلمة المرور. سجّل دخول بالكلمة الجديدة. | Done! Your password was changed. Sign in with the new one. |
| `err_RESET_TOKEN_INVALID` | اللينك ده انتهى أو اتستخدم قبل كده. اطلب لينك جديد. | This link expired or was already used. Request a new one. |
| `resetRequestNew` | اطلب لينك جديد | Request a new link |

### تغيير إجباري بعد ما الدعم يغيّرها (`ForceChangePasswordPage`)
| Key | العربي | English |
|---|---|---|
| `forceTitle` | لازم تغيّر كلمة المرور | Please change your password |
| `forceIntro` | الدعم عملّك كلمة مرور مؤقتة. علشان أمان حسابك، اختار كلمة مرور جديدة دلوقتي. | Support gave you a temporary password. For your account's safety, choose a new one now. |
| `fieldTempPassword` | كلمة المرور المؤقتة | Temporary password |
| `err_PASSWORD_CHANGE_REQUIRED` | غيّر كلمة المرور الأول علشان تكمل. | Change your password first to continue. |

### صفحة المساعدة: "تسجيل الدخول وكلمة المرور"
> **نسيت كلمة المرور؟ اعمل كده:**
> 1. اضغط **"نسيت كلمة المرور؟"** في صفحة تسجيل الدخول.
> 2. اكتب الـ Gmail أو رقم الموبايل اللي سجّلت بيه.
> 3. افتح الـ Gmail بتاعك، هتلاقي رسالة من **FAYQ**. اضغط على اللينك (اللينك شغال **30 دقيقة** بس).
> 4. اكتب كلمة مرور جديدة واحفظها، وبعدين سجّل دخول.
>
> **مش قادر تفتح الـ Gmail بتاعك؟** كلّم الدعم من رقم موبايلك المسجّل. هيسألوك كام سؤال علشان يتأكدوا إنك صاحب الحساب، ويدّوك كلمة مرور مؤقتة، وأول ما تدخل هنطلب منك تغيّرها.
>
> ⚠️ **مهم:** محدش من الدعم هيطلب منك كلمة المرور بتاعتك أبدًا. متبعتهاش لأي حد.

English version: the same four steps plus the two notes, using the English strings above.

### الإيميل (عربي + إنجليزي في نفس الرسالة، العربي الأول و`dir="rtl"`)
- **Subject:** `FAYQ | لينك تغيير كلمة المرور`
- **Body:**
  > أهلاً {الاسم} 👋
  > حد طلب تغيير كلمة المرور لحسابك على FAYQ.
  > **[اعمل كلمة مرور جديدة]** ← button using the brand primary color
  > اللينك شغال لمدة 30 دقيقة ولمرة واحدة بس.
  > لو مش إنت اللي طلبت، تجاهل الرسالة دي، وحسابك في أمان.
- **"Password changed" email:** "اتغيّرت كلمة المرور بتاعة حسابك. لو مش إنت اللي غيّرتها، كلّم الدعم فورًا."
- Email styling: a simple single-column table layout with inline styles. The Obsidian `#070a0d` header with the FAYQ wordmark and a Cyan `#00c8dc` button with dark ink text are the only allowed hex values, because email clients can't read CSS variables. Include a plain-text version.

### Admin dialog (Arabic)
- Title: **إعادة تعيين كلمة مرور الطالب**
- Checklist: the owner's verification items, each as a required checkbox.
- Fields: سبب إعادة التعيين، كلمة المرور بتاعتك (للتأكيد)
- Result: "كلمة المرور المؤقتة: `XXXX` — هتظهر مرة واحدة بس. ابعتها للطالب على رقمه المسجّل، وهو هيغيّرها أول ما يدخل." + a copy button

---

## 7. Tests (Docker)

**Server integration (`server/tests/integration/password-recovery.test.ts`):**
- Request: known and unknown identifiers give an identical response; the rate limit triggers; ADMIN accounts also receive the email (owner answer 6); only the hash is stored; older tokens are invalidated.
- Confirm: valid → password changes and all sessions are revoked. Expired, used, wrong and double-submitted (concurrent) tokens → `RESET_TOKEN_INVALID`. The policy is enforced.
- Admin reset: a non-admin gets 403; a wrong admin password gets 401; an ADMIN target gets 403; sessions are revoked; the audit row is written; the temporary password works once; `mustChangePassword` blocks other routes until changed.
- Nothing sensitive in the logs: assert no token or temporary password in the captured log output.

**Client and E2E (Playwright):** the full forgot → email (console outbox) → reset → login flow in **Arabic and English**, **dark and light**, **mobile and desktop**; the forced-change redirect; the admin dialog; keyboard-only navigation; focus moves to the `h1`.

**Commands:** use the existing Docker compose test scripts from `reports-and-markdown-files` / the M-milestone runbooks. Run lint, typecheck, unit, integration and E2E. All must pass.

---

## 8. Order of work

1. Owner approved (2026-12-09) → record the new decision in `decisions.md` first.
2. Phase A: schema → endpoint → forced change → admin UI → tests.
3. Cloudflare setup for `fayqedu.com` → `email.ts` with the console driver first.
4. Phase B: schema → endpoints → pages → copy → email templates → tests.
5. Run the `security-review` checklist, then `web-design-guidelines` on the new pages, then `verification-before-completion`.
6. Write the report in `reports-and-markdown-files/security/password-recovery-report-<date>.md` with commands and outputs as evidence. **Don't commit or push without the owner's approval.**

## 9. Decisions (resolved 2026-12-09)
| # | Decision |
|---|---|
| 1 | Build Phase A **and** Phase B |
| 2 | Use the proposed checklist in §3.4; the owner reviews it in the final report |
| 3 | Sender `no-reply@fayqedu.com`, name `FAYQ` |
| 4 | No new email verification: Google OAuth already verifies emails at registration |
| 5 | No phone-only accounts and no SMS: Google verification is mandatory |
| 6 | Admins use the same Phase B email flow as students |

**Admin emails are verified too:** every admin first registers as a STUDENT through the normal Google-verified sign-up, and the owner then promotes the role to ADMIN in Cloudflare. So admin emails are Google-verified like students', and Phase B works for admins with no extra step. Don't change this promotion process. Phase A still refuses ADMIN targets.
