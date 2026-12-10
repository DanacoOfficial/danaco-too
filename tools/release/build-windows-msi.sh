#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/build-windows-msi.sh
# Responsibility:   Implements build-windows-msi.
# Dependencies:     danaco-vm (strefa windows)
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budowa wydania Windows: instalator MSI (Tauri 2, WiX) w maszynie strefy `windows`, bo WiX działa tylko na Windows.
#   tools/release/build-windows-msi.sh
# Skrypt buduje interfejs na danaco-nexus, przesyła do maszyny wyłącznie źródła potrzebne Cargo i Tauri, buduje MSI
# dla x86_64-pc-windows-msvc i pobiera sam instalator. Klucze podpisu nie opuszczają danaco-nexus: MSI jest niepodpisany
# (`signed:false` w manifeście), a podpis minisign dodaje publish.sh.
# Wynik: <RESULT>/<version>/Danaco-Too_<version>_x64_pl-PL.msi + .manifest.json (+ .sha256).
# Zmienne: DANACO_TOO_VM (program strefy, domyślnie danaco-vm), DANACO_TOO_MSI_JOB (identyfikator zadania strefy).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items pnpm jq sha256sum file rsync
VM="${DANACO_TOO_VM:-danaco-vm}"
command -v "$VM" > /dev/null 2>&1 || error "brak programu strefy maszyn: $VM"
bash "$ROOT/tools/release/version.sh" check

VERSION="$(version)"
DIRECTORY="$(version_directory)"
TARGET="$DIRECTORY/Danaco-Too_${VERSION}_x64_pl-PL.msi"
# Stała nazwa zadania pozwala następnemu uruchomieniu zamknąć sesję osieroconą po przerwaniu skryptu sygnałem KILL.
JOB="${DANACO_TOO_MSI_JOB:-too-msi-release}"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/too-msi-XXXXXX")"
DOWNLOAD="$STAGE/result"
STARTED=0

vm() { "$VM" --zadanie "$JOB" windows "$@"; }
finish() {
  # Sesja maszyny i katalog roboczy są usuwane zawsze, także po błędzie.
  [ "$STARTED" = 0 ] || vm stop > /dev/null 2>&1 || true
  rm -rf "$STAGE"
}
trap finish EXIT
# Sygnał przerwania kończy skrypt przez exit, więc pułapka EXIT zamyka sesję maszyny także po zatrzymaniu zadania.
trap 'exit 130' INT TERM HUP

info "Windows MSI $VERSION: pnpm install i front (tsc + vite)"
( cd "$ROOT" && pnpm install --frozen-lockfile && pnpm --filter @danaco-too/windows run build )

info "Windows MSI $VERSION: przygotowanie źródeł dla maszyny"
SOURCES="$STAGE/sources"
mkdir -p "$SOURCES/apps/windows" "$SOURCES/contracts/schemas" "$DOWNLOAD"
cp "$ROOT/Cargo.toml" "$ROOT/Cargo.lock" "$SOURCES/"
rsync -a --exclude target "$ROOT/apps/windows/src-tauri" "$SOURCES/apps/windows/"
rsync -a "$ROOT/apps/windows/dist" "$SOURCES/apps/windows/"
cp "$ROOT/contracts/schemas/text-pl.json" "$SOURCES/contracts/schemas/"
printf '{"version":"%s"}\n' "$VERSION" > "$SOURCES/tauri-msi.json"

info "Windows MSI $VERSION: sesja strefy windows ($JOB)"
vm stop > /dev/null 2>&1 || true
vm start --czekaj 3600
STARTED=1
vm przeslij "$SOURCES"

info "Windows MSI $VERSION: cargo tauri build --bundles msi (x86_64-pc-windows-msvc), bez podpisu"
# Windows PowerShell 5.1 traktuje wpisy Cargo na stderr jako błędy przy ErrorActionPreference=Stop, więc o wyniku decydują kody wyjścia.
# Wzorzec maszyny ma domyślnie host MinGW (x86_64-pc-windows-gnu), a skrypty budowy zależności wymagają hosta MSVC, więc budowa
# używa zestawu narzędzi stable-x86_64-pc-windows-msvc (doinstalowywanego, gdy go brakuje).
BUILD_COMMAND="\$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'; \
rustup toolchain install stable-x86_64-pc-windows-msvc --profile minimal --no-self-update; \
if (\$LASTEXITCODE -ne 0) { exit \$LASTEXITCODE }; \
Set-Location C:\\praca\\apps\\windows\\src-tauri; \
cargo tauri build --target x86_64-pc-windows-msvc --bundles msi --config C:\\praca\\tauri-msi.json; \
if (\$LASTEXITCODE -ne 0) { exit \$LASTEXITCODE }; \
\$msi = Get-ChildItem C:\\praca\\target\\x86_64-pc-windows-msvc\\release\\bundle\\msi\\*_${VERSION}_x64_pl-PL.msi | Select-Object -First 1; \
if (-not \$msi) { exit 3 }; \
New-Item -ItemType Directory -Force C:\\praca\\msi | Out-Null; \
Copy-Item -Force \$msi.FullName C:\\praca\\msi\\; \
if (-not \$?) { exit 4 }"
# Kompilacja z LTO przez kilka minut nie wypisuje nic, a nadzorca zadań uznaje milczenie dłuższe niż 300 s za zawieszenie i kończy
# zadanie, więc budowa działa w tle, a skrypt co minutę wypisuje wiersz postępu.
vm ssh "$BUILD_COMMAND" --czas 5400 &
BUILD_PID=$!
while kill -0 "$BUILD_PID" 2> /dev/null; do
  sleep 60
  ! kill -0 "$BUILD_PID" 2> /dev/null || info "budowa MSI w maszynie trwa"
done
wait "$BUILD_PID" || error "budowa MSI w maszynie nieudana"
vm pobierz "msi/*.msi" --do "$DOWNLOAD"
vm stop > /dev/null
STARTED=0

ARTIFACT="$(find "$DOWNLOAD" -name "*_${VERSION}_x64_pl-PL.msi" | head -n1)"
[ -n "$ARTIFACT" ] || error "maszyna nie oddała instalatora MSI w wersji $VERSION"
cp -f "$ARTIFACT" "$TARGET"

file -b "$TARGET" | grep -qi 'Composite Document File\|MSI Installer' || error "wytwór nie jest pakietem MSI: $TARGET"
write_manifest "$TARGET" "Windows (instalator MSI)" false "brak (bez Authenticode)"
write_sha256 "$TARGET"
info "gotowe: $TARGET ($(file_size "$TARGET") B), signed:false"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
