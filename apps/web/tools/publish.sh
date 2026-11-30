#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Publikacja witryny i klienta webowego Danaco Too: kopiuje dist/ (witryna w /, aplikacja w /app/, strony /pobierz/;
# budowa: `npm run build` = vite build + tools/zbuduj-witryne.mjs) do katalogu serwowanego przez Caddy (data/www) z rsync --delete.
#  - makiety/ (podgląd systemu projektowego) zostają nietknięte: nie są nadpisywane ani usuwane,
#  - public-releases/ (wydania do pobrania) to osobny katalog obok www/ — skrypt go nie dotyka,
#  - właściciel danaco-official:danaco-too-embedding-api (grupa dziedziczona z katalogu www/ przez setgid), pliki 0644, katalogi 0755
#    (katalog główny www/ zostaje bez zmian; prawa grupy i Caddy dają ACL, więc kontrola praw dotyczy tylko praw innych użytkowników),
#  - index.html trafia na końcu (nowe zasoby z odciskiem są już na miejscu), potem usuwane są stare pliki.
# Użycie: tools/publish.sh [-n|--sucho] [--bez-sprawdzenia]      (zmienne: DIST, CEL, ADRES, WLASCICIEL, GRUPA)
set -euo pipefail

KAT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="${DIST:-$KAT/dist}"
CEL="${CEL:-/danaco-nexus/danaco-projects/danaco-too/environments/production/data/www}"
ADRES="${ADRES:-https://too.danaco-group.pl}"
WLASCICIEL="${WLASCICIEL:-danaco-official}"
GRUPA="${GRUPA:-danaco-too-embedding-api}"
SUCHO=0
SPRAWDZ=1
for a in "$@"; do
  case "$a" in
    -n|--sucho) SUCHO=1 ;;
    --bez-sprawdzenia) SPRAWDZ=0 ;;
    *) echo "Nieznany argument: $a" >&2; exit 2 ;;
  esac
done

[ -f "$DIST/index.html" ] || { echo "Brak $DIST/index.html — najpierw zbuduj witrynę i klienta (npm run build)." >&2; exit 1; }
[ -f "$DIST/app/index.html" ] || { echo "Brak $DIST/app/index.html — najpierw zbuduj klienta (vite build)." >&2; exit 1; }
[ -d "$CEL" ] || { echo "Brak katalogu docelowego $CEL." >&2; exit 1; }
case "$CEL" in
  *public-releases*) echo "Odmowa: katalog wydań (public-releases) publikuje się osobno." >&2; exit 1 ;;
esac
case "$(basename "$CEL")" in www) ;; *) echo "Odmowa: oczekiwano katalogu o nazwie www (CEL=$CEL)." >&2; exit 1 ;; esac

OPCJE=(-rlt --chmod=D755,F644 --exclude=/makiety/ --exclude=/makiety)
[ "$SUCHO" = 1 ] && OPCJE+=(-n -i)

echo "== 1/3 zasoby (bez index.html i makiet)"
rsync "${OPCJE[@]}" --exclude=/index.html "$DIST"/ "$CEL"/
echo "== 2/3 index.html"
rsync -lt --chmod=F644 $([ "$SUCHO" = 1 ] && echo "-n -i") "$DIST/index.html" "$CEL/index.html"
echo "== 3/3 usunięcie starych plików (--delete; makiety/ chronione)"
rsync "${OPCJE[@]}" --delete "$DIST"/ "$CEL"/

if [ "$SUCHO" = 1 ]; then echo "Próba na sucho zakończona — nic nie zmieniono."; exit 0; fi

# Właściciel i grupa (poza makietami): zmiana grupy może wymagać sudo, gdy konto nie należy do grupy docelowej.
niezgodne="$(find "$CEL" -path "$CEL/makiety" -prune -o \( ! -user "$WLASCICIEL" -o ! -group "$GRUPA" \) -print | head -1 || true)"
if [ -n "$niezgodne" ]; then
  # makiety/ pomijamy także tutaj (prune) — skrypt ich nie dotyka
  find "$CEL" -path "$CEL/makiety" -prune -o ! -group "$GRUPA" -exec chgrp -h "$GRUPA" {} + 2>/dev/null \
    || find "$CEL" -path "$CEL/makiety" -prune -o ! -group "$GRUPA" -exec sudo -n chgrp -h "$GRUPA" {} +
fi
zle="$(find "$CEL" -mindepth 1 -path "$CEL/makiety" -prune -o \( ! -user "$WLASCICIEL" -o ! -group "$GRUPA" -o -perm /o+w \) -print | head -5 || true)"
if [ -n "$zle" ]; then echo "Niezgodne właściciele lub prawa:"; echo "$zle"; exit 1; fi
echo "Właściciel $WLASCICIEL:$GRUPA, brak zapisu dla innych użytkowników — zgodnie."

if [ "$SPRAWDZ" = 1 ]; then
  wynik=0
  for sciezka in / /app/ /pobierz/index.html /polityka-prywatnosci/index.html /sitemap.xml /makiety/too-00-system.html /releases/latest.json; do
    kod="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$ADRES$sciezka" || true)"
    echo "GET $sciezka → $kod"
    [ "$kod" = 200 ] || wynik=1
  done
  [ "$wynik" = 0 ] || { echo "Kontrola adresów nie przeszła." >&2; exit 1; }
fi
echo "Publikacja zakończona."
