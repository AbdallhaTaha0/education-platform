<#
.SYNOPSIS
  Exports a timestamped SQL backup of the remote Cloudflare D1 database (fayq-platform-db)
  and optionally uploads the snapshot to Cloudflare R2 under backups/d1/.
#>
param(
  [string]$OutDir = "backups/d1",
  [switch]$UploadToR2
)

$ErrorActionPreference = "Stop"
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$outFile = Join-Path $OutDir "fayq-platform-db-$timestamp.sql"

Write-Host "Exporting remote D1 database fayq-platform-db to $outFile ..."
npx --prefix server wrangler d1 export fayq-platform-db --remote --config wrangler.toml --output $outFile
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$sizeKb = [Math]::Ceiling((Get-Item $outFile).Length / 1024)
Write-Host "Backup exported successfully ($sizeKb KB): $outFile"

if ($UploadToR2) {
  $r2Key = "backups/d1/fayq-platform-db-$timestamp.sql"
  Write-Host "Uploading backup to R2 bucket fayq-lesson-files-prod/$r2Key ..."
  npx --prefix server wrangler r2 object put "fayq-lesson-files-prod/$r2Key" --file $outFile --content-type "application/sql" --remote --config wrangler.toml
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  Write-Host "Uploaded to R2: $r2Key"
}
