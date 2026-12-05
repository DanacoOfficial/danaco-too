#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/api_staging.sh
# Responsibility:   Implements api_staging.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Kontrola TLS i API próbnej instancji za Caddy (staging) — protokoły i szyfry (testssl.sh), nagłówki bezpieczeństwa,
# skan bazowy ZAP (gdy program jest dostępny). Wymaga adresu HTTPS staging; bez adresu krok jest POMINIĘTY (kod 0).
#   tests/security/api_staging.sh https://staging.example.invalid [results_directory]
# Adres może też pochodzić ze zmiennej DANACO_TOO_STAGING_URL. Cel musi być własną instancją próbną (nie produkcją).
set -u
. "$(dirname "${BASH_SOURCE[0]}")/../../tools/config.sh" || exit 2
ADDRESS="${1:-$DANACO_TOO_STAGING_URL}"
RESULTS="${2:-${TMPDIR:-/tmp}/too-staging}"
if [ -z "$ADDRESS" ]; then
  echo "[POMINIĘTO] brak adresu staging (argument albo DANACO_TOO_STAGING_URL) — kontrola TLS i API wymaga adresu"
  exit 0
fi
case "$ADDRESS" in https://*) ;; *) echo "api_staging: wymagany adres https://" >&2; exit 2 ;; esac
mkdir -p "$RESULTS"
HOST="${ADDRESS#https://}"
HOST="${HOST%%/*}"
STATUS=0
error() { printf '   [BŁĄD] %s\n' "$1"; STATUS=1; }

printf '== TLS (testssl.sh)\n'
if command -v testssl.sh > /dev/null 2>&1; then
  testssl.sh --quiet --warnings off --protocols --headers --vulnerable --jsonfile "$RESULTS/testssl.json" "$HOST" > "$RESULTS/testssl.txt" 2>&1
  if [ -s "$RESULTS/testssl.json" ]; then
    python3 - "$RESULTS/testssl.json" << 'END' || STATUS=1
import json, sys
data = json.load(open(sys.argv[1]))
problems = []
for entry in data:
    id_, severity, finding_text = entry.get("id", ""), entry.get("severity", ""), entry.get("finding", "")
    if id_ in {"SSLv2", "SSLv3", "TLS1", "TLS1_1"} and "offered" in finding_text and "not offered" not in finding_text:
        problems.append(f"protokół przestarzały włączony: {id_}")
    if severity in {"HIGH", "CRITICAL"}:
        problems.append(f"{id_}: {severity}")
if not any(w.get("id") == "TLS1_3" and "offered" in w.get("finding", "") and "not offered" not in w.get("finding", "") for w in data):
    problems.append("TLS 1.3 nie jest oferowany")
print(f"   problemów TLS: {len(problems)}")
for line in problems:
    print("   [BŁĄD]", line)
sys.exit(1 if problems else 0)
END
  else
    error "testssl.sh nie zwrócił wyniku ($RESULTS/testssl.txt)"
  fi
else
  echo "   [POMINIĘTO] testssl.sh niedostępny"
fi

printf '== nagłówki i zachowanie API\n'
HEADERS="$(curl -sS -m 15 -D - -o /dev/null "$ADDRESS/api/health" 2> "$RESULTS/curl.err")" || error "brak odpowiedzi z $ADDRESS/api/health"
printf '%s' "$HEADERS" | grep -qi '^strict-transport-security:' || error "brak Strict-Transport-Security"
printf '%s' "$HEADERS" | grep -qi '^x-content-type-options: *nosniff' || error "brak X-Content-Type-Options: nosniff"
printf '%s' "$HEADERS" | grep -qiE '^server:.*[0-9]\.[0-9]' && error "nagłówek Server ujawnia wersję"
[ "$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "$ADDRESS/api/status")" = 401 ] || error "GET /api/status bez podpisu nie zwraca 401"
[ "$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "http://$HOST/api/health" --max-redirs 0)" != 200 ] || error "HTTP bez TLS zwraca 200 (brak przekierowania)"

printf '== ZAP (skan bazowy)\n'
if command -v zap-baseline.py > /dev/null 2>&1; then
  zap-baseline.py -t "$ADDRESS" -J "$RESULTS/zap.json" -I > "$RESULTS/zap.txt" 2>&1
  python3 -c "
import json, sys
alerts = [a for s in json.load(open(sys.argv[1])).get('site', []) for a in s.get('alerts', []) if str(a.get('riskcode')) == '3']
print(f'   alertów wysokich: {len(alerts)}')
sys.exit(1 if alerts else 0)" "$RESULTS/zap.json" || STATUS=1
elif command -v zap > /dev/null 2>&1; then
  echo "   [POMINIĘTO] program zap dostępny, ale wywołanie bazowe wymaga opisu programu (describe zap) — uzupełnić"
else
  echo "   [POMINIĘTO] ZAP niedostępny na tej maszynie"
fi

[ "$STATUS" -eq 0 ] && echo "api_staging: OK" || echo "api_staging: BŁĄD"
exit "$STATUS"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
