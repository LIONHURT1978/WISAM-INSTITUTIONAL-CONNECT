$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
Set-Location $projectRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22 أو أحدث غير مثبت على حاسوب الخادم." }
if (-not (Test-Path ".env")) { throw "ملف .env غير موجود. شغّل setup-lan-server.ps1 أولاً." }
if (-not (Test-Path "apps/api/dist/index.js")) { throw "ملفات API غير مبنية. شغّل setup-lan-server.ps1 أولاً." }
Write-Output "Starting WISAM Institutional Connect API on port 4000..."
node apps/api/dist/index.js
