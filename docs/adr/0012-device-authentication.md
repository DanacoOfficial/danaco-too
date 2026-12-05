<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0012-device-authentication.md -->
<!-- Responsibility:   Documents 0012-device-authentication.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-12 — Uwierzytelnienie urządzeń

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Opcje: mTLS (wzór Pilota) albo podpisane żądania z krótkim tokenem. Rozszerzenie przeglądarki nie obsługuje wygodnie certyfikatu klienta; mTLS wymaga zarządzania urzędem certyfikacji.

## Decyzja

Podpisane żądania. (1) Rejestracja kodem jednorazowym: 10 znaków, ważny 10 minut, jednorazowy, zapisany jako skrót; urządzenie tworzy parę kluczy w sprzęcie i wysyła kod, klucz publiczny i atestację. (2) Każde żądanie niesie `device_id`, znacznik czasu, jednorazowy `nonce` i podpis nad (metoda, ścieżka, skrót treści, czas); gniazdo WebSocket uwierzytelnia się wyzwaniem podpisanym przy otwarciu i ponawia co 15 min. (3) Rejestr `devices` (typ, nazwa, klucz publiczny, poziom, rola, `created_at`, `last_seen`, `revoked_at`). (4) Poziomy: `full` (telefon, komputer), `browser` (rozszerzenie). (5) Odwołanie z panelu.

## Skutki

- Algorytmy: ES256 (Keystore/StrongBox, TPM), RS256 jako zapas Windows Hello do weryfikacji.
- Urządzenie nigdy nie otrzymuje sekretów API.
- Typy rejestracji (`DeviceRegistration`, `DeviceRegistered`) i kody błędów są w kontrakcie 0.1.0; schemat: tabele `devices` i `pairing_codes`.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
