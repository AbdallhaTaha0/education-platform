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
Perform a quarterly restore drill against an isolated **non-production** local D1 instance (never run restore commands against production without explicit Tier 3 Owner approval).

*Note:* `wrangler d1 export` interleaves `CREATE TABLE` and `INSERT INTO` statements table-by-table, which triggers `no such table: main.CourseCover` when Wrangler executes with `PRAGMA foreign_keys = ON`. Always run `node scripts/prepare-d1-restore.mjs` before `wrangler d1 execute --file` so all `CREATE TABLE` statements run before `INSERT` statements.

```powershell
Set-Location "F:\Work\projects\education-platform"
$drillDir = ".wrangler\restore-drill"

try {
    if (Test-Path $drillDir) { Remove-Item $drillDir -Recurse -Force }

    # 1. Download encrypted backup from R2 (Dashboard -> fayq-db-backups-prod -> Objects -> backups/d1/ -> save as restore.sql.gz.age)
    # 2. Decrypt locally with offline age private key & decompress natively (.NET GZipStream)
    age --decrypt -i "$env:USERPROFILE\d1-backup-key.txt" -o restore.sql.gz restore.sql.gz.age
    if ($LASTEXITCODE -ne 0) { throw "age decrypt failed" }

    $inFs  = [System.IO.File]::OpenRead((Resolve-Path "restore.sql.gz").Path)
    $gz    = New-Object System.IO.Compression.GZipStream($inFs, [System.IO.Compression.CompressionMode]::Decompress)
    $outFs = [System.IO.File]::Create((Join-Path (Get-Location) "restore-raw.sql"))
    try { $gz.CopyTo($outFs) } finally { $outFs.Dispose(); $gz.Dispose(); $inFs.Dispose() }

    # 3. Reorder CREATE TABLE -> INSERT -> CREATE INDEX for Wrangler D1 FK safety
    node scripts/prepare-d1-restore.mjs restore-raw.sql restore.sql
    if ($LASTEXITCODE -ne 0) { throw "SQL reorder failed" }

    # 4. Restore into isolated local D1 & verify row counts + FK integrity
    npx --prefix server wrangler d1 execute fayq-platform-db --local --persist-to $drillDir --file restore.sql --config wrangler.toml
    if ($LASTEXITCODE -ne 0) { throw "D1 local restore failed" }

    npx --prefix server wrangler d1 execute fayq-platform-db --local --persist-to $drillDir --command "SELECT (SELECT COUNT(*) FROM User) AS users, (SELECT COUNT(*) FROM Course) AS courses, (SELECT COUNT(*) FROM WalletLedgerEntry) AS ledger, (SELECT COUNT(*) FROM Subscription) AS subscriptions; PRAGMA foreign_key_check;" --config wrangler.toml
} finally {
    # 5. Always delete plaintext SQL and temp local DB immediately
    Remove-Item restore-raw.sql, restore.sql, restore.sql.gz, restore.sql.gz.age -Force -ErrorAction SilentlyContinue
    if (Test-Path $drillDir) { Remove-Item $drillDir -Recurse -Force -ErrorAction SilentlyContinue }
}
```

## 4. Production Point-in-Time Recovery (Emergency)
For rapid production recovery (Tier 3 — requires explicit Owner approval in session):
- Prefer **Cloudflare D1 Time Travel** (`wrangler d1 time-travel info fayq-platform-db` / `wrangler d1 time-travel restore fayq-platform-db --timestamp=...`) for minimal RPO/RTO.
- Use the encrypted R2 `.sql.gz.age` archive for catastrophic/offsite recovery beyond the 30-day Time Travel window.
