<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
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

Kontrola PR (`.github/workflows/pr-checks.yml`) powtarza te kontrole, sprawdza zależności i buduje każdy element wydania.

## Wydania
Kod trafia na serwer wyłącznie wydaniem z commita wypchniętego na GitHub (`deploy/README.md`):
`danaco-release build`, następnie `preview` (staging), następnie `promote` (produkcja). Zmiany wprost w katalogach
`releases/` i `environments/` projektu nie są dozwolone.

## Zmiany w historii
Każda zmiana widoczna dla użytkowników trafia do `CHANGELOG.md` w sekcji `Niewydane`.
