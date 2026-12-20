---
owner: role-pm
status: approved
inputs:
  - README.md
  - wrangler.toml
  - package.json
  - docs/01-requirements/product-brief.md
  - docs/03-architecture/system-overview.md
  - docs/04-risk/risk-register.md
  - docs/05-test/build-verification-report.md
version: 1.0
date: 2026-12-20
---

# Project Charter: education-platform (FAYQ)

## 1. Goal & Problem Statement
FAYQ (`fayqedu.com` — "تعلمها. برمجها. حققها.") is a live bilingual (**Arabic RTL primary**, **English LTR secondary**) recorded-courses platform built for Egyptian secondary school students (`أولى ثانوي` / `تانية ثانوي`, ages 15–18). It solves local payment friction (manual EGP wallet funding via InstaPay, Vodafone Cash, and Bank Transfer), structured learning progression (gated quizzes/assignments and protected video streaming with study notes), real-time student/admin updates, and WhatsApp-ready parent progress reporting on a low-cost Cloudflare edge stack.

## 2. Scope
- **In Scope (Live Production Baseline):**
  - Bilingual (`ar` RTL / `en` LTR) public catalog, 3-course packages, free preview lessons, dark/light themes, and edge-rendered SSR/SEO.
  - Strictly two roles (`STUDENT`, `ADMIN`) with cookie-only `HttpOnly` auth, CSRF protection, Google OAuth, admin/self-service password recovery, account freeze, and student legal consent gating.
  - Manual EGP wallet ledger (integer piastres), recharge proof submission & admin verification queue, coupons (discount & wallet credit), standalone & 3-course package purchases, and flexible subscription access modes (`DURATION`, `TERM_END`, `YEAR_END`, `UNTIL_REMOVAL`) with admin grant/revoke controls.
  - Recorded video streaming via short-lived R2 signed URLs (`No-DRM` mode, 1 concurrent stream/student, visible watermark), M10 30-second view tracking, lesson materials, and client-side timestamped notes.
  - `CHOICE` and `ESSAY` (text + private R2 photo) quizzes/assignments with concurrent admin review claims and sequential lesson progression locks.
  - Real-time push notifications via hibernating Cloudflare `UserRealtimeDurableObject` WebSockets, bulk announcements, analytics, audit logs, CSV exports, and transient WhatsApp parent progress reports.
- **Out of Scope / Dormant:**
  - Live classes/streaming, automated payment gateways, recurring billing, automated refunds/wallet adjustments, certificates, in-app chat, automated WhatsApp API sending, separate Teacher/Parent login accounts, and native mobile apps.
  - Interactive Coding IDE / Python runner (`CODING_IDE_ENABLED = "false"` in `wrangler.toml`; legacy Docker execution workers dormant).
  - Commercial Widevine/FairPlay DRM (`education-drm-service/` uninitialized legacy submodule; platform runs in No-DRM R2 signed-URL mode).

## 3. Approved Tech Stack (Onboarded Live Production Baseline)
- **Status:** Existing live production system onboarded to Company OS on `2026-12-20` (any stack changes require a Tier 2 Owner Decision).
- **Frontend:** React 18.3, TypeScript 5.6, Vite 6.4 (SPA + edge SSR bundle `dist-ssr`), Tailwind CSS 3.4, Vitest 4.1 (`client/`).
- **Backend:** Modular Express 4 + TypeScript bridged inside a Cloudflare Worker (`server/src/worker.ts` -> `server/src/app.ts`), Prisma 6.19.3 with `@prisma/adapter-d1`, Vitest 4.1 (`server/`).
- **Database & Edge Infrastructure:** Cloudflare Workers (`nodejs_compat`), Cloudflare D1 (`fayq-platform-db`, SQLite, 54 Prisma models, forward-only SQL migrations in `server/migrations/0001..0011`), Cloudflare R2 (`fayq-lesson-files-prod`), Cloudflare KV (`SESSION_KV`), Durable Objects (`MutexDurableObject`, `UserRealtimeDurableObject`), Cloudflare Email Sending (`EMAIL`), and 6 native `[[ratelimits]]` bindings.
- **Hosting / CI:** Cloudflare Workers Custom Domains (`fayqedu.com`, `www.fayqedu.com`), GitHub Actions (`.github/workflows/ci-deploy.yml`, `.github/workflows/d1-backup.yml`).

## 4. Standard Commands (Verified `2026-12-20`)
Run from `projects/education-platform/`:
- **Install:** `npm --prefix client ci` and `npm --prefix server ci`
- **Dev (Cloudflare Local):** `npm run cf:migrate:local` then `npm run cf:dev` (frontend Vite dev: `npm --prefix client run dev`)
- **Typecheck:** `npm --prefix client run typecheck` and `npm --prefix server run typecheck`
- **Test (Client):** `npm --prefix client test` (patch tests + Vitest)
- **Test (Server Unit):** `npm --prefix server run test:unit`
- **Test (Server D1 Integration):** `Push-Location server; npx vitest run tests/integration/cloudflare-d1-platform.test.ts tests/integration/password-recovery.test.ts tests/integration/coupon-d1.test.ts tests/integration/d1-hardening-integration.test.ts; Pop-Location` (`cwd` must be `server/` so `migrations/` resolves)
- **Build (Cloudflare SPA + SSR + Server):** `npm --prefix client run build:cloudflare` and `npm --prefix server run build`
- **Worker Bundle Dry-Run:** `npx --prefix server wrangler deploy --dry-run --config wrangler.toml`
- **Security Audit:** `npm --prefix client audit --omit=dev --audit-level=high` and `npm --prefix server audit --omit=dev --audit-level=critical`

## 5. Environments & Links
- **GitHub Repo:** `https://github.com/AbdallhaTaha0/education-platform.git` (privacy verification pending Owner/`gh` confirmation — see `RISK-06`)
- **Branches:** `main` (default checkout, HEAD `1b991ca`), `dev`, `testing`, `deployment` (pushing `deployment` triggers production auto-deploy in `.github/workflows/ci-deploy.yml`)
- **Dev:** Local Wrangler (`cf:dev`) / Vite (`client`)
- **Staging:** Not configured as a separate Cloudflare environment yet (`dev`/`testing` run CI checks only)
- **Production:** `https://fayqedu.com` (Tier 3 approval required before any deploy or remote D1 mutation)

## 6. Company OS Documentation Index
- Status & Tracking: `docs/status/STATUS.md`, `docs/status/BACKLOG.md`, `docs/status/decision-log.md`
- Product & Functional Baseline: `docs/01-requirements/product-brief.md`
- Architecture & Data Baseline: `docs/03-architecture/system-overview.md`
- Security & Risk Register: `docs/04-risk/risk-register.md`
- Build & Test Verification: `docs/05-test/build-verification-report.md`
- Handoffs & Judge Verdicts: `docs/handoffs/`
- **Precedence Note:** Legacy `AGENTS.md` at repo root and pre-Cloudflare docs in `reports-and-markdown-files/` describe historical Docker/PostgreSQL/DRM milestones; workspace root `AGENTS.md` and `docs/` under Company OS are authoritative for current operations.
