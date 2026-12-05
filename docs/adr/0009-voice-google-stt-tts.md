<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0009-voice-google-stt-tts.md -->
<!-- Responsibility:   Documents 0009-voice-google-stt-tts.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-9 — Głos: STT/TTS Google Cloud przez rdzeń

Status: obowiązująca; konto i projekt Google Cloud do decyzji. Podpisano: Danaco Official.

## Kontekst

Rozmowa głosowa z celem mediany ≤ 1,9 s do pierwszego dźwięku. Klucze usług nie mogą trafić na urządzenia.

## Decyzja

Klient wysyła audio do rdzenia, rdzeń przekazuje je do usługi mowy Google i odbiera syntezę. Klucz usługi mowy tylko na serwerze (`/etc/danaco/secrets/danaco-too/`). STT: strumień gRPC z wynikami częściowymi; TTS: jedno zapytanie na zdanie. Przerwanie (barge-in): VAD klienta, następnie `voice.interrupt`, następnie rdzeń zamyka żądania modelu i TTS. Słowo aktywujące wyłącznie lokalnie. Zapas lokalny: syntezator i rozpoznawanie systemowe.

## Skutki

- Dane mowy trafiają do dostawcy usługi — wymagana zgoda w ustawieniach prywatności.
- Wyjście serwera na usługę mowy (443, gRPC) i koszt wymagają pomiaru.
- Głosy wybiera Danaco Official po odsłuchu.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
