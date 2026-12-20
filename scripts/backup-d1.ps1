<#
.SYNOPSIS
  Exports a timestamped SQL backup of the remote Cloudflare D1 database (fayq-platform-db)
  and optionally encrypts (gzip + age) and uploads the snapshot to an isolated Cloudflare R2 bucket.
#>
param(
  [string]$OutDir = "backups/d1",
  [switch]$UploadToR2,
  [string]$AgePublicKey = $env:D1_BACKUP_AGE_PUBLIC_KEY,
  [string]$R2BucketName = $(if ($env:D1_BACKUP_R2_BUCKET) { $env:D1_BACKUP_R2_BUCKET } else { "fayq-db-backups-prod" })
)

$ErrorActionPreference = "Stop"

$trimmedAgeKey = if ($AgePublicKey) { ($AgePublicKey -replace '\s+', '') } else { '' }
if ($UploadToR2) {
  if ([string]::IsNullOrWhiteSpace($trimmedAgeKey)) {
    Write-Error "AgePublicKey (-AgePublicKey or D1_BACKUP_AGE_PUBLIC_KEY) is required when -UploadToR2 is set. Refusing to upload unencrypted SQL."
    exit 1
  }
  if (-not (Get-Command age -ErrorAction SilentlyContinue)) {
    Write-Error "The 'age' CLI is required to encrypt D1 backups before uploading to R2."
    exit 1
  }
}

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$outFile = Join-Path $OutDir "fayq-platform-db-$timestamp.sql"
$gzFile = "$outFile.gz"
$ageFile = "$gzFile.age"

try {
  Write-Host "Exporting remote D1 database fayq-platform-db to $outFile ..."
  npx --prefix server wrangler d1 export fayq-platform-db --remote --config wrangler.toml --output $outFile
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  $sizeKb = [Math]::Ceiling((Get-Item $outFile).Length / 1024)
  Write-Host "Backup exported successfully ($sizeKb KB): $outFile"

  if ($UploadToR2) {
    $resolvedSql = (Resolve-Path $outFile).Path
    $inStream = [System.IO.File]::OpenRead($resolvedSql)
    try {
      $outStream = [System.IO.File]::Create("$resolvedSql.gz")
      try {
        $gzipStream = New-Object System.IO.Compression.GZipStream($outStream, [System.IO.Compression.CompressionLevel]::Optimal)
        try {
          $inStream.CopyTo($gzipStream)
        } finally {
          $gzipStream.Dispose()
        }
      } finally {
        $outStream.Dispose()
      }
    } finally {
      $inStream.Dispose()
    }

    & age -r $trimmedAgeKey -o $ageFile $gzFile
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Remove-Item -LiteralPath $outFile, $gzFile -Force -ErrorAction SilentlyContinue

    $r2Key = "backups/d1/fayq-platform-db-$timestamp.sql.gz.age"
    Write-Host "Uploading encrypted backup to isolated R2 bucket $R2BucketName/$r2Key ..."
    npx --prefix server wrangler r2 object put "$R2BucketName/$r2Key" --file $ageFile --content-type "application/octet-stream" --remote --config wrangler.toml
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "Uploaded encrypted backup to R2: $R2BucketName/$r2Key"
  }
} finally {
  if ($UploadToR2) {
    Remove-Item -LiteralPath $outFile, $gzFile -Force -ErrorAction SilentlyContinue
  }
}
