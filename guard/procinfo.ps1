# Monk guard: list running programs with their product name, so renamed browsers are still found.
# Read-only. Called with: powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File procinfo.ps1
$ErrorActionPreference = 'SilentlyContinue'
Get-Process | Where-Object { $_.Path } | ForEach-Object {
  [pscustomobject]@{
    Name    = $_.ProcessName
    Id      = $_.Id
    Product = $_.MainModule.FileVersionInfo.ProductName
    Company = $_.MainModule.FileVersionInfo.CompanyName
    Path    = $_.Path
  }
} | ConvertTo-Json -Compress
