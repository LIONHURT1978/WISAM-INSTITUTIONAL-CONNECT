#requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
Set-Location $projectRoot
function New-RandomHex([int]$Bytes = 32) {
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return ([BitConverter]::ToString($buffer)).Replace("-", "").ToLowerInvariant()
}
function Convert-SecureStringToPlain([Security.SecureString]$Value) {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
function Invoke-Psql([string[]]$Arguments) {
  & $script:PsqlPath @Arguments
  if ($LASTEXITCODE -ne 0) { throw "PostgreSQL command failed (exit $LASTEXITCODE)." }
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22 or newer is required. Install Node.js 22 LTS and rerun setup." }
$nodeMajor = [int]((node --version).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 22) { throw "Node.js 22 or newer is required. Current version: $(node --version)" }
$psqlCommand = Get-Command psql -ErrorAction SilentlyContinue
if (-not $psqlCommand) { throw "psql was not found. Install PostgreSQL 16 or newer and add its bin directory to PATH." }
$script:PsqlPath = $psqlCommand.Source
Write-Host "Enter the PostgreSQL postgres user password. It will not be saved." -ForegroundColor Cyan
$postgresSecure = Read-Host "PostgreSQL postgres password" -AsSecureString
$postgresPassword = Convert-SecureStringToPlain $postgresSecure
$postgresSecure.Dispose()
$env:PGPASSWORD = $postgresPassword
$dbPassword = New-RandomHex 32
$bootstrapSecret = New-RandomHex 32
$accessSecret = New-RandomHex 48
$tempSql = Join-Path $env:TEMP ("wisam-db-" + [guid]::NewGuid().ToString("N") + ".sql")
try {
  @"
SELECT format('CREATE ROLE wisam_app LOGIN PASSWORD %L', '$dbPassword')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wisam_app') \gexec
ALTER ROLE wisam_app WITH LOGIN PASSWORD '$dbPassword';
SELECT 'CREATE DATABASE wisam_institutional_connect OWNER wisam_app'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'wisam_institutional_connect') \gexec
ALTER DATABASE wisam_institutional_connect OWNER TO wisam_app;
"@ | Set-Content -Path $tempSql -Encoding ASCII
  Invoke-Psql @("-h","127.0.0.1","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-f",$tempSql)
}
finally {
  Remove-Item $tempSql -Force -ErrorAction SilentlyContinue
  $env:PGPASSWORD = ""
}
$postgresPassword = $null
$env:PGPASSWORD = $dbPassword
try {
  # Keep a migration ledger so rerunning setup never reapplies existing SQL files.
  Invoke-Psql @("-h","127.0.0.1","-U","wisam_app","-d","wisam_institutional_connect","-v","ON_ERROR_STOP=1","-c","CREATE TABLE IF NOT EXISTS wisam_schema_migrations (migration_name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());")
  $migrationFiles = @(Get-ChildItem (Join-Path $projectRoot "database/migrations") -Filter "*.sql" | Sort-Object Name)
  if ($migrationFiles.Count -lt 1) { throw "No database migration files were found." }
  foreach ($migration in $migrationFiles) {
    $migrationName = $migration.Name.Replace("'","''")
    $applied = (& $script:PsqlPath "-h" "127.0.0.1" "-U" "wisam_app" "-d" "wisam_institutional_connect" "-tAc" "SELECT EXISTS (SELECT 1 FROM wisam_schema_migrations WHERE migration_name = '$migrationName');").Trim()
    if ($LASTEXITCODE -ne 0) { throw "Could not check the database migration ledger." }
    if ($applied -eq "t") {
      Write-Host "Already applied: $($migration.Name)" -ForegroundColor DarkGray
      continue
    }
    Write-Host "Applying $($migration.Name)..." -ForegroundColor Cyan
    # Each migration is atomic: a failed migration is rolled back and is not marked applied.
    Invoke-Psql @("-h","127.0.0.1","-U","wisam_app","-d","wisam_institutional_connect","-v","ON_ERROR_STOP=1","--single-transaction","-f",$migration.FullName)
    Invoke-Psql @("-h","127.0.0.1","-U","wisam_app","-d","wisam_institutional_connect","-v","ON_ERROR_STOP=1","-c","INSERT INTO wisam_schema_migrations (migration_name) VALUES ('$migrationName') ON CONFLICT (migration_name) DO NOTHING;")
  }
}
finally { $env:PGPASSWORD = "" }
$storage = Join-Path $env:ProgramData "WisamConnect\files"
New-Item -ItemType Directory -Force -Path $storage | Out-Null
$envContent = @"
NODE_ENV=production
API_HOST=0.0.0.0
API_PORT=4000
DATABASE_URL=postgresql://wisam_app:$dbPassword@127.0.0.1:5432/wisam_institutional_connect
BOOTSTRAP_SETUP_SECRET=$bootstrapSecret
ACCESS_TOKEN_SECRET=$accessSecret
FILE_STORAGE_DIR=$($storage.Replace("\","/"))
CORS_ORIGINS=tauri://localhost,http://tauri.localhost,http://localhost:5173,http://127.0.0.1:5173
VITE_API_BASE_URL=
"@
$envPath = Join-Path $projectRoot ".env"
if (Test-Path $envPath) {
  $backup = "$envPath.backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
  Copy-Item $envPath $backup
  Write-Host "Existing .env backed up to $backup" -ForegroundColor Yellow
}
Set-Content -Path $envPath -Value $envContent -Encoding ASCII
icacls $envPath /inheritance:r /grant:r "*S-1-5-32-544:F" "*S-1-5-18:F" | Out-Null
Write-Host "Installing Node workspace dependencies..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
npm run build --workspace @wisam-connect/api
if ($LASTEXITCODE -ne 0) { throw "API build failed." }
Write-Host "Configuring Windows Firewall for Private LAN only..." -ForegroundColor Cyan
& (Join-Path $PSScriptRoot "configure-lan-firewall.ps1")
$taskName = "WISAM Institutional Connect API"
$startScript = Join-Path $PSScriptRoot "start-lan-server.ps1"
$taskArgs = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $startScript + '"'
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $taskArgs
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Starts the WISAM Institutional Connect API for the trusted local institution network." -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host "Waiting for API readiness..." -ForegroundColor Cyan
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try {
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:4000/ready" -TimeoutSec 2
    if ($response.status -eq "ready") { $ready = $true; break }
  } catch {}
}
if (-not $ready) { throw "The API did not become ready. Check the Windows task and Node.js logs. Setup is not considered successful." }
Write-Host ""
Write-Host "WISAM local server setup completed successfully." -ForegroundColor Green
Write-Host "API address on this computer: http://127.0.0.1:4000"
Write-Host "One-time bootstrap secret: $bootstrapSecret" -ForegroundColor Yellow
Write-Host "Store the bootstrap secret securely. Use it only when creating the first system administrator. Do not share it with employees."
Write-Host "To find the employee connection address, run ipconfig and use the IPv4 Address with port 4000."
Write-Host "Do not enable router port forwarding or expose PostgreSQL to the network."
