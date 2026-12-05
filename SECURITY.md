<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           SECURITY.md -->
<!-- Responsibility:   Documents SECURITY.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Zasady bezpieczeństwa

## Zgłaszanie podatności
Podejrzenie podatności zgłasza się e-mailem na support@danaco-group.pl z tematem zaczynającym się od
`[security] danaco-too`, nie w publicznym zgłoszeniu, pull requeście ani dyskusji.

Zgłoszenie zawiera, w miarę możliwości:
- wersję, commit albo plik wydania, którego dotyczy;
- platformę (Android, Windows, przeglądarka, serwer);
- opis problemu i jego skutków;
- kroki odtworzenia albo dowód koncepcji;
- znane sposoby ograniczenia skutków.

## Zakres
- rdzeń API/WebSocket i worker (`services/`), baza i migracje (`databases/`);
- klienci: Android, Windows, rozszerzenie przeglądarki i klient webowy (`apps/`);
- wydania i instalatory publikowane na https://too.danaco-group.pl/releases/ (podpisy minisign);
- konfiguracja ciągłej integracji tego repozytorium.

## Obsługa zgłoszenia
Potwierdzenie odbioru w ciągu 3 dni roboczych. Poprawka trafia do nowego wydania przez staging
(https://test-too.danaco-group.pl) i produkcję; zgłaszający dostaje informację o wydaniu z poprawką.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
