# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/windows-update-check.ps1
# Responsibility:   Checks the in-place update of the Windows installer inside the windows zone machine.
# Dependencies:     tools/release/test-update-windows.sh
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
#
# Skrypt działa w maszynie strefy windows (C:\praca): instaluje poprzednią wersję (NSIS: /S, MSI: msiexec /qn), zapisuje plik w katalogu
# danych aplikacji, instaluje wersję bieżącą nad nią i sprawdza numer wersji w rejestrze, zachowanie danych oraz start aplikacji.
# Kod wyjścia 0 oznacza zaliczenie; kody 10 do 16 oznaczają kolejne niezaliczone kontrole, a każdy kod towarzyszy wierszowi opisu.
param(
  [Parameter(Mandatory = $true)][ValidateSet('nsis', 'msi')][string]$Kind,
  [Parameter(Mandatory = $true)][string]$Previous,
  [Parameter(Mandatory = $true)][string]$Current,
  [Parameter(Mandatory = $true)][string]$PreviousVersion,
  [Parameter(Mandatory = $true)][string]$CurrentVersion
)
$ErrorActionPreference = 'Continue'

function Get-Installed {
  $keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Danaco Too' } | Select-Object -First 1
}

function Install-Package([string]$File) {
  if ($Kind -eq 'msi') {
    $process = Start-Process msiexec -ArgumentList '/i', "`"$File`"", '/qn', '/norestart' -Wait -PassThru
  } else {
    $process = Start-Process $File -ArgumentList '/S' -Wait -PassThru
  }
  return $process.ExitCode
}

$code = Install-Package $Previous
if ($code -ne 0) { Write-Output "instalacja poprzedniej wersji: kod $code"; exit 10 }
$before = Get-Installed
if (-not $before -or $before.DisplayVersion -ne $PreviousVersion) {
  Write-Output "po instalacji poprzedniej wersji rejestr pokazuje: $($before.DisplayVersion), oczekiwano $PreviousVersion"; exit 11
}
Write-Output "zainstalowano poprzednią wersję: $($before.DisplayVersion)"

$data = Join-Path $env:APPDATA 'pl.danaco.too.windows'
New-Item -ItemType Directory -Force $data | Out-Null
Set-Content -Path (Join-Path $data 'update-marker') -Value 'update-marker'

$code = Install-Package $Current
if ($code -ne 0) { Write-Output "aktualizacja do wersji bieżącej: kod $code"; exit 12 }
$after = Get-Installed
if (-not $after -or $after.DisplayVersion -ne $CurrentVersion) {
  Write-Output "po aktualizacji rejestr pokazuje: $($after.DisplayVersion), oczekiwano $CurrentVersion"; exit 13
}
$entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Danaco Too' })
if ($entries.Count -ne 1) { Write-Output "po aktualizacji jest $($entries.Count) wpisów programu, oczekiwano 1"; exit 14 }
if (-not (Test-Path (Join-Path $data 'update-marker'))) { Write-Output 'dane aplikacji nie przetrwały aktualizacji'; exit 15 }

$directory = "$($after.InstallLocation)".Trim("`"")
if (-not $directory) { $directory = if ($Kind -eq 'msi') { Join-Path $env:ProgramFiles 'Danaco Too' } else { Join-Path $env:LOCALAPPDATA 'Danaco Too' } }
$program = Get-ChildItem $directory -Filter *.exe -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'uninstall|unins' } | Select-Object -First 1
if (-not $program) { Write-Output "brak pliku programu w $directory (zawartosc: $((Get-ChildItem $directory -Recurse -ErrorAction SilentlyContinue | Select-Object -First 10 -ExpandProperty FullName) -join ', '))"; exit 16 }
$started = Start-Process $program.FullName -PassThru
Start-Sleep -Seconds 8
if ($started.HasExited) { Write-Output "aplikacja zakończyła działanie po aktualizacji (kod $($started.ExitCode))"; exit 16 }
Stop-Process -Id $started.Id -Force
Write-Output "aktualizacja zaliczona ($Kind): $($before.DisplayVersion) -> $($after.DisplayVersion), dane zachowane, aplikacja działa po 8 s"
exit 0

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
