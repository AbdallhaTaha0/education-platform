# Live Production Verification Checklist (2026-12-20)

- **Work package:** `WP-P2-5.1` (Live Cloudflare Security & Verification)
- **Target origin:** `https://fayqedu.com` (canonical apex; `www.fayqedu.com` redirects 301)
- **Worker / bindings source:** `wrangler.toml`, `server/src/worker.ts`, `server/src/config.ts`, `server/src/modules/identity/cookies.ts`, `.github/workflows/ci-deploy.yml`
- **Important:** **NO live checks were executed while authoring this checklist.** Every unexecuted check is marked `NOT RUN — manual live check` and must be filled with timestamped evidence before sign-off. Never record secret values in this document.

---

## 1. TLS, HSTS & Security Headers (All Response Classes)

In-code controls (`server/src/worker.ts`):
- API branch (`/api/*`, including `/api/seo` 404): sets `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`, and on `https:` sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- SSR branch (`/ar`, `/en`, `/courses/*`, `/package/*`, `/packages/*`, `/support`, `/terms`, `/privacy`, `/refunds`, `/sitemap.xml`, `/robots.txt`): sets `Permissions-Policy`, `Referrer-Policy`, and on `https:` sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- Static assets branch (`ASSETS`): sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, and on `https:` sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`.

| # | Check | Command / Verification | Expected | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1.1 | HTTPS enforced / TLS 1.2+ on apex | `curl -sSI http://fayqedu.com/ar` and TLS scan | HTTP redirects to `https://`; valid cert; TLS 1.2/1.3 only | `NOT RUN — manual live check` | _paste status/headers + cert expiry_ |
| 1.2 | HSTS + `nosniff` on API (`GET /api/health/ready`) | `curl -sSI https://fayqedu.com/api/health/ready` | `strict-transport-security: max-age=31536000; includeSubDomains`, `x-content-type-options: nosniff`, `cache-control: no-store`, `x-robots-tag: noindex` | `NOT RUN — manual live check` | _paste response headers_ |
| 1.3 | HSTS + `nosniff` on cached public API (`GET /api/catalog/courses`) | `curl -sSI https://fayqedu.com/api/catalog/courses` (twice) | Same security headers on MISS and HIT; `cache-control: public, max-age=30, stale-while-revalidate=60` | `NOT RUN — manual live check` | _paste response headers_ |
| 1.4 | HSTS + `nosniff` on API 404 (`/api/seo`) | `curl -sSI https://fayqedu.com/api/seo` | HTTP 404, HSTS + `nosniff` + `cache-control: no-store` | `NOT RUN — manual live check` | _paste response headers_ |
| 1.5 | HSTS + CSP on SSR (`/ar`, `/en`) | `curl -sSI https://fayqedu.com/ar` & `/en` | HTTP 200, HSTS, `Permissions-Policy`, `Referrer-Policy`, `cache-control: no-cache, must-revalidate` | `NOT RUN — manual live check` | _paste response headers_ |
| 1.6 | HSTS + `nosniff` + immutable caching on static `/assets/*` | `curl -sSI https://fayqedu.com/assets/<hashed>.js` | HTTP 200, HSTS, `nosniff`, `x-frame-options: DENY`, `cache-control: public, max-age=31536000, immutable` | `NOT RUN — manual live check` | _paste response headers_ |

---

## 2. Canonical Redirects (`www` → apex)

In-code control (`server/src/worker.ts`): `www.fayqedu.com` returns 301 to `https://fayqedu.com<path><search>` (mapping `/` to `/ar`).

| # | Check | Command / Verification | Expected | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 2.1 | `www` root → apex `/ar` | `curl -sSI https://www.fayqedu.com/` | `301`, `Location: https://fayqedu.com/ar` | `NOT RUN — manual live check` | _paste response headers_ |
| 2.2 | `www` deep path + query preserved | `curl -sSI 'https://www.fayqedu.com/courses?grade=SECONDARY_1'` | `301`, `Location: https://fayqedu.com/courses?grade=SECONDARY_1` | `NOT RUN — manual live check` | _paste response headers_ |
| 2.3 | `sitemap.xml` & `robots.txt` reference apex only | `curl -fsS https://fayqedu.com/sitemap.xml` & `/robots.txt` | All canonical URLs use `https://fayqedu.com` (never `www.`) | `NOT RUN — manual live check` | _paste excerpt_ |

---

## 3. R2 Storage Privacy & CORS (`fayq-lesson-files-prod` / `MEDIA_BUCKET`)

| # | Check | Command / Verification | Expected | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 3.1 | Public R2.dev / custom public domain disabled | Cloudflare Dashboard → R2 → `fayq-lesson-files-prod` → Settings | Public access **disabled**; objects served only via signed URLs or Worker binding | `NOT RUN — manual live check` | _dashboard screenshot ref / note_ |
| 3.2 | Unauthenticated direct GET rejected | Request a known object key without signature | HTTP 403/404 | `NOT RUN — manual live check` | _paste status code_ |
| 3.3 | CORS allows **exact** origin only | Dashboard → R2 → CORS Policy + `OPTIONS` preflight with `Origin: https://fayqedu.com` vs `https://evil.example` | `AllowedOrigins: ["https://fayqedu.com"]` (no `*` wildcard); evil origin rejected / no ACAO header | `NOT RUN — manual live check` | _paste sanitized CORS rule_ |
| 3.4 | Signed URLs expire promptly and cover intended key only | Inspect issued playback/material/upload URL TTL & scope | Short-lived presigned URL, scoped to single object key and HTTP method | `NOT RUN — manual live check` | _paste TTL & method only (no signature)_ |

---

## 4. Transactional Email (`no-reply@fayqedu.com`)

Configured via `wrangler.toml`: `EMAIL_DRIVER = "binding"`, `EMAIL_FROM = "no-reply@fayqedu.com"`, `EMAIL_FROM_NAME = "FAYQ"`, `[[send_email]] name = "EMAIL"`.

| # | Check | Command / Verification | Expected | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 4.1 | SPF DNS record published | `dig +short TXT fayqedu.com` | Single valid `v=spf1 ...` authorizing Cloudflare Email Sending (`~all` or `-all`) | `NOT RUN — manual live check` | _paste TXT record_ |
| 4.2 | DKIM DNS records published & verified | Cloudflare Dashboard → Email → DNS + `dig` on selector | All Cloudflare DKIM selectors active/verified | `NOT RUN — manual live check` | _paste selector names + status_ |
| 4.3 | DMARC DNS record published | `dig +short TXT _dmarc.fayqedu.com` | `v=DMARC1; p=quarantine` (or `reject`/`none` during initial monitor) with `rua=` reporting mailbox | `NOT RUN — manual live check` | _paste TXT record_ |
| 4.4 | Live end-to-end send test (password reset / verification) | Trigger reset email to a controlled test mailbox | Delivered to inbox (not spam); `Authentication-Results` shows `spf=pass`, `dkim=pass`, `dmarc=pass`; From = `FAYQ <no-reply@fayqedu.com>` | `NOT RUN — manual live check` | _paste `Authentication-Results` header only_ |

---

## 5. Production Cookie Flags

In-code contract (`server/src/modules/identity/cookies.ts`, `server/src/worker.ts`):
- `NODE_ENV=production`, `COOKIE_SECURE=true` (`wrangler.toml`).
- `Domain` attribute is never set (host-only to `fayqedu.com`).

| # | Cookie | Expected Attributes | Status | Evidence |
| --- | --- | --- | --- | --- |
| 5.1 | `edu_access` | `Path=/api; Max-Age=900; SameSite=Lax; HttpOnly; Secure` (no `Domain`) | `NOT RUN — manual live check` | _paste redacted `Set-Cookie` attributes_ |
| 5.2 | `edu_refresh` | `Path=/api/auth; Max-Age=<remaining session>; SameSite=Lax; HttpOnly; Secure` (no `Domain`) | `NOT RUN — manual live check` | _paste redacted `Set-Cookie` attributes_ |
| 5.3 | `edu_csrf` | `Path=/; Max-Age<=86400; SameSite=Lax; Secure` (no `HttpOnly`, no `Domain`; non-credential CSRF token only) | `NOT RUN — manual live check` | _paste redacted `Set-Cookie` attributes_ |
| 5.4 | `edu_d1_bm` | `Path=/api; HttpOnly; SameSite=Lax; Max-Age=60; Secure` (D1 read-your-writes bookmark) | `NOT RUN — manual live check` | _paste redacted `Set-Cookie` attributes_ |

---

## 6. Secret Inventory & Rotation Schedule (Names & Locations ONLY — NEVER Values)

| Secret / Variable Name | Type | Location | Purpose | Rotation Cadence / Notes |
| --- | --- | --- | --- | --- |
| `AUTH_JWT_SECRET` | Worker secret | Cloudflare Worker (`wrangler secret put`) | Access-token signing (min 32 chars) | Every 90–180 days or on suspected exposure; invalidates active access tokens (15 min TTL). |
| `STUDENT_DATA_ENCRYPTION_KEY_B64` | Worker secret | Cloudflare Worker (`wrangler secret put`) | AES-256-GCM encryption for student national ID (base64 32-byte key) | **Do not overwrite blindly** — requires versioned re-encryption runbook to avoid unreadable ciphertexts. |
| `STUDENT_DATA_INDEX_KEY_B64` | Worker secret | Cloudflare Worker (`wrangler secret put`) | HMAC-SHA256 blind index for student national ID (must differ from encryption key) | **Do not overwrite blindly** — requires coordinated fingerprint recomputation runbook. |
| `STORAGE_ENDPOINT` | Worker secret/var | Cloudflare Worker | R2 S3-compatible HTTPS endpoint (required in prod, all-or-none) | Update only on account/endpoint change. |
| `STORAGE_REGION` | Worker secret/var | Cloudflare Worker | R2 region (`auto`) | Static unless bucket migrates. |
| `STORAGE_BUCKET` | Worker secret/var | Cloudflare Worker | Bucket name (`fayq-lesson-files-prod`) | Static unless bucket migrates. |
| `STORAGE_ACCESS_KEY_ID` | Worker secret | Cloudflare Worker (`wrangler secret put`) | R2 S3 API access key ID | Rotate every 90 days via Cloudflare R2 API Tokens (overlap window before revoking old token). |
| `STORAGE_SECRET_ACCESS_KEY` | Worker secret | Cloudflare Worker (`wrangler secret put`) | R2 S3 API secret key | Rotate together with `STORAGE_ACCESS_KEY_ID`. |
| `GOOGLE_CLIENT_ID` | Worker secret/var | Cloudflare Worker (optional) | Google OAuth client ID for Gmail verification | Update if OAuth client rotated in GCP Console. |
| `GOOGLE_CLIENT_SECRET` | Worker secret | Cloudflare Worker (optional) | Google OAuth client secret | Rotate annually or on exposure in GCP Console + Worker secret. |
| `CF_ACCOUNT_ID` | Worker secret / GH secret | Cloudflare Worker (if `EMAIL_DRIVER=cloudflare`) | Cloudflare account identifier for Email REST API | Static per account. |
| `CF_EMAIL_API_TOKEN` | Worker secret | Cloudflare Worker (only if `EMAIL_DRIVER=cloudflare`; prod currently uses `binding`) | Cloudflare Email Sending API token | Rotate every 90 days if enabled. |
| `ALLOWED_ORIGINS` | Worker var | Cloudflare Worker / default `https://fayqedu.com` | Exact approved origins for identity/CSRF checks (no wildcards) | Review whenever domains change. |
| `CLOUDFLARE_API_TOKEN` | CI secret | GitHub Actions `production` environment secrets | `wrangler d1 export`, `migrations apply`, `wrangler deploy` | Least-privilege scoped token; rotate every 90 days. |
| `CLOUDFLARE_ACCOUNT_ID` | CI secret | GitHub Actions `production` environment secrets | Target Cloudflare account for deploy workflow | Static per account. |
| Legacy `ARGON2_*` | Deprecated (ignored) | Not required | Ignored by `config.ts` (`OD-4=B`: PBKDF2-SHA256 only, 100,000 prod / 1,000 test) | Remove from dashboards/env files when convenient. |

| # | Check | Verification | Status | Evidence |
| --- | --- | --- | --- | --- |
| 6.1 | All required Worker secrets exist in `production` | `wrangler secret list` (prints names only, never values) | `NOT RUN — manual live check` | _paste secret **names** only_ |
| 6.2 | No secret values committed in repo / CI logs | Secret scan on repo + recent GH Actions logs | `NOT RUN — manual live check` | _paste scan summary_ |
| 6.3 | Pre-deploy D1 backup artifact uploaded & downloadable | GitHub Actions `pre-deploy-d1-backup-<run_id>` (14-day retention) | `NOT RUN — manual live check` | _paste run ID_ |
