param([string]$Backup)
. "$PSScriptRoot\common.ps1"
Say 'TEST A BACKUP' 'Cyan'
Say 'This opens the backup in a private database on this computer and counts every table. The live MMS is not touched.'
$b = Select-Backup $Backup; $w = New-WorkFolder; $T = $null; $bad = 0
try {
  Say "Opening $($b.Name)..."
  $T = Start-Copy $w; $msg = Restore-Copy $T $b $w
  $now = @{}; Get-PgLines $T $CountSql $w | ForEach-Object { $x = $_ -split '\|'; $now[$x[0]] = [int64]$x[1] }
  $sum = 0
  foreach ($l in [IO.File]::ReadAllLines((Join-Path $b.FullName 'rows.txt'))) {
    $x = $l -split '\|'; $want = [int64]$x[1]; $got = $now[$x[0]]
    if ($null -eq $got) { $bad++; Say "  MISSING  $($x[0])" 'Red'; continue }
    $sum += $got
    # a few rows may be written between the copy and the count
    if ([Math]::Abs($want - $got) -gt [Math]::Max(20, $want * 0.05)) { $bad++; Say "  WRONG    $($x[0]): expected $want rows, found $got" 'Red' }
  }
  $fn = Get-PgLines $T "select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'app'::regnamespace)" $w
  $pol = Get-PgLines $T 'select count(*) from pg_policies' $w
  if ($msg) { Say "$($msg.Count) message(s) while opening:" 'Yellow'; $msg | Select-Object -First 8 | ForEach-Object { Say "  $_" 'Yellow' } }
  Say ("Found {0} tables, {1:N0} rows, {2} functions and {3} access rules." -f $now.Count, $sum, $fn, $pol)
  $auth = Join-Path $b.FullName 'accounts.dump'; if (-not (Test-Path $auth)) { Say 'This backup has no sign-in accounts.' 'Yellow' }
} catch { $bad++; Say $_.Exception.Message 'Red' } finally { Stop-Copy $T; Remove-WorkFolder $w }
Say ''
if ($bad) { Stop-Tool 'This backup has a problem. Make a new one and test again.' }
Say 'THE BACKUP WORKS. It can be opened and no table is missing.' 'Green'
