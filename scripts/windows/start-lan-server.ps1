$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
Set-Location $projectRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22 or newer is not installed on the server computer." }
if (-not (Test-Path ".env")) { throw ".env file is missing. Run setup-lan-server.ps1 first." }
if (-not (Test-Path "apps/api/dist/index.js")) { throw "API build output is missing. Run setup-lan-server.ps1 first." }
$logDir = Join-Path $env:ProgramData "WisamConnect\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "api.log"
"[$(Get-Date -Format o)] Starting WISAM Institutional Connect API..." | Out-File -FilePath $logFile -Append -Encoding utf8
node apps/api/dist/index.js *>> $logFile
$exitCode = $LASTEXITCODE
"[$(Get-Date -Format o)] API process stopped with exit code $exitCode." | Out-File -FilePath $logFile -Append -Encoding utf8
exit $exitCode
