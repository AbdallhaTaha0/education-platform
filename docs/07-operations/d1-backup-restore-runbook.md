---
owner: role-devops-sre
status: approved
inputs:
  - .github/workflows/d1-backup.yml
  - .github/workflows/ci-deploy.yml
  - scripts/backup-d1.ps1
  - wrangler.toml
  - docs/04-risk/risk-register.md
version: 1.0
date: 2026-12-20
---

# Operations Runbook: Encrypted Cloudflare D1 Backup & Restore Drill (`RISK-01`)

## 1. Backup Architecture
- **No Unencrypted CI Artifacts:** `.github/workflows/ci-deploy.yml` no longer uploads unencrypted SQL dumps to GitHub Actions artifacts.
- **Daily Encrypted Offsite Backups:** `.github/workflows/d1-backup.yml` runs daily at `03:00 UTC` (`0 3 * * *`) and on `workflow_dispatch`, exports `fayq-platform-db`, compresses with `gzip -9`, encrypts client-side with **`age`** using the public recipient key `secrets.D1_BACKUP_AGE_PUBLIC_KEY`, and uploads `.sql.gz.age` to the dedicated isolated backup R2 bucket (`vars.D1_BACKUP_R2_BUCKET`, default `fayq-db-backups-prod`).
- **Fail-Closed Policy:** If `D1_BACKUP_AGE_PUBLIC_KEY` is missing, the workflow **fails closed** and never uploads plaintext SQL.
- **Pre-Deploy Safety:** Pre-deploy exports in `ci-deploy.yml` follow the exact same `age` encryption + isolated backup bucket upload (or rely on Cloudflare D1 30-day Time Travel if `D1_BACKUP_AGE_PUBLIC_KEY` is not yet provisioned during initial setup, with explicit warning).

## 2. One-Time Owner Setup (Cloudflare + GitHub)
1. **Generate an `age` keypair offline** (store the private key in your password manager / offline vault; NEVER commit it):
   ```powershell
   age-keygen -o d1-backup-key.txt
   ```
2. **Create a dedicated isolated R2 bucket** in Cloudflare Dashboard -> R2:
   - Name: `fayq-db-backups-prod`
   - Public access: **Disabled** (no `r2.dev`, no custom domain, **NOT** bound to `wrangler.toml`)
   - Lifecycle rule: Expire objects after **30 days** under prefix `backups/d1/`.
3. **Configure GitHub Repository Secrets & Variables** (`Settings -> Secrets and variables -> Actions`):
   - Secret `D1_BACKUP_AGE_PUBLIC_KEY`: the `age1...` public recipient key.
   - Variable `D1_BACKUP_R2_BUCKET`: `fayq-db-backups-prod`.
   - Ensure `CLOUDFLARE_API_TOKEN` has R2 Object Write permission on `fayq-db-backups-prod` (in addition to D1 Export).

## 3. Restore Procedure (Staging / Local Verification Drill)
Perform a quarterly restore drill against a **non-production** local D1 instance (never run restore commands against production without explicit Tier 3 Owner approval):
```powershell
# 1. Download encrypted backup from isolated R2 bucket
npx --prefix server wrangler r2 object get "fayq-db-backups-prod/backups/d1/<file>.sql.gz.age" --file restore.sql.gz.age --remote

# 2. Decrypt locally with offline age private key & decompress
age --decrypt -i path/to/d1-backup-key.txt -o restore.sql.gz restore.sql.gz.age
gzip -d restore.sql.gz

# 3. Verify restore into an isolated local D1 database
npx --prefix server wrangler d1 execute fayq-platform-db --local --file restore.sql --config wrangler.toml

# 4. Run smoke checks on restored tables (counts of User, Course, WalletLedgerEntry)
npx --prefix server wrangler d1 execute fayq-platform-db --local --command "SELECT (SELECT COUNT(*) FROM User) AS users, (SELECT COUNT(*) FROM Course) AS courses, (SELECT COUNT(*) FROM WalletLedgerEntry) AS ledger;" --config wrangler.toml

# 5. Shred/delete temporary plaintext SQL files immediately
Remove-Item restore.sql, restore.sql.gz.age -Force
```

## 4. Production Point-in-Time Recovery (Emergency)
For rapid production recovery (Tier 3 — requires explicit Owner approval in session):
- Prefer **Cloudflare D1 Time Travel** (`wrangler d1 time-travel info fayq-platform-db` / `wrangler d1 time-travel restore fayq-platform-db --timestamp=...`) for minimal RPO/RTO.
- Use the encrypted R2 `.sql.gz.age` archive for catastrophic/offsite recovery beyond the 30-day Time Travel window.
