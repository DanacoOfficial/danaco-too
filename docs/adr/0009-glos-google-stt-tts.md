# ADR-9 — Głos: STT/TTS Google Cloud przez rdzeń

Status: przyjęta; konto i projekt Google Cloud do decyzji (PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Rozmowa głosowa z celem mediany ≤ 1,9 s do pierwszego dźwięku. Klucze usług nie mogą trafić na urządzenia.

## Decyzja

Klient wysyła audio do rdzenia, rdzeń przekazuje je do usługi mowy Google i odbiera syntezę. Klucz usługi mowy tylko na serwerze (`/etc/danaco/secrets/danaco-too/`). STT: strumień gRPC z wynikami częściowymi; TTS: jedno zapytanie na zdanie. Przerwanie (barge-in): VAD klienta → `voice.interrupt` → rdzeń zamyka żądania modelu i TTS. Słowo aktywujące wyłącznie lokalnie. Zapas lokalny: syntezator i rozpoznawanie systemowe.

## Skutki

- Dane mowy trafiają do dostawcy usługi — wymagana zgoda w ustawieniach prywatności.
- Wyjście serwera na usługę mowy (443, gRPC) i koszt wymagają pomiaru.
- Głosy wybiera Danaco Official po odsłuchu.
