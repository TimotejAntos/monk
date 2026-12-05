# Monk guard: list the DNS servers of every connected network adapter. Read-only.
$ErrorActionPreference = 'SilentlyContinue'
$up = Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' } | Select-Object -ExpandProperty ifIndex
Get-DnsClientServerAddress | Where-Object { $up -contains $_.InterfaceIndex } | ForEach-Object {
  [pscustomobject]@{
    Index   = $_.InterfaceIndex
    Alias   = $_.InterfaceAlias
    Family  = if ($_.AddressFamily -eq 2) { 'v4' } else { 'v6' }
    Servers = @($_.ServerAddresses)
  }
} | ConvertTo-Json -Compress
