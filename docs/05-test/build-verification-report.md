---
owner: role-qa
status: approved
inputs:
  - package.json
  - client/package.json
  - server/package.json
  - .github/workflows/ci-deploy.yml
  - wrangler.toml
version: 1.0
date: 2026-12-20
---

# Build & Verification Report: `education-platform` (Onboarding Baseline)

- **Commit Verified:** `main @ 1b991ca` (*perf(worker): edge-cache public course outline and single plan GET routes (30s)*)
- **Environment:** Windows, Node `v24.22.1`, npm `11.19.1`, Wrangler `4.40.0`, Vite `6.4.4`, Prisma `6.19.3`, Vitest `4.1.11`
- **Overall Build & Test Verdict:** **PASS** (all builds, typechecks, unit tests, D1 integration tests, and Wrangler dry-run exited `0`; secret scan flagged synthetic fixtures only — tracked in `RISK-06`)

## 1. Execution Matrix

| Check | Command (from `projects/education-platform/`) | Exit | Verified Result |
| :--- | :--- | :---: | :--- |
| Client Install | `npm --prefix client ci` | `0` | 217 packages installed; postinstall verified `dash.js` ClearKey patch + `braces@3.0.3` depth guard |
| Server Install | `npm --prefix server ci` | `0` | 267 packages installed |
| Client Typecheck | `npm --prefix client run typecheck` | `0` | `tsc -b` clean |
| Client Build (SPA + SSR) | `npm --prefix client run build:cloudflare` | `0` | `patch-braces.mjs --verify` + `tsc -b` + Vite SPA (`client/dist`) + Vite SSR (`client/dist-ssr/entry-server.mjs`) built cleanly |
| Server Build | `npm --prefix server run build` | `0` | Prisma Client `6.19.3` generated + `tsc -p tsconfig.json` clean |
| Server Typecheck | `npm --prefix server run typecheck` | `0` | `tsconfig.json` + `tsconfig.tests.json` clean |
| Worker Dry-Run | `npx --prefix server wrangler deploy --dry-run --config wrangler.toml` | `0` | Total Upload `12,889.42 KiB` / gzip `2,754.34 KiB`; all 13 bindings & 11 env vars resolved |
| Client Tests | `npm --prefix client test` | `0` | `patch-braces.test.mjs` (`8/8`), `patch-dashjs.test.mjs` (`2/2`), Vitest `58/58` files (`472/472` tests) |
| Server Unit Tests | `npm --prefix server run test:unit` | `0` | Vitest `65/65` files (`894/894` tests) |
| Server D1 Integration Tests | `Push-Location server; npx vitest run tests/integration/cloudflare-d1-platform.test.ts tests/integration/password-recovery.test.ts tests/integration/coupon-d1.test.ts tests/integration/d1-hardening-integration.test.ts; Pop-Location` | `0` | Vitest `4/4` files (`21/21` tests) |
| Client Prod Audit | `npm --prefix client audit --omit=dev --audit-level=high` | `0` | `0` vulnerabilities |
| Server Prod Audit | `npm --prefix server audit --omit=dev --audit-level=critical` | `0` | `0` critical (`3` high via CLI-only `prisma -> @prisma/config -> effect <=3.22.0` `GHSA-7589-6fvf-x4pw`; `1` moderate `semver` `GHSA-rfgr-cjwv-66j6`) — tracked in `RISK-04` |
| Forbidden Secret Files | Working-tree scan (excluding `.git`, `node_modules`, `dist*`) | `0` | `0` forbidden `.env*` (other than `.env.example`), `.pem`, `.key`, or SSH key files |
| Gitleaks Dir Scan | `gitleaks dir projects/education-platform --no-banner --redact` | `1` | 43 `generic-api-key` matches: 26 in `server/tests/*`, 13 in `docker/*`, 4 in built `client/dist*` (`dashjs`); **0** in `server/src/`, `client/src/`, `wrangler.toml`, `.github/` — tracked in `RISK-06` |

## 2. Notes & Non-Executed Checks
- **Not Executed:** `55` of `59` `*.test.ts` suites under `server/tests/integration/` (legacy PostgreSQL/Docker/DRM integration suites, including the `4` excluded in `server/package.json:16`) were skipped because they target the legacy Docker/Postgres stack; only the `4` active Cloudflare D1 SQLite suites configured in `.github/workflows/ci-deploy.yml:73` were executed (`21/21` passed).
- **Company OS `scripts/secret-scan.ps1` Caveat:** Its PowerShell fallback skip list matches top-level `node_modules/` only (not nested `client/node_modules/` or `server/node_modules/`), causing it to stall on multi-package repos after `gitleaks` finishes; replaced here with direct redacted `gitleaks` + forbidden-filename verification and flagged to Owner.
- **No Production Side Effects:** Only `wrangler deploy --dry-run` was run; no remote Cloudflare D1, R2, or Worker changes were made.
