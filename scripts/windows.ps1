# Builds Sill for Windows: gets Mozilla's official build, checks it, turns it into Sill, makes the installer and portable zip.
$ErrorActionPreference = 'Stop'; $PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot/.."
$version = (Get-Content VERSION -Raw).Trim(); $engine = (Get-Content ENGINE_VERSION -Raw).Trim()
Remove-Item engine, out, release -Recurse -Force -ErrorAction SilentlyContinue
New-Item engine, release -ItemType Directory | Out-Null

$base = "https://archive.mozilla.org/pub/firefox/releases/$engine"; $file = "win64/en-US/Firefox Setup $engine.exe"
Invoke-WebRequest "$base/$([uri]::EscapeUriString($file))" -OutFile engine/download.exe
$sums = (Invoke-WebRequest "$base/SHA256SUMS").Content; if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
$want = ($sums -split "`n" | Where-Object { $_.EndsWith("  $file") }) -replace ' .*'
if (!$want -or (Get-FileHash engine/download.exe).Hash -ne $want) { throw "The engine download doesn't match Mozilla's checksum" }
$sig = Get-AuthenticodeSignature engine/download.exe
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Mozilla Corporation') { throw "The engine download isn't signed by Mozilla: $($sig.Status)" }
7z x engine/download.exe -oengine -y | Out-Null

python build.py engine/core out/Sill/engine
Push-Location launcher
windres launcher.rc -O coff -o launcher.o
gcc -O2 -Wall -municode -mwindows -s -static -o ../out/Sill/Sill.exe launcher.c launcher.o
Remove-Item launcher.o
Pop-Location

# The engine's own programs show their name and icon in Task Manager and the volume mixer.
$rcedit = "$env:TEMP/rcedit.exe"
Invoke-WebRequest https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe -OutFile $rcedit
if ((Get-FileHash $rcedit).Hash -ne '3E7801DB1A5EDBEC91B49A24A094AAD776CB4515488EA5A4CA2289C400EADE2A') { throw "rcedit has hash $((Get-FileHash $rcedit).Hash)" }
foreach ($exe in Get-ChildItem out/Sill -Filter *.exe -Recurse) {
  & $rcedit $exe.FullName --set-icon branding/icon.ico --set-file-version $version --set-product-version $version --set-version-string FileDescription Sill --set-version-string ProductName Sill --set-version-string CompanyName 'MJA GRAPHICS' --set-version-string LegalTrademarks ''
}
Copy-Item LICENSE out/Sill/LICENSE.txt

$iscc = (Get-Command iscc -ErrorAction SilentlyContinue).Source ?? "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (!(Test-Path $iscc)) { choco install innosetup -y --no-progress | Out-Null }
& $iscc "/DVersion=$version" "/DSource=$PWD\out\Sill" /Q installer/sill.iss
"This file makes Sill keep its data in the Data folder here. Delete it to use your Windows profile instead." | Out-File out/Sill/portable.txt
7z a "release/Sill-Gecko-Portable-$version.zip" ./out/Sill | Out-Null
Get-ChildItem release | Select-Object Name, Length
