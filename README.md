# FAYQ — Education Platform

**تعلمها. برمجها. حققها.**

FAYQ is a bilingual (**Arabic RTL primary**, **English LTR secondary**) recorded programming courses platform for Egyptian secondary students (`أولى ثانوي` / `تانية ثانوي`), deployed on **Cloudflare Workers + D1 + R2 + KV + Durable Objects**.

- **Live Deployment**: https://fayq-education-platform.at010abdallha.workers.dev

---

## Core Capabilities

- **Bilingual Public Catalog & SSR**: Fast edge-rendered Arabic/English course catalog, package offers, and course details with light/dark theme support.
- **Role-Based Workspaces (`STUDENT` & `ADMIN`)**: Cookie-based session authentication (`HttpOnly` access/refresh cookies + CSRF synchronizer), Google OAuth verification, and student profile/parent phone validation.
- **Manual EGP Wallet & Recharge Verification**: InstaPay & Vodafone Cash transfer instructions with one-tap copy, client-side receipt photo compression, live preview, optional reference number, and admin receipt verification queue.
- **Recorded Video Learning & Assessments**:
  - R2 range-streaming (`HTTP 206`) with watermarking, concurrent session limits, mobile double-tap ±10s seek, desktop keyboard shortcuts, remembered playback speed/volume, and personal timestamped study notes.
  - Multiple-choice and essay assignments (text + private R2 solution photos) with inline admin grading, quick feedback templates, and lesson progression locks.
- **Real-Time Push Updates (Zero Polling)**: Per-user hibernating Cloudflare `UserRealtimeDurableObject` WebSockets push live updates to notifications, admin queues/submissions, and student wallet balances without polling or full-table D1 scans.

---

## Repository Structure

| Path | Description |
| --- | --- |
| `client/` | React + Vite + TypeScript frontend (SPA + SSR bundle for Cloudflare Workers Assets) |
| `server/` | Express + Prisma + Cloudflare Worker adapter (`D1`, `R2`, `KV`, `Durable Objects`) |
| `wrangler.toml` | Cloudflare Workers, D1, R2, KV, Durable Objects, and cron trigger configuration |
| `.github/workflows/ci-deploy.yml` | CI typecheck/test suite + automatic Cloudflare Workers & D1 deployment |
| `docker/` | Local Docker development and verification setup |
| `reports-and-markdown-files/` | Historical architecture decisions, milestone reports, and design docs |

---

## Development & Verification

```bash
# Install dependencies
npm --prefix client ci
npm --prefix server ci

# Frontend typecheck, unit tests, and Cloudflare SPA + SSR build
npm --prefix client run typecheck
npm --prefix client test
npm --prefix client run build:cloudflare

# Backend build, typecheck, and unit tests
npm --prefix server run build
npm --prefix server run typecheck
npm --prefix server run test:unit

# Dry-run Cloudflare Worker bundle
npx --prefix server wrangler deploy --dry-run --config wrangler.toml
```

---

## Deployment

Pushing to the `deployment` branch triggers `.github/workflows/ci-deploy.yml`, which runs all frontend/backend checks, applies remote D1 migrations, deploys the Worker + static assets to Cloudflare, and verifies `/api/health/ready`.
