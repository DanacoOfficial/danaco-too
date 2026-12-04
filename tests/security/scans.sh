#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# SEC11: skany zależności i kodu (osv-scanner, trivy fs, semgrep) + gitleaks na repozytorium.
#   tests/security/scans.sh [wyniki_dir]
# Bramka: 0 krytycznych (CVSS ≥ 9,0 / CRITICAL) bez uzasadnienia w tests/security/sec11-exceptions.txt (jeden identyfikator w wierszu,
# komentarz po „#” z uzasadnieniem i terminem). Programy z katalogu danaco-programs na nexusie; brakujący program = krok POMINIĘTY.
# Raporty (bez wartości sekretów) trafiają do katalogu wyników; kod wyjścia ≠ 0 przy krytycznych, trafieniach sekretów
# albo awarii skanera (brak pliku wyniku, błąd odczytu raportu) — awaria nie może wyglądać jak zielony wynik.
# SEC11_WYMAGAJ=1 (ustawia ladder release): brak narzędzia też jest błędem, a nie pominięciem.
set -u
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$KORZEN" || exit 2
WYNIKI="${1:-${TMPDIR:-/tmp}/too-skany}"
mkdir -p "$WYNIKI"
WYJATKI="tests/security/sec11-exceptions.txt"
REGULY="${SEMGREP_REGULY:-/danaco-nexus/danaco-programs/bezpieczenstwo/semgrep/reguly}"
PY="${PYTHON:-$(command -v python3)}"
STATUS=0
WYMAGAJ="${SEC11_WYMAGAJ:-0}"
pomin() {
  if [ "$WYMAGAJ" = 1 ]; then
    printf '   [BŁĄD] brak narzędzia (SEC11_WYMAGAJ=1): %s\n' "$1"
    STATUS=1
  else
    printf '   [POMINIĘTO] %s\n' "$1"
  fi
}
awaria() { printf '   [BŁĄD] %s\n' "$1"; STATUS=1; }
wyjatki() { [ -f "$WYJATKI" ] && grep -vE '^[[:space:]]*(#|$)' "$WYJATKI" | sed 's/[[:space:]]*#.*//' || true; }

printf '== osv-scanner\n'
if command -v osv-scanner > /dev/null 2>&1; then
  osv-scanner scan source -r . --allow-no-lockfiles --format json --output-file "$WYNIKI/osv.json" > /dev/null 2>&1
  KOD=$?
  if [ -s "$WYNIKI/osv.json" ]; then
    "$PY" - "$WYNIKI/osv.json" "$(wyjatki | paste -sd,)" << 'KONIEC' || STATUS=1
import json, sys
dane = json.load(open(sys.argv[1]))
wyjatki = {w for w in sys.argv[2].split(",") if w}
krytyczne, grupy = [], 0
for wynik in dane.get("results", []):
    for pakiet in wynik.get("packages", []):
        for grupa in pakiet.get("groups", []):
            grupy += 1
            try:
                waga = float(grupa.get("max_severity") or 0)
            except ValueError:
                waga = 0.0
            if waga >= 9.0 and not (set(grupa.get("ids", [])) & wyjatki):
                krytyczne.append(f'{pakiet["package"]["name"]} {pakiet["package"]["version"]} {grupa["ids"][0]} CVSS={waga}')
print(f"   grup podatności: {grupy}, krytycznych bez wyjątku: {len(krytyczne)}")
for wiersz in krytyczne:
    print("   [KRYTYCZNA]", wiersz)
sys.exit(1 if krytyczne else 0)
KONIEC
  else
    awaria "osv-scanner: brak pliku wyniku (kod $KOD)"
  fi
else
  pomin "osv-scanner niedostępny"
fi

printf '== osv-scanner: zależności Pythona z interpretera testowego\n'
if command -v osv-scanner > /dev/null 2>&1 && command -v uv > /dev/null 2>&1 && [ -n "$PY" ]; then
  "$PY" - "$WYNIKI/zaleznosci-python.txt" << 'KONIEC' || awaria "nie udało się wypisać zależności Pythona (uv pip freeze)"
import subprocess, sys
wyjscie = subprocess.run(["uv", "pip", "freeze", "--python", sys.executable], capture_output=True, text=True).stdout
wiersze = [w for w in wyjscie.splitlines() if "==" in w and not w.startswith("-e")]
open(sys.argv[1], "w", encoding="utf-8").write("\n".join(wiersze) + "\n")
print(f"   pakietów w środowisku: {len(wiersze)}")
KONIEC
  if [ -s "$WYNIKI/zaleznosci-python.txt" ]; then
    osv-scanner scan source -L "requirements.txt:$WYNIKI/zaleznosci-python.txt" --format json --output-file "$WYNIKI/osv-python.json" > /dev/null 2>&1
    KOD=$?
    "$PY" - "$WYNIKI/osv-python.json" "$(wyjatki | paste -sd,)" << 'KONIEC' || STATUS=1
import json, sys
try:
    dane = json.load(open(sys.argv[1]))
except (OSError, ValueError):
    print("   [BŁĄD] osv-scanner: brak wyniku dla zależności Pythona")
    sys.exit(1)
wyjatki = {w for w in sys.argv[2].split(",") if w}
krytyczne, grupy = [], 0
for wynik in dane.get("results", []):
    for pakiet in wynik.get("packages", []):
        for grupa in pakiet.get("groups", []):
            grupy += 1
            waga = float(grupa.get("max_severity") or 0)
            if waga >= 9.0 and not (set(grupa.get("ids", [])) & wyjatki):
                krytyczne.append(f'{pakiet["package"]["name"]} {pakiet["package"]["version"]} {grupa["ids"][0]} CVSS={waga}')
print(f"   grup podatności: {grupy}, krytycznych bez wyjątku: {len(krytyczne)}")
for wiersz in krytyczne:
    print("   [KRYTYCZNA]", wiersz)
sys.exit(1 if krytyczne else 0)
KONIEC
  fi
else
  pomin "osv-scanner albo uv niedostępny — zależności Pythona"
fi

printf '== trivy fs\n'
if command -v trivy > /dev/null 2>&1; then
  wyjatki > "$WYNIKI/trivyignore.txt"
  trivy fs -q --scanners vuln,secret --severity CRITICAL --ignore-unfixed --skip-dirs node_modules,target,.venv \
    --ignorefile "$WYNIKI/trivyignore.txt" -f json --output "$WYNIKI/trivy.json" . > /dev/null 2>&1
  if [ -s "$WYNIKI/trivy.json" ]; then
    "$PY" - "$WYNIKI/trivy.json" "$(wyjatki | paste -sd,)" << 'KONIEC' || STATUS=1
import json, sys
dane = json.load(open(sys.argv[1]))
wyjatki = {w for w in sys.argv[2].split(",") if w}
krytyczne = []
for wynik in dane.get("Results", []):
    for v in wynik.get("Vulnerabilities") or []:
        if v.get("VulnerabilityID") not in wyjatki:
            krytyczne.append(f'{wynik.get("Target")}: {v.get("PkgName")} {v.get("VulnerabilityID")}')
    for s in wynik.get("Secrets") or []:
        krytyczne.append(f'{wynik.get("Target")}:{s.get("StartLine")} sekret {s.get("RuleID")}')
print(f"   krytycznych (CRITICAL, z poprawką) i sekretów: {len(krytyczne)}")
for wiersz in krytyczne:
    print("   [KRYTYCZNA]", wiersz)
sys.exit(1 if krytyczne else 0)
KONIEC
  else
    awaria "trivy: brak pliku wyniku"
  fi
else
  pomin "trivy niedostępny"
fi

printf '== semgrep\n'
if command -v semgrep > /dev/null 2>&1 && [ -d "$REGULY" ]; then
  CFG=()
  for zestaw in python/lang/security python/flask generic/secrets javascript/lang javascript/express; do
    [ -e "$REGULY/$zestaw" ] && CFG+=(--config "$REGULY/$zestaw")
  done
  if [ "${#CFG[@]}" -gt 0 ]; then
    semgrep scan --metrics off --no-git-ignore --jobs 4 -q "${CFG[@]}" --severity ERROR --json -o "$WYNIKI/semgrep.json" \
      services apps packages tools contracts > /dev/null 2>&1
    "$PY" - "$WYNIKI/semgrep.json" "$(wyjatki | paste -sd,)" << 'KONIEC' || STATUS=1
import json, sys
try:
    wyniki = json.load(open(sys.argv[1])).get("results", [])
except (OSError, ValueError):
    print("   [BŁĄD] semgrep: brak wyniku")
    sys.exit(1)
wyjatki = {w for w in sys.argv[2].split(",") if w}
wyniki = [w for w in wyniki if f'semgrep:{w["check_id"].split(".")[-1]}:{w["path"]}' not in wyjatki]
print(f"   trafień wagi ERROR (po wyjątkach): {len(wyniki)}")
for w in wyniki:
    print(f'   [ERROR] {w["path"]}:{w["start"]["line"]} {w["check_id"].split(".")[-1]}')
sys.exit(1 if wyniki else 0)
KONIEC
  else
    pomin "brak zestawów reguł semgrep w $REGULY"
  fi
else
  pomin "semgrep albo reguły niedostępne"
fi

printf '== gitleaks (historia)\n'
if command -v gitleaks > /dev/null 2>&1; then
  if gitleaks git . --no-banner --redact -f json -r "$WYNIKI/gitleaks.json" > /dev/null 2>&1; then
    printf '   0 trafień\n'
  elif [ -s "$WYNIKI/gitleaks.json" ] && ! grep -qx 'null\|\[\]' "$WYNIKI/gitleaks.json"; then
    printf '   [SEKRETY] trafienia w historii — szczegóły (zredagowane): %s\n' "$WYNIKI/gitleaks.json"
    STATUS=1
  else
    awaria "gitleaks zakończył się błędem bez raportu trafień (awaria skanera)"
  fi
else
  pomin "gitleaks niedostępny"
fi

[ "$STATUS" -eq 0 ] && printf 'skany zależności i kodu: OK\n' || printf 'skany zależności i kodu: BŁĄD (krytyczne bez wyjątku, sekrety, awaria skanera albo brak wymaganego narzędzia)\n'
exit "$STATUS"
