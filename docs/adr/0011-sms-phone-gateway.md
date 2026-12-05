<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0011-sms-phone-gateway.md -->
<!-- Responsibility:   Documents 0011-sms-phone-gateway.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-11 — SMS: telefon jako jedyna bramka

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Na serwerach nie ma bramki SMS ani poświadczeń SMS.

## Decyzja

Aplikacja Android odbiera i wysyła SMS (`SMS_RECEIVED`, `SmsManager`); serwer wyłącznie klasyfikuje treść, projektuje odpowiedź i zleca wysyłkę poleceniem `sms.send` do urządzenia z rolą `sms_gateway` (jedno urządzenie naraz). Kody jednorazowe i hasła rozpoznawane są na telefonie przed wysłaniem: na serwer trafia tylko zdarzenie „otrzymano kod” bez treści i nadawcy. Polecenie `sms.send` czeka w `outbox` do końca ważności (domyślnie 15 min), potem stan `expired` i powiadomienie.

## Skutki

- Identyfikator nadawcy SMS nie jest uwierzytelnieniem.
- Brak bramki zapasowej w pierwszej wersji; rozeznanie dostawcy SMS dopiero, gdy telefon bywa niedostępny.
- Indeks unikalny w schemacie bazy pilnuje jednej aktywnej bramki.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
