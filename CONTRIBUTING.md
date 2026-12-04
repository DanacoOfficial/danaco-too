<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Zasady pracy w repozytorium

## Gałęzie i zmiany
- `main` jest gałęzią chronioną; zmiany trafiają przez pull request i kolejkę scaleń.
- Gałąź robocza powstaje jako drzewo robocze w `/danaco-nexus/danaco-projects/danaco-too/worktrees/<gałąź>`.
- Komunikaty commitów według Conventional Commits: `<typ>(<zakres>): <opis>` (typy `feat`, `fix`, `docs`,
  `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`).
- Hooki: `git config core.hooksPath .githooks` (kontrola sekretów przy każdej rewizji).

## Kontrole przed pull requestem
```sh
bash tools/ladder.sh fast        # testy szybkie
bash tools/secret-scan.sh        # sekrety
```

## Wydania
Kod trafia na serwer wyłącznie wydaniem z commita wypchniętego na GitHub (`deploy/README.md`):
`danaco-release build` → `preview` (staging) → `promote` (produkcja). Zmiany wprost w katalogach
`releases/` i `environments/` projektu nie są dozwolone.

## Zmiany w historii
Każda zmiana widoczna dla użytkowników trafia do `CHANGELOG.md` w sekcji `Niewydane`.
