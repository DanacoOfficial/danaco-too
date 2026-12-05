#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/scans.sh
# Responsibility:   Implements scans.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# SEC11: skany zależności i kodu (osv-scanner, trivy fs, semgrep) + gitleaks na repozytorium.
#   tests/security/scans.sh [results_directory]
# Bramka: 0 krytycznych (CVSS ≥ 9,0 / CRITICAL) bez uzasadnienia w tests/security/sec11-exceptions.txt (jeden identyfikator w wierszu,
# komentarz po „#” z uzasadnieniem i terminem). Programy z katalogu danaco-programs na nexusie; brakujący program = krok POMINIĘTY.
# Raporty (bez wartości sekretów) trafiają do katalogu resultów; kod wyjścia ≠ 0 przy krytycznych, trafieniach sekretów
# albo awarii skanera (brak pliku wyniku, błąd odczytu raportu) — failure nie może wyglądać jak zielony result.
# DANACO_TOO_SCANS_REQUIRED=1 (ustawia ladder release): brak narzędzia też jest błędem, a nie pominięciem.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT" || exit 2
. "$ROOT/tools/config.sh" || exit 2
RESULTS="${1:-${TMPDIR:-/tmp}/too-scans}"
mkdir -p "$RESULTS"
EXCEPTIONS="tests/security/sec11-exceptions.txt"
RULES="$DANACO_TOO_SEMGREP_RULES"
PY="${PYTHON:-$(command -v python3)}"
STATUS=0
REQUIRE="$DANACO_TOO_SCANS_REQUIRED"
skip() {
  if [ "$REQUIRE" = 1 ]; then
    printf '   [BŁĄD] brak narzędzia (DANACO_TOO_SCANS_REQUIRED=1): %s\n' "$1"
    STATUS=1
  else
    printf '   [POMINIĘTO] %s\n' "$1"
  fi
}
failure() { printf '   [BŁĄD] %s\n' "$1"; STATUS=1; }
exceptions() { [ -f "$EXCEPTIONS" ] && grep -vE '^[[:space:]]*(#|$)' "$EXCEPTIONS" | sed 's/[[:space:]]*#.*//' || true; }

printf '== osv-scanner\n'
if command -v osv-scanner > /dev/null 2>&1; then
  osv-scanner scan source -r . --allow-no-lockfiles --format json --output-file "$RESULTS/osv.json" > /dev/null 2>&1
  CODE=$?
  if [ -s "$RESULTS/osv.json" ]; then
    "$PY" - "$RESULTS/osv.json" "$(exceptions | paste -sd,)" << 'END' || STATUS=1
import json, sys
data = json.load(open(sys.argv[1]))
exceptions = {w for w in sys.argv[2].split(",") if w}
critical, groups = [], 0
for result in data.get("results", []):
    for package in result.get("packages", []):
        for group in package.get("groups", []):
            groups += 1
            try:
                severity = float(group.get("max_severity") or 0)
            except ValueError:
                severity = 0.0
            if severity >= 9.0 and not (set(group.get("ids", [])) & exceptions):
                critical.append(f'{package["package"]["name"]} {package["package"]["version"]} {group["ids"][0]} CVSS={severity}')
print(f"   grup podatności: {groups}, krytycznych bez wyjątku: {len(critical)}")
for line in critical:
    print("   [KRYTYCZNA]", line)
sys.exit(1 if critical else 0)
END
  else
    failure "osv-scanner: brak pliku wyniku (kod $CODE)"
  fi
else
  skip "osv-scanner niedostępny"
fi

printf '== osv-scanner: zależności Pythona z interpretera testowego\n'
if command -v osv-scanner > /dev/null 2>&1 && command -v uv > /dev/null 2>&1 && [ -n "$PY" ]; then
  "$PY" - "$RESULTS/dependencies-python.txt" << 'END' || failure "nie udało się wypisać zależności Pythona (uv pip freeze)"
import subprocess, sys
output = subprocess.run(["uv", "pip", "freeze", "--python", sys.executable], capture_output=True, text=True).stdout
lines = [w for w in output.splitlines() if "==" in w and not w.startswith("-e")]
open(sys.argv[1], "w", encoding="utf-8").write("\n".join(lines) + "\n")
print(f"   packageów w środowisku: {len(lines)}")
END
  if [ -s "$RESULTS/dependencies-python.txt" ]; then
    osv-scanner scan source -L "requirements.txt:$RESULTS/dependencies-python.txt" --format json --output-file "$RESULTS/osv-python.json" > /dev/null 2>&1
    CODE=$?
    "$PY" - "$RESULTS/osv-python.json" "$(exceptions | paste -sd,)" << 'END' || STATUS=1
import json, sys
try:
    data = json.load(open(sys.argv[1]))
except (OSError, ValueError):
    print("   [BŁĄD] osv-scanner: brak wyniku dla zależności Pythona")
    sys.exit(1)
exceptions = {w for w in sys.argv[2].split(",") if w}
critical, groups = [], 0
for result in data.get("results", []):
    for package in result.get("packages", []):
        for group in package.get("groups", []):
            groups += 1
            severity = float(group.get("max_severity") or 0)
            if severity >= 9.0 and not (set(group.get("ids", [])) & exceptions):
                critical.append(f'{package["package"]["name"]} {package["package"]["version"]} {group["ids"][0]} CVSS={severity}')
print(f"   grup podatności: {groups}, krytycznych bez wyjątku: {len(critical)}")
for line in critical:
    print("   [KRYTYCZNA]", line)
sys.exit(1 if critical else 0)
END
  fi
else
  skip "osv-scanner albo uv niedostępny — zależności Pythona"
fi

printf '== trivy fs\n'
if command -v trivy > /dev/null 2>&1; then
  exceptions > "$RESULTS/trivyignore.txt"
  trivy fs -q --scanners vuln,secret --severity CRITICAL --ignore-unfixed --skip-dirs node_modules,target,.venv \
    --ignorefile "$RESULTS/trivyignore.txt" -f json --output "$RESULTS/trivy.json" . > /dev/null 2>&1
  if [ -s "$RESULTS/trivy.json" ]; then
    "$PY" - "$RESULTS/trivy.json" "$(exceptions | paste -sd,)" << 'END' || STATUS=1
import json, sys
data = json.load(open(sys.argv[1]))
exceptions = {w for w in sys.argv[2].split(",") if w}
critical = []
for result in data.get("Results", []):
    for v in result.get("Vulnerabilities") or []:
        if v.get("VulnerabilityID") not in exceptions:
            critical.append(f'{result.get("Target")}: {v.get("PkgName")} {v.get("VulnerabilityID")}')
    for s in result.get("Secrets") or []:
        critical.append(f'{result.get("Target")}:{s.get("StartLine")} sekret {s.get("RuleID")}')
print(f"   krytycznych (CRITICAL, z poprawką) i sekretów: {len(critical)}")
for line in critical:
    print("   [KRYTYCZNA]", line)
sys.exit(1 if critical else 0)
END
  else
    failure "trivy: brak pliku wyniku"
  fi
else
  skip "trivy niedostępny"
fi

printf '== semgrep\n'
if command -v semgrep > /dev/null 2>&1 && [ -d "$RULES" ]; then
  CFG=()
  for suite in python/lang/security python/flask generic/secrets javascript/lang javascript/express; do
    [ -e "$RULES/$suite" ] && CFG+=(--config "$RULES/$suite")
  done
  if [ "${#CFG[@]}" -gt 0 ]; then
    semgrep scan --metrics off --no-git-ignore --jobs 4 -q "${CFG[@]}" --severity ERROR --json -o "$RESULTS/semgrep.json" \
      services apps packages tools contracts > /dev/null 2>&1
    "$PY" - "$RESULTS/semgrep.json" "$(exceptions | paste -sd,)" << 'END' || STATUS=1
import json, sys
try:
    results = json.load(open(sys.argv[1])).get("results", [])
except (OSError, ValueError):
    print("   [BŁĄD] semgrep: brak wyniku")
    sys.exit(1)
exceptions = {w for w in sys.argv[2].split(",") if w}
results = [w for w in results if f'semgrep:{w["check_id"].split(".")[-1]}:{w["path"]}' not in exceptions]
print(f"   trafień wagi ERROR (po wyjątkach): {len(results)}")
for w in results:
    print(f'   [ERROR] {w["path"]}:{w["start"]["line"]} {w["check_id"].split(".")[-1]}')
sys.exit(1 if results else 0)
END
  else
    skip "brak zestawów reguł semgrep w $RULES"
  fi
else
  skip "semgrep albo reguły niedostępne"
fi

printf '== gitleaks (historia)\n'
if command -v gitleaks > /dev/null 2>&1; then
  if gitleaks git . --no-banner --redact -f json -r "$RESULTS/gitleaks.json" > /dev/null 2>&1; then
    printf '   0 trafień\n'
  elif [ -s "$RESULTS/gitleaks.json" ] && ! grep -qx 'null\|\[\]' "$RESULTS/gitleaks.json"; then
    printf '   [SEKRETY] trafienia w historii — szczegóły (zredagowane): %s\n' "$RESULTS/gitleaks.json"
    STATUS=1
  else
    failure "gitleaks zakończył się błędem bez raportu trafień (failure skanera)"
  fi
else
  skip "gitleaks niedostępny"
fi

[ "$STATUS" -eq 0 ] && printf 'skany zależności i kodu: OK\n' || printf 'skany zależności i kodu: BŁĄD (critical bez wyjątku, sekrety, failure skanera albo brak wymaganego narzędzia)\n'
exit "$STATUS"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
