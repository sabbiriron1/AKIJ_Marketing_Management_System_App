param([string]$Backup)
. "$PSScriptRoot\common.ps1"
Say 'FULL RESTORE INTO A NEW, EMPTY SUPABASE PROJECT' 'Cyan'
Say 'Use this only if the whole database is lost. Read chapter "Everything is lost" in the guide book first.'
Say 'It refuses to run on a project that already has tables, so it can never overwrite the live MMS.'
$b = Select-Backup $Backup
if ($env:MMS_TEST_TARGET) { $x = Import-Clixml $env:MMS_TEST_TARGET; $C = @{ Server = $x.Server; Port = $x.Port; User = $x.User; Database = $x.Database; Ssl = $x.Ssl; Password = (New-Object Net.NetworkCredential('', $x.Password)).Password } }
else {
  Say 'In the NEW project: Connect > Direct > Session pooler. Copy the host and the user from there.'
  $s = (Read-Host 'Host').Trim(); $u = (Read-Host 'User').Trim(); $p = Read-Host 'Database password of the NEW project' -AsSecureString
  $C = @{ Server = $s; Port = 5432; User = $u; Database = 'postgres'; Ssl = 'require'; Password = (New-Object Net.NetworkCredential('', $p)).Password }
}
$w = New-WorkFolder; $bad = 0
try {
  $n = [int](Get-PgLines $C "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p')" $w)
  if ($n -gt 0) { throw "This project already has $n tables. Nothing was changed. Make a new, empty project." }
  $acc = Join-Path $b.FullName 'accounts.dump'; $err = Join-Path $w 'e.txt'
  if (Test-Path $acc) {
    Say '1 of 3  Sign-in accounts...'
    $null = Invoke-Pg $C 'pg_restore.exe' @('-d', $C.Database, '--data-only', '--no-owner', '--single-transaction', $acc) '' $err
    $e = @([IO.File]::ReadAllLines($err) | Where-Object { $_ -match 'error:' }); if ($e) { Say "Accounts were not restored; people can choose Create account again. ($($e[0]))" 'Yellow' }
  }
  Say '2 of 3  All MMS data...'
  $null = Invoke-Pg $C 'pg_restore.exe' @('-d', $C.Database, '--no-owner', (Join-Path $b.FullName 'mms.dump')) '' $err
  $e = @([IO.File]::ReadAllLines($err) | Where-Object { $_ -match 'error:' -and $_ -notmatch 'schema "public" already exists|default privileges' })
  if ($e) { Say "$($e.Count) message(s):" 'Yellow'; $e | Select-Object -First 15 | ForEach-Object { Say "  $_" 'Yellow' } }
  Say '3 of 3  Live updates...'
  $pub = [IO.File]::ReadAllText((Join-Path $b.FullName 'live_updates.sql'))
  if ($pub.Trim()) { $null = Get-PgLines $C ("do `$`$ begin if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if; end `$`$;`n" + $pub) $w }
  $now = @{}; Get-PgLines $C $CountSql $w | ForEach-Object { $x = $_ -split '\|'; $now[$x[0]] = [int64]$x[1] }
  foreach ($l in [IO.File]::ReadAllLines((Join-Path $b.FullName 'rows.txt'))) { $x = $l -split '\|'; if ($null -eq $now[$x[0]] -or ($now[$x[0]] -eq 0 -and [int64]$x[1] -gt 0)) { $bad++; Say "  PROBLEM with $($x[0])" 'Red' } }
} catch { $bad++; Say $_.Exception.Message 'Red' } finally { Remove-WorkFolder $w }
if ($bad) { Stop-Tool 'The restore is not complete.' }
Say ''; Say 'THE DATA IS IN THE NEW PROJECT.' 'Green'
Say 'Next: follow the last steps of "Everything is lost" in the guide book (sign-in settings, and the new project address in index.html).'
