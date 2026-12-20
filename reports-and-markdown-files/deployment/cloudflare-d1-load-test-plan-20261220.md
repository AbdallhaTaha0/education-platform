# Cloudflare D1 / Workers Load-Test Plan (2026-12-20)

- **Work package:** `WP-P2-5.4` (Capacity Qualification Plan)
- **Owner decision:** `OD-11=A` — **Staging Worker + D1 clone only.** Never target production (`https://fayqedu.com` or `fayq-platform-db`).
- **Sequencing prerequisite:** Must execute **only after `WP-P1-1`** (D1 atomicity/compensation and freeze-termination fixes) is merged and deployed to staging.
- **Tooling:** k6 (preferred) or Artillery.
- **Important:** **Zero load was executed while authoring this plan.** This document defines the safe staged execution plan, cost guards, abort criteria, and cleanup steps.

---

## 1. Environment & Isolation Rules

1. Deploy a dedicated staging Worker (e.g. `fayq-education-platform-staging`) bound to:
   - Cloned / synthetic D1 database (`fayq-platform-db-staging` — **no real student PII or payment proofs**)
   - Dedicated KV namespace (`SESSION_KV` staging)
   - Dedicated Durable Object namespaces (`MUTEX_DO`, `USER_REALTIME_DO`)
   - Dedicated R2 staging bucket (`fayq-lesson-files-staging`)
   - `EMAIL_DRIVER = "console"` (never send real emails during load tests)
   - `CODING_IDE_ENABLED = "false"` (matches production `wrangler.toml`)
2. Seed synthetic load-test data:
   - Published courses, plans, packages, subjects, teachers
   - Pool of synthetic `STUDENT` accounts with pre-seeded wallet balances (created ahead of time to avoid triggering `RL_LOGIN` registration/auth storms unnecessarily)
   - Pre-warmed synthetic lesson media metadata in staging R2 (no real copyrighted video)

---

## 2. Traffic Mix Assumptions (**Open Inputs — Confirm Before Running**)

These percentages are planning defaults, not measured production telemetry. Adjust with the owner before Stage 3+.

| Flow | Default Share | Key Endpoints | Edge Cache / Binding Impact |
| --- | --- | --- | --- |
| Public browse / SSR | 40% | `GET /ar`, `GET /en`, `GET /api/catalog/courses`, `GET /api/catalog/subjects`, `GET /api/catalog/teachers` | Edge cache (60s SSR, 30s public catalog API); low D1 reads on hit |
| Course / plan lookup | 15% | `GET /api/catalog/courses/:slug`, `GET /api/catalog/plans/:planId`, `GET /api/catalog/packages` | D1 read replica with `edu_d1_bm` bookmark |
| Authenticated learning & heartbeat | 30% | `GET /api/learning/dashboard`, `POST /api/learning/playback/...`, `POST /api/learning/heartbeat` | D1 primary/session + `RL_PLAYBACK` (600/60s) + `RL_HEARTBEAT` (120/60s) + `USER_REALTIME_DO` |
| Wallet / purchase checkout | 5% | `GET /api/wallet`, `POST /api/wallet/purchases` (idempotency keys) | `MUTEX_DO` per-wallet lock + D1 primary write |
| Auth (login / refresh) | 10% | `POST /api/auth/login` (PBKDF2 100k CPU), `POST /api/auth/refresh` | `RL_LOGIN` (10/60s per IP), `RL_REFRESH` (30/60s per IP), Worker CPU budget |

**Open inputs to confirm with owner before running:**
1. Peak concurrent users target composition (logged-in viewers vs anonymous catalog browsers).
2. Expected simultaneous logins per minute (e.g., exam-night burst vs steady trickle) — PBKDF2-SHA256 at 100,000 iterations is CPU-bound per login.
3. Expected video segment/material fetch cadence against staging R2 vs CDN.
4. Whether staging rate limits match `wrangler.toml` (`RL_LOGIN=10/60s`, `RL_REFRESH=30/60s`, `RL_PUBLIC=60/60s`, `RL_PLAYBACK=600/60s`, `RL_HEARTBEAT=120/60s`, `RL_MATERIALS=300/60s`) and how multi-IP load generators avoid false single-IP 429s.

---

## 3. Cookie & CSRF Handling (k6 / Artillery)

The platform uses cookie-based sessions with double-submit CSRF (`server/src/modules/identity/cookies.ts`, `server/src/worker.ts`):
- Use a **per-VU cookie jar** (never share jars across virtual users).
- Track all four cookies automatically:
  - `edu_access` (`HttpOnly; SameSite=Lax; Path=/api; Secure`)
  - `edu_refresh` (`HttpOnly; SameSite=Lax; Path=/api/auth; Secure`)
  - `edu_csrf` (`SameSite=Lax; Path=/; Secure`, JS-readable)
  - `edu_d1_bm` (`HttpOnly; SameSite=Lax; Path=/api; Secure`, D1 read-your-writes bookmark)
- For every mutating request (`POST`, `PATCH`, `DELETE`), read `edu_csrf` from the VU's cookie jar and send it in the CSRF header expected by the API (matching browser behavior).
- Always generate a unique `Idempotency-Key` per logical purchase attempt (and test a small retry slice reusing the same key to verify idempotency under contention).
- Store staging test credentials in runtime env vars (`LOADTEST_USER_POOL_FILE` / ephemeral secrets) — never commit them.

---

## 4. Cloudflare Cost Guards (D1 / DO / KV / R2)

Before starting any stage, configure hard billing/usage alerts in Cloudflare Dashboard and estimate stage budgets:

| Resource | Primary Cost Driver | Guardrail / Budget Check |
| --- | --- | --- |
| **D1** | Rows read & rows written | Verify `EXPLAIN QUERY PLAN` on hot queries first; cap stage duration; track `rows_read`/`rows_written` delta after each stage. Confirm read-replica bookmark cookie avoids routing 100% of anonymous GETs to primary. |
| **Durable Objects (`MUTEX_DO`, `USER_REALTIME_DO`)** | Requests, duration, SQLite storage ops | Verify idle crons make 0 DO calls (cost-guard query in `worker.ts`). Keep WebSocket fan-out synthetic and disconnect cleanly on VU teardown. |
| **KV (`SESSION_KV`)** | Reads/writes/deletes | Verify hot public endpoints hit Edge Cache instead of KV; cap auth-login burst per stage. |
| **R2 (`MEDIA_BUCKET`)** | Class A (writes) / Class B (reads) ops | Use small synthetic objects in staging; **no** multi-GB video egress loops during API/D1 load testing. |
| **Workers CPU** | `PBKDF2-SHA256` (100k iter) + SSR render | Monitor Workers Analytics CPU time p50/p95/p99 per route, especially `/api/auth/login`. |

**Hard spend cap rule:** Stop immediately if staging daily projected spend for D1/DO/KV/R2 exceeds the owner-approved test budget (set exact USD cap before Stage 2).

---

## 5. Staged Ramp Plan Toward 10,000 Concurrent Users

Each stage requires reviewing metrics & Cloudflare Analytics before promoting to the next stage. **Do not jump straight to 10,000 VUs.**

| Stage | Target Concurrent VUs | Ramp-Up | Hold | Ramp-Down | Gate to Advance |
| --- | --- | --- | --- | --- | --- |
| **0 — Smoke** | 5 VUs | 30s | 2m | 30s | 0% unexpected 5xx; cookies/CSRF/bookmark verified end-to-end |
| **1 — Baseline** | 100 VUs | 2m | 5m | 1m | Establish per-route p50/p95/p99, D1 rows/req, DO ops/req |
| **2 — Moderate** | 500 VUs | 3m | 10m | 2m | API p95 ≤ 400ms (read) / ≤ 800ms (write), 5xx < 0.5% |
| **3 — Growth** | 2,000 VUs | 5m | 10m | 2m | API p95 ≤ 500ms (read) / ≤ 1,000ms (write), 5xx < 0.5%, D1 contention acceptable |
| **4 — High Load** | 5,000 VUs | 10m | 10m | 3m | API p95 ≤ 750ms (read) / ≤ 1,500ms (write), 5xx < 1%, no DO alarm/lock starvation |
| **5 — Target Peak** | 10,000 VUs | 15m | 15m | 5m | API p95 ≤ 1,000ms (read) / ≤ 2,000ms (write), 5xx < 1%, wallet ledger reconciliation passes 100% |

**Post-stage integrity check (Stages 2–5):**
- Run wallet ledger reconciliation query on staging D1: sum of `WalletLedgerEntry` == `Wallet.balancePiastres` for every synthetic user touched.
- Confirm zero duplicate `Subscription` rows for the same idempotency key.
- Confirm zero leaked active `PlaybackReference` rows beyond expected test TTL.

---

## 6. Abort Criteria (Immediate Stop)

Halt the load generator immediately (`Ctrl+C` / kill runner / k6 thresholds with `abortOnFail: true`) if any of the following trigger:

1. **5xx error rate** > 2% over any rolling 60-second window (excluding expected validation tests).
2. **D1 lock/busy/overloaded errors** (`D1_ERROR`, SQLite busy, or timeout) > 1% over 60 seconds.
3. **Auth CPU exhaustion** — Cloudflare Workers CPU limit exceeded errors (`1102`) > 0.5%.
4. **Wallet integrity mismatch** detected during live sampling or post-stage reconciliation.
5. **Unexpected 429 rate** > 5% on non-rate-limit-test scenarios (indicates misconfigured IP sharding or overly tight limit).
6. **Staging cost alert** fires or projected spend breaches the owner-approved test cap.
7. **Production traffic contamination** — any indication requests hit `fayqedu.com` instead of the staging origin.

---

## 7. Post-Test Cleanup

1. Stop all k6/Artillery runner instances and close open WebSocket connections.
2. Delete synthetic load-test records from staging D1 (or drop/recreate `fayq-platform-db-staging` from clean migration + minimal seed).
3. Remove synthetic test objects from `fayq-lesson-files-staging` R2 bucket.
4. Purge/expire staging `SESSION_KV` test session keys if keeping the staging environment live.
5. Record final findings (actual achieved VUs, bottleneck route, p50/p95/p99, D1/DO/KV/R2 usage delta, CPU time, and recommended mitigations) in a companion report — never mark 10,000-user certification achieved unless Stage 5 actually completes cleanly with evidence.
6. Confirm zero changes were made to production `fayqedu.com`, `fayq-platform-db`, or `fayq-lesson-files-prod`.
