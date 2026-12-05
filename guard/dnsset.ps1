# Monk guard: put the free family DNS (Cloudflare for Families) on every connected adapter. Needs admin.
#   -Reset  puts the adapters back to automatic DNS (used by the uninstaller)
param([switch]$Reset)
$ErrorActionPreference = 'SilentlyContinue'
$family = @('1.1.1.3', '1.0.0.3', '2606:4700:4700::1113', '2606:4700:4700::1003')
Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' } | ForEach-Object {
  if ($Reset) {
    Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses
  } else {
    Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses $family
  }
}
Clear-DnsClientCache
'done'
