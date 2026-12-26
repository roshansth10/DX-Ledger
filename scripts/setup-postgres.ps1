# DX Ledger — Local PostgreSQL 18 Provisioning Script (Windows PowerShell 5.1)
# Creates restricted roles (dx_migrator, dx_app_user), databases (dx_ledger, dx_ledger_test),
# enables pgcrypto & btree_gist extensions, and writes gitignored .env.local with random secrets.
# Does NOT modify or drop any unrelated databases. Does NOT print secrets to stdout.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PsqlPath = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
$PgHost = 'localhost'
$PgPort = '5432'
$AdminUser = 'postgres'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$EnvLocalPath = Join-Path $ProjectRoot '.env.local'

if (-not (Test-Path $PsqlPath)) {
  throw "psql.exe not found at $PsqlPath. Update `$PsqlPath or add PostgreSQL 18 bin to PATH."
}

function New-RandomHex {
  param([int]$Bytes)
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($buffer)
  } finally {
    $rng.Dispose()
  }
  return ($buffer | ForEach-Object { $_.ToString('x2') }) -join ''
}

function New-RandomPassword {
  param([int]$Length = 24)
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $buffer = New-Object byte[] $Length
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($buffer)
  } finally {
    $rng.Dispose()
  }
  $chars = for ($i = 0; $i -lt $Length; $i++) {
    $alphabet[$buffer[$i] % $alphabet.Length]
  }
  return ($chars -join '')
}

function Invoke-Psql {
  param(
    [string]$Database,
    [string]$Sql
  )
  $output = $Sql | & $PsqlPath -h $PgHost -p $PgPort -U $AdminUser -d $Database -v ON_ERROR_STOP=1 -q -t -A 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "psql command failed on database '$Database' (exit $LASTEXITCODE): $output"
  }
  return $output
}

Write-Host 'DX Ledger — Local PostgreSQL 18 Provisioning' -ForegroundColor Green
Write-Host "Target: $PgHost`:$PgPort (will create dx_migrator, dx_app_user, dx_ledger, dx_ledger_test)"
$secureAdminPwd = Read-Host -Prompt "Enter PostgreSQL '$AdminUser' superuser password" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureAdminPwd)

$env:PGPASSWORD = ''
try {
  $env:PGPASSWORD = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)

  # Verify connection first
  $null = Invoke-Psql -Database 'postgres' -Sql 'SELECT 1;'
  Write-Host 'Connected to PostgreSQL 18 successfully.' -ForegroundColor Green

  $migratorPwd = New-RandomPassword -Length 28
  $appPwd = New-RandomPassword -Length 28
  $encKey = New-RandomHex -Bytes 32
  $demoPwd = New-RandomPassword -Length 16
  $platformAdminPwd = New-RandomPassword -Length 20

  # 1. Create or update roles (no superuser, no bypassrls for dx_app_user)
  $rolesSql = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_migrator') THEN
    CREATE ROLE dx_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '$migratorPwd';
  ELSE
    ALTER ROLE dx_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '$migratorPwd';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    CREATE ROLE dx_app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT PASSWORD '$appPwd';
  ELSE
    ALTER ROLE dx_app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT PASSWORD '$appPwd';
  END IF;
END
`$`$;
"@
  $null = Invoke-Psql -Database 'postgres' -Sql $rolesSql
  Write-Host 'Roles dx_migrator and dx_app_user configured.'

  # 2. Create databases if missing (never touches existing unrelated DBs)
  foreach ($db in @('dx_ledger', 'dx_ledger_test')) {
    $exists = (Invoke-Psql -Database 'postgres' -Sql "SELECT 1 FROM pg_database WHERE datname = '$db';") | Out-String
    if ($exists.Trim() -ne '1') {
      $null = Invoke-Psql -Database 'postgres' -Sql "CREATE DATABASE $db OWNER dx_migrator ENCODING 'UTF8';"
      Write-Host "Created database '$db' owned by dx_migrator."
    } else {
      Write-Host "Database '$db' already exists; preserving data."
    }

    # 3. Extensions and privileges inside each database
    $dbSetupSql = @"
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

REVOKE ALL ON DATABASE $db FROM PUBLIC;
GRANT CONNECT ON DATABASE $db TO dx_migrator, dx_app_user;

ALTER SCHEMA public OWNER TO dx_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO dx_app_user;
GRANT USAGE, CREATE ON SCHEMA public TO dx_migrator;

ALTER DEFAULT PRIVILEGES FOR ROLE dx_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO dx_app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE dx_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO dx_app_user;
"@
    $null = Invoke-Psql -Database $db -Sql $dbSetupSql
    Write-Host "Extensions (pgcrypto, btree_gist) and least-privilege defaults configured on '$db'."
  }

  # 4. Write .env.local without UTF-8 BOM (never print secrets to stdout)
  $envContent = @"
# Generated by scripts/setup-postgres.ps1 — DO NOT COMMIT
DATABASE_URL=postgresql://dx_app_user:$appPwd@${PgHost}:${PgPort}/dx_ledger
MIGRATION_DATABASE_URL=postgresql://dx_migrator:$migratorPwd@${PgHost}:${PgPort}/dx_ledger
TEST_DATABASE_URL=postgresql://dx_app_user:$appPwd@${PgHost}:${PgPort}/dx_ledger_test
TEST_MIGRATION_DATABASE_URL=postgresql://dx_migrator:$migratorPwd@${PgHost}:${PgPort}/dx_ledger_test
APP_ENCRYPTION_KEY=$encKey
SESSION_COOKIE_NAME=dx_ledger_session
NEXT_PUBLIC_APP_URL=http://localhost:3000
COMPLIANCE_IRD_LISTING_APPROVED=false
DEMO_SEED_PASSWORD=$demoPwd
PLATFORM_ADMIN_SEED_PASSWORD=$platformAdminPwd
"@
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($EnvLocalPath, ($envContent -replace "`r`n", "`n"), $utf8NoBom)

  Write-Host ''
  Write-Host "Provisioning complete! Secrets saved securely to .env.local (gitignored)." -ForegroundColor Green
  Write-Host 'Next steps:'
  Write-Host '  1. pnpm db:migrate'
  Write-Host '  2. pnpm db:migrate:test'
  Write-Host '  3. pnpm db:seed'
  Write-Host '  4. pnpm test:integration'
  Write-Host '  (Open .env.local locally to view DEMO_SEED_PASSWORD and PLATFORM_ADMIN_SEED_PASSWORD.)'
} finally {
  $env:PGPASSWORD = ''
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  if ($bstr -ne [IntPtr]::Zero) {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}
