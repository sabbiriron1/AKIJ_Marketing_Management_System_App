. "$PSScriptRoot\common.ps1"
Say 'MMS SAFETY - FIRST TIME SETUP' 'Cyan'
Say 'This saves how to reach the database, so the daily backup runs with one double-click.'
Say 'The password is the DATABASE password of the Supabase project, not your MMS sign-in password.'
Say 'Forgot it? Supabase > Database > Settings > Reset database password. MMS itself does not use this password.'
Say ''
function Ask($q, $d) { $a = Read-Host "$q [$d]"; if ($a) { $a.Trim() } else { $d } }
$server = Ask 'Server (press Enter to accept)' 'aws-0-eu-west-1.pooler.supabase.com'
$user = Ask 'User (press Enter to accept)' 'postgres.gvmklvgkkenjppmktxqt'
$pw = Read-Host 'Database password (it is hidden while you type)' -AsSecureString
if ($pw.Length -eq 0) { Stop-Tool 'No password was typed.' }
Say ''
Say 'A second copy protects you if this computer breaks. Use a USB disk or a private synced folder.'
$second = (Read-Host 'Folder for a second copy (press Enter to skip)').Trim('" ')
if ($second -and -not (Test-Path $second -PathType Container)) { Stop-Tool "The folder $second was not found." }
$null = New-Item -ItemType Directory -Force $MmsHome
# Only this Windows user may open the folder (and the computer's own system and administrators).
$null = & icacls.exe $MmsHome /inheritance:r /grant:r "*$([Security.Principal.WindowsIdentity]::GetCurrent().User.Value):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'
if ($LASTEXITCODE -ne 0) { Say "The folder could not be made private. Check who can open $MmsHome." 'Yellow' }
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))
$C = @{ Server = $server; Port = 5432; User = $user; Database = 'postgres'; Ssl = 'require'; Password = $plain }
$w = New-WorkFolder
try { $n = Get-PgLines $C 'select count(*) from public.employees' $w } catch { Remove-WorkFolder $w; Stop-Tool "Could not connect, so nothing was saved.`n$($_.Exception.Message)" }
Remove-WorkFolder $w
# Export-Clixml encrypts the password for this Windows user on this computer only.
[pscustomobject]@{ Server = $server; Port = 5432; User = $user; Database = 'postgres'; Ssl = 'require'; Password = $pw; SecondFolder = $second } | Export-Clixml $ConfigFile
Say ''
Say "CONNECTED. $n people are on the team list." 'Green'
Say "Backups will be kept in: $MmsHome"
Say 'Next: double-click "2 Daily Backup.bat".' 'Cyan'
