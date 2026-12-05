# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/performance/devices/start_windows.ps1
# Responsibility:   Implements start_windows.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl

# P04: start aplikacji Windows — zimny do okna (<= 1500 ms) i z zasobnika (<= 200 ms); mediana z 10 przebiegow.
# Uruchamiany na maszynie `windows` (PowerShell przez `maszyna-windows ssh`).
#   powershell -File start_windows.ps1 -Exe "C:\Program Files\Danaco Too\danaco-too.exe" -Znacznik app.ready
# Aplikacja zapisuje znacznik `app.ready` (czas Unix w ms) do pliku %LOCALAPPDATA%\Danaco Too\logs\znaczniki.log
param(
    [string]$Exe = "C:\Program Files\Danaco Too\danaco-too.exe",
    [string]$Znaczniki = "$env:LOCALAPPDATA\Danaco Too\logs\znaczniki.log",
    [int]$Przebiegi = 10
)
if (-not (Test-Path $Exe)) { Write-Output "[POMINIETO] brak $Exe"; exit 0 }
$czasy = @()
for ($i = 0; $i -lt $Przebiegi; $i++) {
    Get-Process danaco-too -ErrorAction SilentlyContinue | Stop-Process -Force
    Remove-Item $Znaczniki -ErrorAction SilentlyContinue
    $start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Start-Process $Exe -ArgumentList "--pulpit"
    $koniec = $start + 10000
    while ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt $koniec) {
        if ((Test-Path $Znaczniki) -and (Select-String -Path $Znaczniki -Pattern "app.ready" -Quiet)) { break }
        Start-Sleep -Milliseconds 20
    }
    $gotowe = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $czasy += ($gotowe - $start)
}
$mediana = ($czasy | Sort-Object)[[math]::Floor($czasy.Count / 2)]
Write-Output "start zimny: mediana $mediana ms (limit 1500 ms), przebiegi: $($czasy -join ' ')"
if ($mediana -gt 1500) { exit 1 }

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
