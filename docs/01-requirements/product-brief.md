---
owner: role-ba
status: approved
inputs:
  - README.md
  - wrangler.toml
  - server/prisma/schema.prisma
  - client/src/routes.ts
version: 1.0
date: 2026-12-20
---

# Product & Functional Baseline: FAYQ (`education-platform`)

## 1. Product Purpose & Audience
- **Product:** **FAYQ** (*"تعلمها. برمجها. حققها."*, `https://fayqedu.com`) — a recorded-video education platform for Egyptian secondary school students (`SECONDARY_1` / `أولى ثانوي` and `SECONDARY_2` / `تانية ثانوي`, Terms 1 & 2, 27 Egyptian governorates + Other).
- **Roles (Strict 2-Role Model):** `STUDENT` and `ADMIN` only (DB enum + middleware enforced). `Teacher` is a bilingual catalog attribution entity without login; there is no separate Parent login role.
- **Languages & Themes:** Arabic (`ar`, RTL) primary and English (`en`, LTR) secondary; mandatory dual-language publication for courses/sections/lessons/plans; dark-mode default with light toggle.

## 2. Capability Map

### Public & Discovery (Edge SSR + SPA)
- Localized SSR pages (`/ar/*`, `/en/*`, `/courses/*`, `/package/*`, `/support`, `/terms`, `/privacy`, `/refunds`, `/sitemap.xml`, `/robots.txt`), `www` -> apex 301, `/` -> `/ar` 308.
- Course catalog filtering (grade, subject, teacher, year, term, kind), course outlines, cover images, 3-course package offers, and free-preview lesson playback (`isFreePreview = true` -> 30-min signed R2 redirect).

### Authentication & Identity (`/auth/*`)
- Cookie-only `HttpOnly` sessions (`edu_access` 15m JWT, `edu_refresh` 30d rotating token, `edu_csrf` double-submit, `edu_d1_bm` D1 bookmark). Single-session login revokes prior sessions; refresh token reuse revokes the entire session family.
- Registration (`STUDENT` only) with Google OAuth email verification (when configured), distinct student & parent phones, school year/governorate, and optional AES-256-GCM encrypted 14-digit Egyptian National ID.
- Self-service email password reset (30m single-use token via Cloudflare `EMAIL`) and admin-assisted temporary password reset (requires admin step-up password, sets `mustChangePassword = true`, forbids admin-on-admin reset).
- Account freeze (`disabledAt`/`disabledReason`, with last-admin & self-freeze guards) and non-dismissible student `LegalConsentModal` (`legalConsentAt`) with escape links to legal pages.

### Student Workspace (`role === 'STUDENT'`)
- **Wallet & Purchases (`/wallet/*`, `/coupons/*`):** Manual EGP recharges (`INSTAPAY`, `BANK_TRANSFER`, `MOBILE_WALLET`; receipt photo/PDF <= 5 MiB; max 10 concurrent `PENDING` requests; globally unique `(channel, referenceNorm)`), discount & wallet-credit coupons, standalone course purchases (blocks duplicate active access), and 3-course monthly packages (warns on overlap without shortening existing grants).
- **Learning & Playback (`/learning/*`):** Dashboard, course outline, progress sync, No-DRM R2 signed-URL playback (15m lease, 12m renewal, 1 concurrent stream/student with self-recovery, moving overlay watermark), M10 30-second actual-play view tracking, private R2 lesson attachments, and client-only timestamped `LessonNotes` (`localStorage`, max 50/lesson).
- **Assessments (`/assessments/*`):** `QUIZ` and `ASSIGNMENT` supporting `CHOICE` (inline auto-graded) and `ESSAY` (text <= 16k chars + private R2 solution photo, admin-graded) with unlimited retries and sequential lesson progression locks (submitted `PENDING_REVIEW` essays provisionally unlock subsequent lessons; `PreservedLessonUnlock` protects pre-rollout progress).
- **Notifications (`/notifications/*`, `WS /api/notifications/ws`):** 12 notification types pushed live over per-user hibernating `UserRealtimeDurableObject` WebSockets with HTTP fallback and 180-day retention.

### Admin Console (`role === 'ADMIN'`)
- **Identity & Security:** Student directory/profiles/freeze/temp-password/device-release; admin user creation/freeze/session revocation.
- **Catalog & Content:** Subjects, teachers, courses (working-copy revisions, `DRAFT` -> `PROCESSING` -> `READY` -> `PUBLISHED`, reversible `ARCHIVED`, durable permanent deletion), sections, lessons, reordering, free-preview toggle, video upload lifecycle, lesson attachments, and 3-course packages.
- **Finance & Operations:** InstaPay/Vodafone Cash settings & QR, manual recharge verification queue (admin-only proof viewing; `APPROVE` posts ledger credit before CAS status update), coupons CRUD, manual subscription grant/modify/revoke (immediately stops active `NO_DRM` playback on revoke/past-shorten), essay review queue (10-min claim lease + optimistic `reviewVersion`), analytics, bulk announcements, cursor-paginated audit logs, CSV exports (max 5,000 rows, formula-injection neutralized), and transient WhatsApp (`https://wa.me/...`) parent progress reports.

## 3. Feature Flags & Known Functional Gaps
- **`CODING_IDE_ENABLED = "false"` (`wrangler.toml`):** Disables practice/Python runners, coding/program assessments, and admin quota routes (`503 IDE_DISABLED`); automatically exempts coding/program assessments from lesson progression locks while keeping `CHOICE` and `ESSAY` active.
- **No-DRM Mode:** External DRM is unconfigured in production; R2 15-min signed URLs + visible watermark are active (commercial Widevine/FairPlay DRM deferred).
- **Client-Only Notes:** `LessonNotes` persist only in `localStorage` and do not sync across devices.
- **No Refunds/Wallet Adjustments:** Append-only ledger supports `CREDIT_RECHARGE` and `DEBIT_PURCHASE` only.
- **Manual Production Checklist Items Pending:** Live mailbox delivery check for `no-reply@fayqedu.com`, logged-in browser cookie attribute spot check, and signed R2 URL TTL/scope spot check (`reports-and-markdown-files/deployment/live-production-verification-checklist-20261220.md`).
