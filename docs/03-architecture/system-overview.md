---
owner: role-architect
status: approved
inputs:
  - wrangler.toml
  - server/src/worker.ts
  - server/src/app.ts
  - server/prisma/schema.prisma
  - client/vite.config.ts
version: 1.0
date: 2026-12-20
---

# System Architecture & Data Baseline: FAYQ (`education-platform`)

## 1. Live Cloudflare Workers Topology
FAYQ runs as a **single monolithic Express 4 application (`server/src/app.ts`) bridged inside a Cloudflare Worker (`server/src/worker.ts`)**, serving REST APIs, edge-rendered bilingual SSR HTML, static SPA assets, and per-user WebSockets on `fayqedu.com` (`www.fayqedu.com` 301-redirects to apex).

- **Worker Runtime:** `fayq-education-platform`, `compatibility_date = "2025-09-23"`, `compatibility_flags = ["nodejs_compat"]`.
- **Bundle Aliases:** `iconv-lite`, `pino`, and `pino-http` are shimmed under `server/src/infra/*-shim.ts` for Workers compatibility and structured log redaction.
- **Per-Request Isolation:** `AsyncLocalStorage<RequestContextStore>` isolates `env`, `ctx`, D1 bookmark/session (`DB.withSession(bookmark || 'first-primary')`), and a fresh `PrismaClient` + `PrismaD1(sessionDb)` per request while reusing one isolate-cached Express `app` via scoped binding proxies.
- **Cloudflare Bindings (`wrangler.toml`):**
  | Binding | Resource | Purpose |
  | :--- | :--- | :--- |
  | `DB` | D1 `fayq-platform-db` (`3dab8ac6-cada-4dfe-ade2-d06fca2d4d38`) | Primary SQLite datastore (`server/migrations`) |
  | `MEDIA_BUCKET` | R2 `fayq-lesson-files-prod` | Private videos, attachments, proofs, covers, essay photos, weekly DB backups |
  | `SESSION_KV` | KV `b21c5d5a050447d1850685744bf0d3f4` | Health checks & generic KV (tombstones stay isolate-local to control cost) |
  | `EMAIL` | `[[send_email]]` | Native transactional email (`no-reply@fayqedu.com`) |
  | `ASSETS` | `client/dist` (`run_worker_first` on `/api/*` + SSR routes) | Static SPA bundles & immutable `/assets/*` |
  | `MUTEX_DO` | `MutexDurableObject` (SQLite DO `v1`) | Sorted multi-key entity locks (`30s` TTL, alarm cleanup) + persistent fixed-window rate limits (~35 scopes) |
  | `USER_REALTIME_DO` | `UserRealtimeDurableObject` (SQLite DO `v1`) | Hibernating WebSockets (max 10/user, 6h cap, server-push only, instant revocation) |
  | `RL_LOGIN`, `RL_REFRESH`, `RL_PUBLIC`, `RL_PLAYBACK`, `RL_HEARTBEAT`, `RL_MATERIALS` | 6 native `[[ratelimits]]` bindings (`1001`–`1006`) | 60s IP-keyed edge rate limits (`10`, `30`, `60`, `600`, `120`, `300` req/60s) |
- **Edge Caching (`worker.ts`):** `caches.default` caches public catalog GETs (`30s`, `stale-while-revalidate=60`), versioned course covers (`?v=`, `1y immutable`), and anonymous 200 SSR HTML (`60s`, versioned `__v`).
- **Scheduled Crons (`wrangler.toml`):**
  - `*/15 * * * *`: Cost-guarded single D1 `EXISTS(...)` probe (0 DO calls when idle); reconciles pending deletions, retired R2 media, expired playback, stale `MaterialObject` rows, and notification fanout/expiry.
  - `0 2 * * *`: Daily cleanup under `cron:daily-cleanup` lock (180d recharge proofs & notifications, orphan wallet ledger check, expired reset tokens/sessions, 90d playback/practice runs, 365d audit logs, 24h abandoned media uploads; preserves `M10VideoViewSession`).

## 2. Database Schema & Migrations
- **Schema (`server/prisma/schema.prisma`, 1,184 lines):** SQLite provider with `driverAdapters`, **54 models and 14 enums** across Identity/Auth, Catalog/Academic, Wallet/Payments, Purchases/Subscriptions, Learning/View Tracking, Assessments/Dormant IDE, Notifications, and Ops/Support.
- **Active Migrations (`server/migrations/0001_init.sql` – `0011_subscription_revocation.sql`):** Forward-only SQLite DDL applied by `wrangler d1 migrations apply`. Prisma generates typed client code only and does NOT migrate D1.
  - Key migrations: `0001` baseline (51 tables), `0002` coupons/previews/announcements, `0003` perf indexes, `0004` essay review concurrency, `0005` password recovery, `0006` view session index, `0007` support address, `0008` legal consent, `0009` D1 hardening/indexes, `0010` account freeze, `0011` subscription revocation.
- **D1 Limits & PII:** `server/src/infra/d1-chunk.ts` caps `IN`/`createMany` batches at `80` params (below D1's 100-param ceiling). Egyptian national IDs use AES-256-GCM (`nationalIdCipher`) + HMAC-SHA256 blind index (`nationalIdFingerprint`) with separate 32-byte Worker secrets.

## 3. Frontend Architecture (`client/`)
- **Dual Vite Build (`client/vite.config.ts`):** Builds `client/dist/` (SPA) and `client/dist-ssr/entry-server.mjs` (`noExternal: true`), which `server/src/worker.ts` statically imports alongside raw `client/dist/index.html` for zero-disk-I/O SSR.
- **Routing & State:** Public SEO routes hydrate from inline `<script id="public-page-data">`; authenticated student/admin workspaces use lazy-loaded hash routes (`#/dashboard`, `#/learn/:slug`, `#/admin/*`, etc.). Pure React Contexts (`AuthProvider`, `LanguageProvider`, `ThemeProvider`, `NotificationsProvider`, `FeaturesProvider`) coordinate `apiFetch` (`credentials: 'include'`, `x-csrf-token`, `navigator.locks` single-flight refresh).
- **Postinstall Patches (`client/scripts/`):** `patch-dashjs.mjs` (ClearKey binary PSSH) and SHA-256-verified `patch-braces.mjs` (`braces@3.0.3` recursion-depth guard verified on every build).

## 4. Active vs. Legacy Components
| Path | Status | Notes |
| :--- | :--- | :--- |
| `wrangler.toml`, `server/src/worker.ts`, `server/src/app.ts`, `server/migrations/`, `server/prisma/schema.prisma`, `client/`, `.github/workflows/` | **Active (Production)** | Live Cloudflare Workers deployment (`fayqedu.com`), No-DRM R2 signed URLs |
| `docker/`, `server/src/index.ts`, `server/prisma/migrations/` | **Legacy** | Pre-Cloudflare PostgreSQL 16 + Redis 7 + Nginx local/Docker stack (27 historical Postgres migrations) |
| `server/execution/`, `server/python-execution/`, `server/src/grading-worker.ts` | **Dormant** | M9 isolated coding IDE execution stack (`CODING_IDE_ENABLED = "false"`) |
| `education-drm-service/` | **Dormant Submodule** | Uninitialized git submodule pointer (`160000 53de3472...`, empty directory); DRM client remains inactive in code |
| `reports-and-markdown-files/` | **Mixed** | Historical M1–M10 records; `deployment/` contains current live Cloudflare verification docs |

## 5. Key Architectural Debts
1. **Non-Atomic Interactive `$transaction(fn)` on D1 (`server/src/worker.ts:232-238`):** Interactive transaction callbacks run sequentially without SQL rollback on D1; correctness relies on `MutexDurableObject` locking, conditional `updateMany`/CAS, and compensating code.
2. **Stale Repo Docs & Legacy Naming:** Repo root `AGENTS.md` still prescribes Docker/Postgres/external DRM; `/api/health/ready` still labels D1/KV under `checks.postgres` and `checks.redis`; `server/package.json` `db:migrate` still invokes `prisma migrate deploy`.
3. **Branch/CI Alignment & No Staging Env:** Default checkout is `main`, while `.github/workflows/ci-deploy.yml` triggers on `dev`, `testing`, and `deployment` (auto-deploying `deployment` directly to production without a dedicated staging Worker/D1 environment).
4. **Backup Cadence & API Versioning Gaps:** Weekly D1 backup (`d1-backup.yml`) vs Company OS daily encrypted backup + restore drill standard; unversioned `/api/*` routes (acceptable for onboarded monolith, track before breaking changes).
