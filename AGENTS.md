# Project Agent Entry Point — FAYQ (`education-platform`)

**Precedence:** When operating inside the Company OS workspace (`F:\Work`), the root `F:\Work\AGENTS.md` and canonical Company OS skills (`.agents/skills/role-*`, `proc-*`) take precedence over this file. Always read `PROJECT.md` and `docs/status/STATUS.md` before starting work.

## 1. Authoritative Live Architecture (Cloudflare Workers)
FAYQ (`https://fayqedu.com`) is a live bilingual (**Arabic RTL primary**, **English LTR secondary**) recorded-courses platform deployed on **Cloudflare Workers + D1 + R2 + KV + Durable Objects**:
- **Frontend (`client/`):** React 18 + TypeScript + Vite 6 dual build (`client/dist` static assets + `client/dist-ssr/entry-server.mjs` edge SSR bundle).
- **Backend (`server/`):** Single monolithic Express 4 + TypeScript app (`server/src/app.ts`) bridged inside a Cloudflare Worker (`server/src/worker.ts`) with Prisma 6 + `@prisma/adapter-d1`.
- **Database (`DB` / `fayq-platform-db`):** SQLite on Cloudflare D1. Forward-only SQL migrations live in `server/migrations/0001_*.sql..` and are applied with `wrangler d1 migrations apply`. Prisma generates typed queries only (`prisma generate`) and does NOT apply D1 migrations.
- **Media (`MEDIA_BUCKET`):** Private Cloudflare R2 (`fayq-lesson-files-prod`) serving No-DRM 15-min signed video URLs, lesson materials, covers, recharge proofs, and essay images.
- **Coordination & Realtime:** `MutexDurableObject` (entity locking + non-60s persistent rate limits) and `UserRealtimeDurableObject` (hibernating per-user WebSockets using `Sec-WebSocket-Protocol` CSRF auth).
- **Roles:** Strictly `STUDENT` and `ADMIN` only. Auth tokens live exclusively in `HttpOnly; Secure; SameSite=Lax` cookies (never `localStorage`).

## 2. Mandatory D1 & Security Guardrails (`RISK-07`)
- **Non-Atomic Interactive `$transaction(fn)` on D1:** Cloudflare D1 does not support interactive SQL transactions (`server/src/worker.ts` runs callback queries sequentially without rollback). Every multi-statement financial, entitlement, coupon, or identity mutation MUST:
  1. Acquire sorted entity locks via `withEntityLocks(...)` (`MutexDurableObject`),
  2. Use conditional compare-and-set (`updateMany` / `$executeRaw` predicates) and idempotency keys, and
  3. Include explicit compensating rollbacks or crash-repair logic plus concurrency/failure tests.
- **D1 Parameter Ceiling:** Always batch `IN` and `createMany` queries with `server/src/infra/d1-chunk.ts` (`<= 80` params, below D1's 100-param limit).
- **Admin Security:** `ADMIN` Google OAuth login is disabled; `/api/admin/*` sits behind Cloudflare Access Zero Trust (`docs/07-operations/admin-mfa-cloudflare-access.md`). Never swallow `AuditEvent` write errors silently.
- **Secrets & Backups:** Never commit `.env*` or plaintext SQL backups. Production D1 backups are `age`-encrypted into a dedicated isolated R2 bucket (`docs/07-operations/d1-backup-restore-runbook.md`).

## 3. Legacy / Dormant Components (Do Not Treat as Live Production)
- `docker/`, `server/src/index.ts`, and `server/prisma/migrations/` (PostgreSQL) are legacy pre-Cloudflare artifacts.
- `education-drm-service/` is a dormant uninitialized submodule (`drm` config disabled in `server/src/config.ts`).
- `server/execution/` and `server/python-execution/` are dormant while `CODING_IDE_ENABLED = "false"` in `wrangler.toml`.
- `reports-and-markdown-files/` holds historical M1–M10 milestone records (except `deployment/` checklists); `PROJECT.md` and `docs/` are the live source of truth.

## 4. Branch & Release Workflow
- **Branches:** `main` (releasable default), `dev`, `testing`, `deployment` (pushing `deployment` triggers `.github/workflows/ci-deploy.yml` production auto-deploy).
- **Deploy Rule (Tier 3):** Never run `wrangler deploy`, remote D1 migrations, or push `deployment` without passing CI checks, `role-code-reviewer`, `role-qa`, `role-security-risk`, `role-judge` (`ACCEPTED`), and explicit Owner approval in the active session.
