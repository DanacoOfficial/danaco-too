# ADR-10 — Relacja do `danaco-eadmin-core`

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Rdzeń Pilota ma jedną globalną sesję wspólną dla klientów, profil tylko do odczytu, własny kodek WebSocket, tokeny w pliku i konto `danaco-pilot`. Too wymaga sesji na rozmowę, kluczy per urządzenie, bazy, głosu i polityki autonomii.

## Decyzja

Too powstaje obok, jako nowy projekt i konto; z `eadmin-core` przejmuje się rozwiązania (role operator/obserwator, atomowy zapis pamięci, dziennik bez sekretów, harmonogram wyłączony domyślnie, `--resume` po restarcie), nie kod. Jednorazowy import notatek `pamiec-eadmin` do pamięci Too po akceptacji Danaco Official. Lynx i Mail pozostają na `eadmin-core` do osobnej decyzji; mTLS Pilota nie jest przenoszony.

## Skutki

- Dwa rdzenie przez okres przejściowy, rozłączne konta, bazy i porty (8790 Pilota, 18481 Too).
- `eadmin-mobile` nie jest rozwijany.
