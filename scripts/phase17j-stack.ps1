param([Parameter(Mandatory=$true)][ValidateSet('Start','Stop')][string]$Action)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $root 'node_modules/.bin/supabase.cmd'
$project = 'auralign_phase17j_disposable'
$directory = Join-Path ([IO.Path]::GetTempPath()) 'auralign-phase17j-disposable'
$supabase = Join-Path $directory 'supabase'
$configPath = Join-Path $supabase 'config.toml'
foreach ($name in @(Get-ChildItem Env: | Where-Object Name -Match '^(SUPABASE_|PG)')) {
  Remove-Item -LiteralPath ("Env:" + $name.Name)
}
$env:SUPABASE_TELEMETRY_DISABLED = '1'

if ($Action -eq 'Start') {
  if (Test-Path -LiteralPath $directory) { throw 'The disposable test work directory already exists.' }
  New-Item -ItemType Directory -Path $supabase | Out-Null
  Copy-Item -LiteralPath (Join-Path $root 'supabase/migrations') -Recurse -Destination (Join-Path $supabase 'migrations')
  @'
project_id = "auralign_phase17j_disposable"
[api]
port = 55421
[db]
port = 55422
shadow_port = 55420
major_version = 17
[studio]
enabled = false
port = 55423
[local_smtp]
port = 55424
[analytics]
enabled = false
port = 55427
[edge_runtime]
enabled = false
[db.seed]
enabled = false
[auth]
site_url = "http://127.0.0.1:55429"
additional_redirect_urls = ["http://127.0.0.1:55429/auth/callback"]
[auth.email]
enable_confirmations = false
'@ | Set-Content -LiteralPath $configPath -Encoding ASCII
  $ErrorActionPreference = 'Continue'
  $null = & $cli start --workdir $directory -x 'realtime,imgproxy,studio,edge-runtime,logflare,vector,supavisor,postgres-meta' 2>&1
  $result = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($result -ne 0) { throw 'Disposable Supabase startup failed. Inspect only disposable container logs.' }
  Write-Output 'Disposable Supabase started on REST 55421, PostgreSQL 55422 and Mailpit 55424.'
  exit
}

if (-not (Test-Path -LiteralPath $configPath)) { throw 'Disposable project configuration is missing.' }
$actual = (Resolve-Path -LiteralPath $directory).Path
$expected = [IO.Path]::GetFullPath($directory)
if ($actual -ne $expected -or (Get-Item -LiteralPath $actual).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
  throw 'Disposable cleanup path did not match.'
}
$configText = [IO.File]::ReadAllText($configPath)
if ($configText -notmatch '(?m)^project_id = "auralign_phase17j_disposable"\r?$' -or
    $configText -notmatch '(?m)^port = 55421\r?$' -or $configText -notmatch '(?m)^port = 55422\r?$' -or
    (Test-Path -LiteralPath (Join-Path $supabase '.temp/project-ref'))) {
  throw 'Refusing cleanup of an unverified project.'
}
$db = & docker inspect "supabase_db_$project" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $db.Name -ne "/supabase_db_$project" -or
    $db.Config.Labels.'com.supabase.cli.project' -ne $project -or
    $db.HostConfig.PortBindings.'5432/tcp'[0].HostPort -ne '55422') {
  throw 'Refusing cleanup of an unverified database container.'
}
$ErrorActionPreference = 'Continue'
$null = & $cli stop --workdir $directory --no-backup 2>&1
$result = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($result -ne 0) { throw 'Disposable Supabase stop failed.' }
Remove-Item -LiteralPath $actual -Recurse -Force
Write-Output 'Removed the verified Phase 17J disposable stack and test workspace.'

