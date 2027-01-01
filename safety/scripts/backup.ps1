. "$PSScriptRoot\common.ps1"
$Keep = 30        # newest backups kept; the first backup of every month is always kept too
Say 'MMS DAILY BACKUP' 'Cyan'
$C = Read-Connection
$t0 = Get-Date; $name = $t0.ToString('yyyy-MM-dd_HHmm'); if (Test-Path (Join-Path $MmsHome $name)) { $name = $t0.ToString('yyyy-MM-dd_HHmmss') }
$before = Get-Backups
$w = New-WorkFolder
try {
  $new = Join-Path $w $name; $null = New-Item -ItemType Directory $new; $err = Join-Path $w 'dump.err'
  Say '1 of 4  Copying all MMS data...'
  $dump = Join-Path $new 'mms.dump'
  if ((Invoke-Pg $C 'pg_dump.exe' @('-d', $C.Database, '-Fc', '-n', 'public', '-n', 'app', '-f', $dump) '' $err) -ne 0) { throw ("The data could not be copied.`n" + [IO.File]::ReadAllText($err)) }
  Say '2 of 4  Copying the sign-in accounts...'
  $acc = Join-Path $new 'accounts.dump'
  $accOk = (Invoke-Pg $C 'pg_dump.exe' @('-d', $C.Database, '-Fc', '--data-only', '-t', 'auth.users', '-t', 'auth.identities', '-f', $acc) '' $err) -eq 0
  if (-not $accOk) { if (Test-Path $acc) { Remove-Item $acc -Force -Confirm:$false }; $accMsg = [IO.File]::ReadAllText($err) }
  $live = Get-PgLines $C "select format('alter publication supabase_realtime add table %I.%I;', schemaname, tablename) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1" $w
  [IO.File]::WriteAllLines((Join-Path $new 'live_updates.sql'), [string[]]$live)
  $counts = Get-PgLines $C $CountSql $w
  [IO.File]::WriteAllLines((Join-Path $new 'rows.txt'), [string[]]$counts)

  Say '3 of 4  Checking the file...'
  $list = Join-Path $w 'list.txt'
  $env:PGPASSWORD = $null
  $p = Start-Process (Join-Path $PgBin 'pg_restore.exe') -ArgumentList "--list `"$dump`"" -NoNewWindow -PassThru -RedirectStandardOutput $list -RedirectStandardError $err; $null = $p.Handle; $p.WaitForExit()
  $inside = @(Select-String -Path $list -Pattern 'TABLE DATA public (\S+)' | ForEach-Object { $_.Matches[0].Groups[1].Value })
  $missing = @($counts | ForEach-Object { ($_ -split '\|')[0] } | Where-Object { $inside -notcontains $_ })
  if ($p.ExitCode -ne 0 -or $missing -or $inside -notcontains 'employees') { throw "The backup file is not complete. Missing: $($missing -join ', ')" }
  $size = (Get-Item $dump).Length
  $total = 0; $counts | ForEach-Object { $total += [int64]($_ -split '\|')[1] }

  Say '4 of 4  Saving...'
  Move-Item $new (Join-Path $MmsHome $name)
  $done = Join-Path $MmsHome $name
  $warn = @()
  if (-not $accOk) { $warn += "The sign-in accounts could not be copied. People could still create their account again after a restore.`n$accMsg" }
  if ($before) { $last = (Get-Item (Join-Path $before[0].FullName 'mms.dump')).Length; if ($size -lt $last * 0.6) { $warn += 'This backup is much smaller than the last one. Check in MMS that no data is missing BEFORE you delete any old backup.' } }
  if ($C.SecondFolder) {
    try { Copy-Item $done (Join-Path $C.SecondFolder $name) -Recurse -ErrorAction Stop; Say "Second copy saved in $($C.SecondFolder)" } catch { $warn += "The second copy was not saved: $($_.Exception.Message)" }
  }
  # Tell the Health tab in MMS when the last backup was made (only if the health check is installed).
  try { $null = Get-PgLines $C "do `$`$ begin if to_regclass('app.backup_log') is not null then insert into app.backup_log(size_bytes, rows) values ($size, $total); end if; end `$`$;" $w } catch { $warn += 'The backup is fine, but its date could not be written to the Health tab.' }

  # Old backups: never removed when the new one looks wrong.
  if (-not ($warn -match 'much smaller')) {
    $all = Get-Backups; $firsts = @($all | Group-Object { $_.Name.Substring(0, 7) } | ForEach-Object { ($_.Group | Sort-Object Name)[0].Name })
    $all | Select-Object -Skip $Keep | Where-Object { $firsts -notcontains $_.Name } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -Confirm:$false; Say "Old backup removed: $($_.Name)" }
  }
  Say ''
  Say ("BACKUP DONE in {0} seconds: {1} tables, {2:N0} rows, {3:N1} MB" -f [int]((Get-Date) - $t0).TotalSeconds, $counts.Count, $total, ($size / 1MB)) 'Green'
  Say "Saved in: $done"
  $warn | ForEach-Object { Say "PLEASE NOTE: $_" 'Yellow' }
  if ($before) { $days = [int]($t0.Date - [datetime]::ParseExact($before[0].Name.Substring(0, 10), 'yyyy-MM-dd', $null)).TotalDays; if ($days -gt 1) { Say "The backup before this one was $days days old. Please run this every working day." 'Yellow' } }
} catch { Remove-WorkFolder $w; $w = $null; Stop-Tool "No new backup was made. Your older backups are safe.`n$($_.Exception.Message)" }
finally { if ($w) { Remove-WorkFolder $w } }
