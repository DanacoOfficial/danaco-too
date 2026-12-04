#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Budowa wydania klienta web (apps/web, Vite): ZIP zbudowanego katalogu dist + SHA-256 + manifest wytworu.
#   tools/release/build-web.sh
# Wynik: <WYNIK>/<wersja>/danaco-too-web-<wersja>.zip (+ .sha256, .manifest.json). Ta sama zawartość trafia na
# https://too.danaco-group.pl/ (element web programu danaco-release); paczka w wydaniach pozwala sprawdzić sumą i podpisem minisign,
# co jest opublikowane, i odtworzyć klienta na własnym serwerze. Paczka statyczna nie ma podpisu własnego.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne pnpm node jq sha256sum zip unzip
bash "$KORZEN/tools/release/version.sh" sprawdz

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
APLIKACJA="$KORZEN/apps/web"
CEL="$KATALOG/danaco-too-web-$WER.zip"

info "klient web $WER: testy, budowa (vite build) i paczka"
( cd "$APLIKACJA" && node --test tests/*.test.ts > /dev/null && pnpm run build )
[ -f "$APLIKACJA/dist/index.html" ] || blad "vite nie wytworzył dist/index.html"
rm -f "$CEL"
# odtwarzalna kolejność wpisów i stałe czasy plików (ta sama budowa = ta sama suma) — na kopii: dist zachowuje prawdziwe czasy,
# bo publikacja klienta (rsync) porównuje rozmiar i czas pliku i pominęłaby zmieniony plik o tym samym rozmiarze
KOPIA="$(mktemp -d)"
trap 'rm -rf "$KOPIA"' EXIT
cp -a "$APLIKACJA/dist/." "$KOPIA/"
( cd "$KOPIA" && find . -type f | LC_ALL=C sort | TZ=UTC xargs touch -d '2026-01-01 00:00:00' \
  && find . -type f | LC_ALL=C sort | zip -X -q -@ "$CEL" )
unzip -tq "$CEL" > /dev/null || blad "ZIP uszkodzony: $CEL"
unzip -l "$CEL" | grep -q ' index.html$' || blad "w paczce brak index.html"
zapisz_manifest "$CEL" "Web (klient przeglądarkowy, ZIP)" false "brak (paczka statyczna; integralność: minisign latest.json)"
zapisz_sha256 "$CEL"
info "gotowe: $CEL ($(rozmiar_pliku "$CEL") B)"
