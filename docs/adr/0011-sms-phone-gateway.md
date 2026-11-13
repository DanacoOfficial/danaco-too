# SMS: telefon jako jedyna bramka

Status: przyjęta (rekomendacja planu architektury `PC1-architektura.md` §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Na serwerach nie ma bramki SMS ani poświadczeń SMS.

## Decyzja

Aplikacja Android odbiera i wysyła SMS (`SMS_RECEIVED`, `SmsManager`); serwer wyłącznie klasyfikuje treść, projektuje odpowiedź i zleca wysyłkę poleceniem `sms.send` do urządzenia z rolą `sms_gateway` (jedno urządzenie naraz). Kody jednorazowe i hasła rozpoznawane są na telefonie przed wysłaniem: na serwer trafia tylko zdarzenie „otrzymano kod” bez treści i nadawcy. Polecenie `sms.send` czeka w `outbox` do końca ważności (domyślnie 15 min), potem stan `expired` i powiadomienie.

## Skutki

- Identyfikator nadawcy SMS nie jest uwierzytelnieniem.
- Brak bramki zapasowej w pierwszej wersji; rozeznanie dostawcy SMS dopiero, gdy telefon bywa niedostępny.
- Indeks unikalny w schemacie bazy pilnuje jednej aktywnej bramki.
