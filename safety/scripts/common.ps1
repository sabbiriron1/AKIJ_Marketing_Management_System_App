# Shared parts of the MMS safety tools. Nothing here changes the live database.
$ErrorActionPreference = 'Stop'
$MmsHome = if ($env:MMS_HOME) { $env:MMS_HOME } else { Join-Path $env:USERPROFILE 'MMS Backups' }
$ConfigFile = Join-Path $MmsHome 'connection.xml'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Stop-Tool($text) { Say ''; Say "STOPPED: $text" 'Red'; exit 1 }

function Get-PgBin {
  $dirs = @(Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin\pg_dump.exe" -ErrorAction SilentlyContinue |
    Sort-Object { [int](($_.Directory.Parent.Name -split '\.')[0]) } -Descending)
  if (-not $dirs) { Stop-Tool 'PostgreSQL tools were not found. Install PostgreSQL 17 or newer from postgresql.org, then try again.' }
  $dirs[0].DirectoryName
}

# Runs one PostgreSQL program. Returns its exit code; messages go to $ErrFile.
function Invoke-Pg($C, [string]$Exe, [string[]]$Arguments, [string]$OutFile, [string]$ErrFile) {
  $env:PGPASSWORD = $C.Password; $env:PGSSLMODE = $C.Ssl; $env:PGCONNECT_TIMEOUT = '20'; $env:PGCLIENTENCODING = 'UTF8'
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try {
    $all = @('-h', $C.Server, '-p', "$($C.Port)", '-U', $C.User) + $Arguments
    $line = ($all | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' '
    $p = @{ FilePath = (Join-Path $PgBin $Exe); ArgumentList = $line; NoNewWindow = $true; PassThru = $true; RedirectStandardError = $ErrFile }
    $p.RedirectStandardOutput = if ($OutFile) { $OutFile } else { "$ErrFile.out" }
    $run = Start-Process @p; $null = $run.Handle; $run.WaitForExit()
    return $run.ExitCode
  } finally { $ErrorActionPreference = $old; $env:PGPASSWORD = $null }
}

# Runs SQL text and returns the result lines.
function Get-PgLines($C, [string]$Sql, [string]$Work) {
  $f = Join-Path $Work 'ask.sql'; $o = Join-Path $Work 'ask.out'; $e = Join-Path $Work 'ask.err'
  [IO.File]::WriteAllText($f, $Sql, (New-Object Text.UTF8Encoding($false)))
  $code = Invoke-Pg $C 'psql.exe' @('-d', $C.Database, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-f', $f) $o $e
  if ($code -ne 0) { throw ([IO.File]::ReadAllText($e)) }
  @([IO.File]::ReadAllLines($o, [Text.Encoding]::UTF8) | Where-Object { $_ -ne '' })
}

function Read-Connection {
  if (-not (Test-Path $ConfigFile)) { Stop-Tool 'The connection is not set up yet. Run "1 First Time Setup.bat" first.' }
  $x = Import-Clixml $ConfigFile
  $pw = try { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($x.Password)) }
        catch { Stop-Tool 'The saved password cannot be read by this Windows user. Run "1 First Time Setup.bat" again.' }
  @{ Server = $x.Server; Port = $x.Port; User = $x.User; Database = $x.Database; Ssl = $x.Ssl; Password = $pw; SecondFolder = $x.SecondFolder }
}

function New-WorkFolder {
  $d = Join-Path $MmsHome ('_work_' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  $null = New-Item -ItemType Directory -Force $d; $d
}
# Removes only a working folder made by New-WorkFolder.
function Remove-WorkFolder($d) {
  if ($d -and (Split-Path $d -Leaf) -match '^_work_[0-9a-f]{8}$' -and (Test-Path $d)) {
    for ($i = 0; $i -lt 10; $i++) { try { Remove-Item $d -Recurse -Force -Confirm:$false; return } catch { Start-Sleep -Milliseconds 500 } }
    Say "Please delete this folder yourself: $d" 'Yellow'
  }
}

function Get-Backups {
  @(Get-ChildItem $MmsHome -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}(\d{2})?$' -and (Test-Path (Join-Path $_.FullName 'mms.dump')) } | Sort-Object Name -Descending)
}
function Select-Backup([string]$Name) {
  $all = Get-Backups
  if (-not $all) { Stop-Tool 'There is no backup yet. Run "2 Daily Backup.bat" first.' }
  if ($Name -eq 'latest') { return $all[0] }
  if ($Name) { $b = $all | Where-Object { $_.Name -eq $Name }; if (-not $b) { Stop-Tool "Backup $Name was not found." }; return $b }
  Say 'Backups (newest first):' 'Cyan'
  for ($i = 0; $i -lt [Math]::Min($all.Count, 40); $i++) { Say ("  {0,2}  {1}" -f ($i + 1), $all[$i].Name) }
  $n = Read-Host 'Number of the backup (Enter = the newest)'
  if (-not $n) { return $all[0] }
  $k = 0; if (-not [int]::TryParse($n, [ref]$k) -or $k -lt 1 -or $k -gt $all.Count) { Stop-Tool 'That number is not in the list.' }
  $all[$k - 1]
}

# A private PostgreSQL on this computer, used for tests only. It is removed afterwards.
function Start-Copy($Work) {
  $pw = [guid]::NewGuid().ToString('N'); $pf = Join-Path $Work 'pw.txt'; [IO.File]::WriteAllText($pf, $pw)
  $data = Join-Path $Work 'data'
  $l = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $l.Start(); $port = $l.LocalEndpoint.Port; $l.Stop()
  $p = Start-Process (Join-Path $PgBin 'initdb.exe') -ArgumentList "-D `"$data`" -U postgres -A scram-sha-256 --pwfile=`"$pf`" -E UTF8 --locale=C --no-sync" -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $Work 'initdb.out') -RedirectStandardError (Join-Path $Work 'initdb.err')
  $null = $p.Handle; $p.WaitForExit()
  Remove-Item $pf -Force -Confirm:$false
  if ($p.ExitCode -ne 0) { throw ('The test database could not be made: ' + [IO.File]::ReadAllText((Join-Path $Work 'initdb.err'))) }
  $null = Start-Process (Join-Path $PgBin 'pg_ctl.exe') -ArgumentList "start -D `"$data`" -l `"$Work\server.log`" -o `"-p $port -c listen_addresses=127.0.0.1 -c fsync=off`"" -WindowStyle Hidden
  $C = @{ Server = '127.0.0.1'; Port = $port; User = 'postgres'; Database = 'postgres'; Ssl = 'disable'; Password = $pw; Data = $data }
  for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 500; try { $null = Get-PgLines $C 'select 1' $Work; return $C } catch { } }
  Stop-Copy $C; throw 'The test database did not start.'
}
function Stop-Copy($C) {
  if ($C -and (Test-Path (Join-Path $C.Data 'postmaster.pid'))) {
    $p = Start-Process (Join-Path $PgBin 'pg_ctl.exe') -ArgumentList "stop -m immediate -D `"$($C.Data)`"" -WindowStyle Hidden -PassThru; $null = $p.WaitForExit(20000)
  }
}
# Puts mms.dump into a database, in the normal order: tables, rows, then keys and access rules. Returns the error lines.
# Supabase writes an internal number on every column (pg_attver). Normal PostgreSQL refuses it and then
# refuses the whole table, so exactly those lines are left out. They hold no MMS data.
function Restore-Dump($C, $Backup, $Work) {
  $dump = Join-Path $Backup.FullName 'mms.dump'; $u8 = New-Object Text.UTF8Encoding($false); $errors = @()
  $sql = Join-Path $Work 'tables.sql'; $err = Join-Path $Work 'restore.err'
  if ((Invoke-Pg $C 'pg_restore.exe' @('--section=pre-data', '--no-owner', '-f', $sql, $dump) '' $err) -ne 0) { throw ("The backup file cannot be read.`n" + [IO.File]::ReadAllText($err)) }
  $text = [regex]::Replace([IO.File]::ReadAllText($sql, $u8), '(?m)^ALTER (FOREIGN )?TABLE ONLY \S+ ALTER COLUMN .+ SET \(pg_attver=\d+\);\r?\n', '')
  [IO.File]::WriteAllText($sql, $text, $u8)
  $null = Invoke-Pg $C 'psql.exe' @('-d', $C.Database, '-X', '-q', '-f', $sql) '' $err
  $errors += [IO.File]::ReadAllLines($err)
  foreach ($part in 'data', 'post-data') {
    $null = Invoke-Pg $C 'pg_restore.exe' @('-d', $C.Database, '--no-owner', "--section=$part", $dump) '' $err
    $errors += [IO.File]::ReadAllLines($err)
  }
  @($errors | Where-Object { $_ -match '(error|ERROR):' })
}
# Puts a backup into the private test database. Returns the number of messages.
function Restore-Copy($C, $Backup, $Work) {
  $null = Get-PgLines $C @'
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','supabase_admin','supabase_auth_admin','authenticator','dashboard_user'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if; end loop; end $$;
create schema if not exists extensions; drop schema if exists public cascade;
create schema if not exists auth;   -- Supabase's own sign-in functions, as small stand-ins
create or replace function auth.jwt() returns jsonb language sql stable as 'select nullif(current_setting(''request.jwt.claims'', true), '''')::jsonb';
create or replace function auth.uid() returns uuid language sql stable as 'select nullif(auth.jwt() ->> ''sub'', '''')::uuid';
create or replace function auth.role() returns text language sql stable as 'select auth.jwt() ->> ''role''';
grant usage on schema auth to anon, authenticated, service_role;
'@ $Work
  Restore-Dump $C $Backup $Work
}
$CountSql = "select c.relname || '|' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') order by 1"
$PgBin = Get-PgBin
