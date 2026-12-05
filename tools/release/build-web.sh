#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/build-web.sh
# Responsibility:   Implements build-web.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budowa wydania klienta web (apps/web, Vite): ZIP zbudowanego katalogu dist + SHA-256 + manifest wytworu.
#   tools/release/build-web.sh
# Wynik: <RESULT>/<version>/danaco-too-web-<version>.zip (+ .sha256, .manifest.json). Ta sama zawartość trafia na
# https://too.danaco-group.pl/ (element web programu danaco-release); paczka w wydaniach pozwala sprawdzić sumą i podpisem minisign,
# co jest opublikowane, i odtworzyć klienta na własnym serwerze. Paczka statyczna nie ma podpisu własnego.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items pnpm node jq sha256sum zip unzip
bash "$ROOT/tools/release/version.sh" check

VERSION="$(version)"
DIRECTORY="$(version_directory)"
APP="$ROOT/apps/web"
TARGET="$DIRECTORY/danaco-too-web-$VERSION.zip"

info "klient web $VERSION: testy, budowa (vite build) i paczka"
( cd "$APP" && node --test tests/*.test.ts > /dev/null && pnpm run build )
[ -f "$APP/dist/index.html" ] || error "vite nie wytworzył dist/index.html"
rm -f "$TARGET"
# odtwarzalna kolejność wpisów i stałe czasy plików (ta sama budowa = ta sama suma) — na kopii: dist zachowuje prawdziwe czasy,
# bo publikacja klienta (rsync) porównuje rozmiar i czas pliku i pominęłaby zmieniony plik o tym samym rozmiarze
COPY="$(mktemp -d)"
trap 'rm -rf "$COPY"' EXIT
cp -a "$APP/dist/." "$COPY/"
( cd "$COPY" && find . -type f | LC_ALL=C sort | TZ=UTC xargs touch -d '2026-01-01 00:00:00' \
  && find . -type f | LC_ALL=C sort | zip -X -q -@ "$TARGET" )
unzip -tq "$TARGET" > /dev/null || error "ZIP uszkodzony: $TARGET"
unzip -l "$TARGET" | grep -q ' index.html$' || error "w paczce brak index.html"
write_manifest "$TARGET" "Web (klient przeglądarkowy, ZIP)" false "brak (paczka statyczna; integralność: minisign latest.json)"
write_sha256 "$TARGET"
info "gotowe: $TARGET ($(file_size "$TARGET") B)"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
