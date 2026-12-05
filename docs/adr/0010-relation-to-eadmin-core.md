<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0010-relation-to-eadmin-core.md -->
<!-- Responsibility:   Documents 0010-relation-to-eadmin-core.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-10 — Relacja do `danaco-eadmin-core`

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Rdzeń Pilota ma jedną globalną sesję wspólną dla klientów, profil tylko do odczytu, własny kodek WebSocket, tokeny w pliku i konto `danaco-pilot`. Too wymaga sesji na rozmowę, kluczy per urządzenie, bazy, głosu i polityki autonomii.

## Decyzja

Too powstaje obok, jako nowy projekt i konto; z `eadmin-core` przejmuje się rozwiązania (role operator/obserwator, atomowy zapis pamięci, dziennik bez sekretów, harmonogram wyłączony domyślnie, `--resume` po restarcie), nie kod. Jednorazowy import notatek `memory-eadmin` do pamięci Too po akceptacji Danaco Official. Lynx i Mail pozostają na `eadmin-core` do osobnej decyzji; mTLS Pilota nie jest przenoszony.

## Skutki

- Dwa rdzenie przez okres przejściowy, rozłączne konta, bazy i porty (8790 Pilota, 18481 Too).
- `eadmin-mobile` nie jest rozwijany.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
