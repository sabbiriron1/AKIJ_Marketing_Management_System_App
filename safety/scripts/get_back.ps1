param([string]$Backup, [string]$Table, [string]$Mode, [string]$Key)
. "$PSScriptRoot\common.ps1"
Say 'GET DATA BACK FROM A BACKUP' 'Cyan'
Say 'This does not change MMS. It makes a file that you check first, then run yourself in the Supabase SQL Editor.'
$b = Select-Backup $Backup; $w = New-WorkFolder; $T = $null
try {
  Say "Opening $($b.Name)..."
  $T = Start-Copy $w; $null = Restore-Copy $T $b $w
  if (-not $Table) { Say 'Tables:' 'Cyan'; Say ((Get-PgLines $T $CountSql $w | ForEach-Object { $_ -replace '\|(.*)', ' ($1)' }) -join ', '); $Table = (Read-Host 'Name of the table').Trim() }
  if ($Table -notmatch '^[a-z_0-9]+$' -or -not (Get-PgLines $T "select 1 from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p') and relname='$Table'" $w)) { throw "There is no table called '$Table'." }
  $pk = @(Get-PgLines $T "select a.attname from pg_index i cross join lateral unnest(i.indkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n where i.indrelid = 'public.$Table'::regclass and i.indisprimary order by k.o" $w)
  if (-not $Mode) {
    Say ''; Say 'What do you need?' 'Cyan'
    Say '  1  Put back rows that were DELETED (rows that still exist are not changed)'
    Say '  2  Put back the OLD VERSION of one row (it replaces what is there now)'
    Say '  3  Only look: make a table file for Excel'
    $Mode = Read-Host 'Type 1, 2 or 3'
  }
  $out = Join-Path $MmsHome 'Get back'; $null = New-Item -ItemType Directory -Force $out
  $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'; $u8 = New-Object Text.UTF8Encoding($false)
  if ($Mode -eq '3') {
    $f = Join-Path $out "$Table $stamp.csv"; $tmp = Join-Path $w 'x.csv'
    $q = Join-Path $w 'csv.sql'; [IO.File]::WriteAllText($q, "copy public.$Table to stdout with (format csv, header)", $u8)
    if ((Invoke-Pg $T 'psql.exe' @('-d', 'postgres', '-X', '-q', '-f', $q) $tmp (Join-Path $w 'csv.err')) -ne 0) { throw ([IO.File]::ReadAllText((Join-Path $w 'csv.err'))) }
    [IO.File]::WriteAllText($f, [IO.File]::ReadAllText($tmp, $u8), (New-Object Text.UTF8Encoding($true)))
    Say ''; Say "DONE. Open this file in Excel: $f" 'Green'; return
  }
  if ($Mode -ne '1' -and $Mode -ne '2') { throw 'Type 1, 2 or 3.' }
  if (-not $pk) { throw "The table $Table has no key, so rows cannot be matched. Use 3 to look at it." }
  $keySql = ($pk | ForEach-Object { "t.`"$_`"::text" }) -join " || ' / ' || "
  $where = ''
  if ($Mode -eq '2') {
    if (-not $Key) { $Key = Read-Host "Key of the row ($($pk -join ' / '))" }
    $where = "where $keySql = '" + ($Key -replace "'", "''") + "'"
    if (-not (Get-PgLines $T "select 1 from public.$Table t $where" $w)) { throw "No row with the key '$Key' is in this backup." }
  }
  # one insert per row, written by the database itself so every value is quoted correctly
  $cols = "(select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute where attrelid = 'public.$Table'::regclass and attnum > 0 and not attisdropped and attgenerated = '')"
  $sets = "(select string_agg(format('%1`$I = excluded.%1`$I', attname), ', ' order by attnum) from pg_attribute where attrelid = 'public.$Table'::regclass and attnum > 0 and not attisdropped and attgenerated = '' and attname <> all (array['$($pk -join "','")']))"
  $pkList = ($pk | ForEach-Object { "`"$_`"" }) -join ', '
  $conflict = if ($Mode -eq '1') { "'on conflict do nothing;'" } else { "'on conflict ($pkList) do update set ' || $sets || ';'" }
  $rows = Get-PgLines $T "select 'insert into public.$Table (' || $cols || ') overriding system value select ' || $cols || ' from jsonb_populate_record(null::public.$Table, ' || quote_literal(to_jsonb(t)::text) || '::jsonb) ' || $conflict from public.$Table t $where" $w
  if (-not $rows) { throw 'This table is empty in the backup.' }
  $what = if ($Mode -eq '1') { "put back DELETED rows of $Table. Rows that still exist are not changed." } else { "put back the old version of ONE row of ${Table}: $Key. It replaces what is there now." }
  $head = @("-- Made from the backup $($b.Name). It will $what",
    '-- STEP 1: run "2 Daily Backup.bat" now, so today is safe too.',
    '-- STEP 2: run this whole file in Supabase > SQL Editor. It changes nothing yet: the last line says ROLLBACK.',
    '-- STEP 3: if the two numbers look right, change the last word ROLLBACK to COMMIT and run it again.', '',
    'begin;', "set local session_replication_role = replica;   -- no automatic notices or recalculations while data is put back",
    "create temp table mms_before on commit drop as select count(*) as n from public.$Table;")
  $tail = @("select (select n from mms_before) as rows_before, count(*) as rows_after from public.$Table;", 'rollback;')
  $f = Join-Path $out "$Table $stamp.sql"
  [IO.File]::WriteAllLines($f, [string[]]($head + $rows + $tail), $u8)
  Say ''; Say "DONE: $($rows.Count) row(s) written to $f" 'Green'
  Say 'Open it, read the first lines, and follow the three steps written there.' 'Cyan'
} catch { Say ''; Say "STOPPED: $($_.Exception.Message)" 'Red'; $script:fail = 1 } finally { Stop-Copy $T; Remove-WorkFolder $w }
if ($script:fail) { exit 1 }
