$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
Set-Location $projectRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js 22 أو أحدث غير مثبت. ثبّت Node.js على حاسوب الخادم أولاً."
}
if (-not (Test-Path ".env")) {
  throw "ملف .env غير موجود. انسخ .env.example إلى .env واضبط أسرار التشغيل واتصال PostgreSQL."
}

$envLines = Get-Content ".env"
$apiHostLine = $envLines | Where-Object { $_ -match '^\s*API_HOST\s*=' } | Select-Object -First 1
if (-not $apiHostLine -or $apiHostLine -notmatch '^\s*API_HOST\s*=\s*0\.0\.0\.0\s*$') {
  throw "يجب ضبط API_HOST=0.0.0.0 في ملف .env حتى تتصل أجهزة الشبكة المحلية."
}

Write-Host "بناء خدمة WISAM API..." -ForegroundColor Cyan
npm run build --workspace @wisam-connect/api
if ($LASTEXITCODE -ne 0) { throw "فشل بناء API." }

Write-Host "تشغيل خدمة WISAM API على المنفذ المحدد في .env..." -ForegroundColor Green
npm run start --workspace @wisam-connect/api
