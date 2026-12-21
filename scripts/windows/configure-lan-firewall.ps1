#requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$ruleName = "WISAM INSTITUTIONAL CONNECT API (Private LAN)"
$port = 4000

$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
  $existing | Remove-NetFirewallRule
}

New-NetFirewallRule `
  -DisplayName $ruleName `
  -Description "Allow WISAM API only from the local subnet on Private networks." `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort $port `
  -RemoteAddress LocalSubnet `
  -Profile Private `
  -Enabled True | Out-Null

Write-Host "Firewall configured: TCP/$port is allowed only from the local subnet on the Private profile." -ForegroundColor Green
Write-Host "Ensure the Windows network profile is Private. Do not enable router port forwarding."
