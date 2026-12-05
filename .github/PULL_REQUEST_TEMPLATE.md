<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           .github/PULL_REQUEST_TEMPLATE.md -->
<!-- Responsibility:   Documents PULL_REQUEST_TEMPLATE.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
## Zmiana

<!-- Opis zmiany: co i dlaczego zostało zmienione, w jednym akapicie. -->

## Zakres

- [ ] kod (`apps/`, `services/`, `packages/`)
- [ ] kontrakt (`contracts/`) i pliki generowane
- [ ] migracje bazy (`databases/`)
- [ ] przepis wydań (`deploy/`)
- [ ] dokumentacja (`docs/`, `README.md`, `CHANGELOG.md`)

## Wynik kontroli

- [ ] `bash tools/ladder.sh fast` — zielony
- [ ] `bash tools/ladder.sh full` — zielony albo kroki wymagające infrastruktury opisane poniżej
- [ ] gitleaks bez trafień
- [ ] wpis w `CHANGELOG.md` w sekcji `Niewydane` dla zmiany widocznej dla użytkowników

<!-- Kroki wymagające urządzeń albo infrastruktury i ich wynik: -->

## Migracje bazy

<!-- Migracja jest zgodna ze starą i nową wersją kodu. Migracja nieodwracalna wymaga procedury w docs/runbooks/ i decyzji Danaco Official. -->

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
