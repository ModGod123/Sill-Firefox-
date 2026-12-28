# Installs Sill on a real Windows machine and uses it. Writes test-results/summary.md.
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
New-Item test-results -ItemType Directory -Force | Out-Null
$version = (Get-Content VERSION -Raw).Trim(); $script:bad = 0
$app = "$env:LOCALAPPDATA\Programs\Sill Gecko"; $lines = @()
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Shot($n) { $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save("$PWD\test-results\$n.png"); $g.Dispose(); $i.Dispose() }
function Check($name, [scriptblock]$test) {
  try { $r = & $test; if ($r -eq $false) { throw 'false' }; $script:lines += "- ok: $name"; Write-Host "ok   $name" }
  catch { $script:bad++; $script:lines += "- FAILED: $name ($_)"; Write-Host "FAIL $name : $_"; try { Shot "fail-$($name -replace '\W+', '-')" } catch {} }
}
function Engines { @(Get-Process firefox -ErrorAction SilentlyContinue) }
function WaitFor([scriptblock]$t, $seconds = 40) { $end = (Get-Date).AddSeconds($seconds); while ((Get-Date) -lt $end) { if (& $t) { return $true }; Start-Sleep -Milliseconds 400 }; $false }
function Window { Engines | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function CloseSill { Engines | ForEach-Object { [void]$_.CloseMainWindow() }; if (!(WaitFor { (Engines).Count -eq 0 } 30)) { Engines | Stop-Process -Force; throw 'Sill was still running 30 seconds after its window closed' } }

$setup = "release/Sill-Gecko-Setup-$version.exe"
Check 'The installer opens' {
  $p = Start-Process $setup -PassThru; Start-Sleep 5; Shot 'installer'
  Get-Process | Where-Object { $_.ProcessName -like 'Sill-Gecko-Setup*' } | Stop-Process -Force
}
Check 'Silent install' { $p = Start-Process $setup '/VERYSILENT', '/SUPPRESSMSGBOXES', '/TASKS=desktop' -PassThru -Wait; $p.ExitCode -eq 0 -and (Test-Path "$app\Sill.exe") -and (Test-Path "$app\engine\firefox.exe") }
Check 'Programs carry the Sill name' { $bad = Get-ChildItem $app -Recurse -Filter *.exe | Where-Object { $_.VersionInfo.FileDescription -ne 'Sill' -and $_.Name -notlike 'unins*' }; if ($bad) { throw ($bad | ForEach-Object { "$($_.Name)=[$($_.VersionInfo.FileDescription)]" }) } }
Check 'Shortcut and browser registration' {
  (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Sill Gecko.lnk") -and
  (Get-ItemProperty 'HKCU:\Software\RegisteredApplications').'Sill Gecko' -and
  (Get-ItemProperty 'HKCU:\Software\Classes\SillGeckoHTML\shell\open\command').'(default)' -like '*Sill.exe" -osint -url "%1"'
}
Check 'Opens from Sill.exe with its own profile' {
  $before = Test-Path "$env:APPDATA\Mozilla\Firefox\Profiles"
  Start-Process "$app\Sill.exe"; if (!(WaitFor { Window })) { throw 'no window' }
  Start-Sleep 8; Shot 'first-run'
  if (!(Get-ChildItem $env:APPDATA -Recurse -Filter sill.json -ErrorAction SilentlyContinue) -and !(Get-ChildItem $env:APPDATA -Directory -Filter 'SillFirefox*')) { throw "no profile folder; AppData has $((Get-ChildItem $env:APPDATA).Name)" }
  if (!$before -and (Test-Path "$env:APPDATA\Mozilla\Firefox\Profiles")) { throw "it used Firefox's profile folder" }
}
Check 'A link opens in the running Sill' {
  $count = (Engines | Where-Object { $_.MainWindowHandle -ne 0 }).Count
  Set-Content "$PWD\test-results\link.html" '<title>Opened by Windows</title><h1>Opened by Windows'
  Start-Process "$app\Sill.exe" '-osint', '-url', "`"file:///$(($PWD.Path -replace '\\', '/'))/test-results/link.html`""
  if (!(WaitFor { (Window).MainWindowTitle -like 'Opened by Windows*' })) { throw "title is $((Window).MainWindowTitle)" }
  if ((Window).MainWindowTitle -match 'Firefox') { throw (Window).MainWindowTitle }
  Shot 'link'
}
Check 'A crafted link cannot add options' {
  $p = Start-Process "$app\Sill.exe" '-osint', '-url', 'https://example.com', '-headless' -PassThru -Wait
  $p.ExitCode -eq 1 -and (Window).MainWindowTitle -like 'Opened by Windows*'
}
Check "Google's sign-in page loads" {
  Start-Process "$app\Sill.exe" '-osint', '-url', '"https://accounts.google.com/signin"'
  $ok = WaitFor { (Window).MainWindowTitle -match 'Google' }; Start-Sleep 4; Shot 'google'; if (!$ok) { throw "title is $((Window).MainWindowTitle)" }
}
Check 'Closing the window ends every process' { CloseSill }
Check 'Taskbar identity matches the shortcut' {
  python tests/taskbar_id.py "$app\engine"; if ($LASTEXITCODE) { throw 'wrong identity' }
}
Check 'End-to-end checks' { python tests/test_sill.py "$app\engine" *>&1 | Tee-Object test-results/e2e.txt | Out-Host; if ($LASTEXITCODE) { throw (Get-Content test-results/e2e.txt -Tail 1) } }
Check 'Portable copy keeps its data beside itself' {
  7z x "release/Sill-Gecko-Portable-$version.zip" -otest-portable -y | Out-Null
  Start-Process test-portable/Sill/Sill.exe; if (!(WaitFor { Window })) { throw 'no window' }
  Start-Sleep 5; CloseSill; Test-Path test-portable/Sill/Data/prefs.js
}
Check 'Installing again keeps the profile' {
  $profiles = Get-ChildItem $env:APPDATA -Recurse -Filter prefs.js -ErrorAction SilentlyContinue | Where-Object FullName -like '*SillFirefox*'
  $p = Start-Process $setup '/VERYSILENT', '/SUPPRESSMSGBOXES' -PassThru -Wait
  $p.ExitCode -eq 0 -and $profiles -and (Test-Path $profiles[0].FullName)
}
Check 'Updating the published version runs the new code' {
  # The engine caches scripts in the profile, so a fresh profile can't show whether an update really takes effect.
  gh release download --pattern '*Setup*.exe' --dir previous --clobber; if ($LASTEXITCODE) { throw 'no published version to update from' }
  $silent = '/VERYSILENT', '/SUPPRESSMSGBOXES'; $profileDir = "$PWD\upgrade-profile"
  Start-Process (Get-ChildItem previous/*.exe)[0].FullName $silent -Wait
  1..2 | ForEach-Object { python tests/version.py "$app\engine" $profileDir }
  Start-Process $setup $silent -Wait
  python tests/version.py "$app\engine" $profileDir $version; if ($LASTEXITCODE) { throw 'old code still runs after the update' }
}
Check 'Uninstall removes the program' {
  Start-Process "$app\unins000.exe" '/VERYSILENT', '/SUPPRESSMSGBOXES' -Wait
  if (!(WaitFor { !(Test-Path "$app\Sill.exe") } 30)) { throw 'files left' }
  !(Test-Path 'HKCU:\Software\Classes\SillGeckoHTML')
}
$lines | Out-File test-results/summary.md -Encoding utf8
if ($bad) { exit 1 }
