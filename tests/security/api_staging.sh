#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Kontrola TLS i API próbnej instancji za Caddy (staging) — protokoły i szyfry (testssl.sh), nagłówki bezpieczeństwa,
# skan bazowy ZAP (gdy program jest dostępny). Wymaga adresu HTTPS staging; bez adresu krok jest POMINIĘTY (kod 0).
#   tests/security/api_staging.sh https://staging.przyklad.invalid [wyniki_dir]
# Adres może też pochodzić ze zmiennej DANACO_TOO_STAGING_URL. Cel musi być własną instancją próbną (nie produkcją).
set -u
ADRES="${1:-${DANACO_TOO_STAGING_URL:-}}"
WYNIKI="${2:-${TMPDIR:-/tmp}/too-staging}"
if [ -z "$ADRES" ]; then
  echo "[POMINIĘTO] brak adresu staging (argument albo DANACO_TOO_STAGING_URL) — kontrola TLS i API wymaga adresu"
  exit 0
fi
case "$ADRES" in https://*) ;; *) echo "api_staging: wymagany adres https://" >&2; exit 2 ;; esac
mkdir -p "$WYNIKI"
HOST="${ADRES#https://}"
HOST="${HOST%%/*}"
STATUS=0
blad() { printf '   [BŁĄD] %s\n' "$1"; STATUS=1; }

printf '== TLS (testssl.sh)\n'
if command -v testssl.sh > /dev/null 2>&1; then
  testssl.sh --quiet --warnings off --protocols --headers --vulnerable --jsonfile "$WYNIKI/testssl.json" "$HOST" > "$WYNIKI/testssl.txt" 2>&1
  if [ -s "$WYNIKI/testssl.json" ]; then
    python3 - "$WYNIKI/testssl.json" << 'KONIEC' || STATUS=1
import json, sys
dane = json.load(open(sys.argv[1]))
zle = []
for wpis in dane:
    id_, waga, tekst = wpis.get("id", ""), wpis.get("severity", ""), wpis.get("finding", "")
    if id_ in {"SSLv2", "SSLv3", "TLS1", "TLS1_1"} and "offered" in tekst and "not offered" not in tekst:
        zle.append(f"protokół przestarzały włączony: {id_}")
    if waga in {"HIGH", "CRITICAL"}:
        zle.append(f"{id_}: {waga}")
if not any(w.get("id") == "TLS1_3" and "offered" in w.get("finding", "") and "not offered" not in w.get("finding", "") for w in dane):
    zle.append("TLS 1.3 nie jest oferowany")
print(f"   problemów TLS: {len(zle)}")
for wiersz in zle:
    print("   [BŁĄD]", wiersz)
sys.exit(1 if zle else 0)
KONIEC
  else
    blad "testssl.sh nie zwrócił wyniku ($WYNIKI/testssl.txt)"
  fi
else
  echo "   [POMINIĘTO] testssl.sh niedostępny"
fi

printf '== nagłówki i zachowanie API\n'
NAGLOWKI="$(curl -sS -m 15 -D - -o /dev/null "$ADRES/api/health" 2> "$WYNIKI/curl.err")" || blad "brak odpowiedzi z $ADRES/api/health"
printf '%s' "$NAGLOWKI" | grep -qi '^strict-transport-security:' || blad "brak Strict-Transport-Security"
printf '%s' "$NAGLOWKI" | grep -qi '^x-content-type-options: *nosniff' || blad "brak X-Content-Type-Options: nosniff"
printf '%s' "$NAGLOWKI" | grep -qiE '^server:.*[0-9]\.[0-9]' && blad "nagłówek Server ujawnia wersję"
[ "$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "$ADRES/api/status")" = 401 ] || blad "GET /api/status bez podpisu nie zwraca 401"
[ "$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "http://$HOST/api/health" --max-redirs 0)" != 200 ] || blad "HTTP bez TLS zwraca 200 (brak przekierowania)"

printf '== ZAP (skan bazowy)\n'
if command -v zap-baseline.py > /dev/null 2>&1; then
  zap-baseline.py -t "$ADRES" -J "$WYNIKI/zap.json" -I > "$WYNIKI/zap.txt" 2>&1
  python3 -c "
import json, sys
alerty = [a for s in json.load(open(sys.argv[1])).get('site', []) for a in s.get('alerts', []) if str(a.get('riskcode')) == '3']
print(f'   alertów wysokich: {len(alerty)}')
sys.exit(1 if alerty else 0)" "$WYNIKI/zap.json" || STATUS=1
elif command -v zap > /dev/null 2>&1; then
  echo "   [POMINIĘTO] program zap dostępny, ale wywołanie bazowe wymaga opisu programu (describe zap) — uzupełnić"
else
  echo "   [POMINIĘTO] ZAP niedostępny na tej maszynie"
fi

[ "$STATUS" -eq 0 ] && echo "api_staging: OK" || echo "api_staging: BŁĄD"
exit "$STATUS"
