$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
Set-Location $projectRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22 أو أحدث غير مثبت على حاسوب الخادم." }
if (-not (Test-Path ".env")) { throw "ملف .env غير موجود. شغّل setup-lan-server.ps1 أولاً." }
if (-not (Test-Path "apps/api/dist/index.js")) { throw "ملفات API غير مبنية. شغّل setup-lan-server.ps1 أولاً." }
$logDir = Join-Path $env:ProgramData "WisamConnect\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "api.log"
"[$(Get-Date -Format o)] Starting WISAM Institutional Connect API..." | Out-File -FilePath $logFile -Append -Encoding utf8
node apps/api/dist/index.js *>> $logFile
$exitCode = $LASTEXITCODE
"[$(Get-Date -Format o)] API process stopped with exit code $exitCode." | Out-File -FilePath $logFile -Append -Encoding utf8
exit $exitCode
