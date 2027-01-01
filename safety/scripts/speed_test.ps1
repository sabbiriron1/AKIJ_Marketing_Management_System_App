param([string]$SqlFile, [string]$Backup = 'latest')
. "$PSScriptRoot\common.ps1"
Say 'SPEED TEST ON A PRIVATE COPY' 'Cyan'
Say 'It opens your newest backup on this computer, then asks every MMS list as every person. The live MMS is not touched.'
if ($SqlFile) { if (-not (Test-Path $SqlFile)) { Stop-Tool "The file $SqlFile was not found." }; $SqlFile = (Resolve-Path $SqlFile).Path }
$b = Select-Backup $Backup; $w = New-WorkFolder; $T = $null; $bad = 0
function Measure-Lists($title) {
  Say ''; Say $title 'White'
  $r = Get-PgLines $T ([IO.File]::ReadAllText("$PSScriptRoot\speed_test.sql")) $w
  foreach ($l in $r) {
    $x = $l -split '\|'; $ms = [int]$x[1]
    $mark = if ($x[3] -ne '0') { 'ERROR'; } elseif ($ms -gt 600) { 'TOO SLOW' } elseif ($ms -gt 200) { 'WATCH' } else { 'GOOD' }
    $col = @{ 'GOOD' = 'Green'; 'WATCH' = 'Yellow' }[$mark]; if (-not $col) { $col = 'Red'; $script:bad++ }
    Say ("  {0,-22} slowest {1,6} ms   average {2,6} ms   {3}{4}" -f $x[0], $ms, $x[2], $mark, $(if ($x[3] -ne '0') { " ($($x[3]) people: $($x[4]))" })) $col
  }
}
try {
  Say "Opening $($b.Name)..."
  $T = Start-Copy $w; $null = Restore-Copy $T $b $w; $null = Get-PgLines $T 'analyze;' $w
  Measure-Lists 'NOW:'
  if ($SqlFile) {
    $script:bad = 0; $o = Join-Path $w 'try.out'; $e = Join-Path $w 'try.err'
    Say ''; Say "Running $(Split-Path $SqlFile -Leaf) on the copy..." 'White'
    $code = Invoke-Pg $T 'psql.exe' @('-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1', '-P', 'pager=off', '-f', $SqlFile) $o $e
    $txt = [IO.File]::ReadAllText($e).Trim(); if ($txt) { Say $txt $(if ($code) { 'Red' } else { 'DarkGray' }) }
    if ($code -ne 0) { throw 'This SQL file has an ERROR. Do not run it on the live database.' }
    Say 'The file ran without an error. Its last results:' 'Green'; [IO.File]::ReadAllLines($o) | Select-Object -Last 15 | ForEach-Object { Say "  $_" }
    Measure-Lists 'AFTER THE FILE:'
  }
} catch { $bad++; Say $_.Exception.Message 'Red' } finally { Stop-Copy $T; Remove-WorkFolder $w }
Say ''
if ($bad) { Stop-Tool 'Something is too slow or has an error. Do not put this on the live site yet.' }
Say 'PASSED. This computer is faster than the free Supabase server, so a WATCH here can be slow on live.' 'Green'
