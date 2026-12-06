<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           CONTRIBUTING.md -->
<!-- Responsibility:   Documents CONTRIBUTING.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Zasady pracy w repozytorium

## Gałęzie i zmiany
- `main` jest gałęzią chronioną; zmiany trafiają przez pull request i kolejkę scaleń.
- Gałąź robocza powstaje jako drzewo robocze w `/danaco-nexus/danaco-projects/danaco-too/worktrees/<gałąź>`.
- Komunikaty commitów według Conventional Commits: `<kind>(<scope>): <description>` (typy `feat`, `fix`, `docs`,
  `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`).
- Nazwa gałęzi: `<kind>/<description>`, typ jak w commitach.
- Po scaleniu gałąź i drzewo robocze są usuwane; na GitHubie zostaje `main` i gałęzie otwartych PR.
- Hooki: `git config core.hooksPath .githooks`. Hak `pre-commit` sprawdza białe znaki, wykonuje analizę statyczną
  (ruff, shellcheck) i gitleaks; hak `pre-push` uruchamia gitleaks i `tools/ladder.sh fast`.
- Scalanie wyłącznie przez kolejkę scalania: `gh pr merge <number> --merge`.

## Kontrole przed pull requestem
```sh
bash tools/ladder.sh fast        # testy szybkie
bash tools/ladder.sh full        # testy integracyjne z mock modelu i rdzenia
bash tools/secret-scan.sh        # wzorce sekretów
gitleaks git --redact --no-banner .
```

Kontrole uruchamiają hooki lokalne (`.githooks`, aktywacja: `git config core.hooksPath .githooks`): `pre-commit` sprawdza zindeksowane zmiany
(białe znaki, ruff, shellcheck, gitleaks, `python3 -I tools/standard/check-project-standard.py --staged`), `pre-push` uruchamia gitleaks na nowych
commitach, `python3 -I tools/standard/check-project-standard.py --full` i `bash tools/ladder.sh fast`. Workflow GitHub Actions i skanowanie kodu CodeQL są wyłączone.
Na GitHub działa wyłącznie konfiguracja bezpieczeństwa organizacji „Danaco — repozytoria publiczne”: graf zależności,
alerty i aktualizacje zabezpieczeń Dependabot, skanowanie sekretów z blokadą wypychania (push protection) i prywatne
zgłaszanie podatności.

## Wydania
Kod trafia na serwer wyłącznie wydaniem z commita wypchniętego na GitHub (`deploy/README.md`):
`danaco-release build`, następnie `preview` (staging), następnie `promote` (produkcja). Zmiany wprost w katalogach
`releases/` i `environments/` projektu nie są dozwolone.

## Zmiany w historii
Każda zmiana widoczna dla użytkowników trafia do `CHANGELOG.md` w sekcji `Niewydane`.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
