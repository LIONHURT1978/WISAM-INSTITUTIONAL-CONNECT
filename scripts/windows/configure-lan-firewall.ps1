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

Write-Host "تم إعداد جدار الحماية: TCP/$port مسموح من الشبكة المحلية فقط على ملف Private." -ForegroundColor Green
Write-Host "تأكد من أن شبكة Windows مضبوطة على Private، ولا تفعّل Port Forwarding في الراوتر."
