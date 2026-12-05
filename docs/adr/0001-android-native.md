<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0001-android-native.md -->
<!-- Responsibility:   Documents 0001-android-native.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-1 — Android: natywnie (Kotlin + Jetpack Compose)

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Aplikacja musi działać w tle i na poziomie systemu: odbiór powiadomień, SMS, połączenia, nakładka, usługa dostępności, usługa pierwszoplanowa, słowo aktywujące, klucze sprzętowe. Opcje: A — natywnie Kotlin + Compose; B — Capacitor 8 (WebView) z modułami Kotlin; C — Flutter.

## Decyzja

Natywnie (A): cała logika systemowa i interfejs w jednym zestawie narzędzi; WebView tylko tam, gdzie treść jest HTML (nie przewiduje się). minSdk 34, targetSdk 36 (compileSdk 36). Zestaw: AGP 9.1.0, Kotlin 2.4.0 z wtyczką Compose, BOM Compose 2026.09.00 (zgodność Gradle 9.8.0 z AGP do sprawdzenia pierwszą budową próbną).

## Skutki

- Brak współdzielenia komponentów interfejsu z Windows i rozszerzeniem; współdzielone są kontrakt (decyzja „Kontrakt: jedno źródło”), tokeny wyglądu i klient protokołu (pakiet Kotlin).
- Compose w nakładce wymaga własnych właścicieli cyklu życia (`ComposeView` w `WindowManager`).
- Dwa języki interfejsu (Compose, TypeScript).
- Wymagania systemowe (powiadomienia, SMS, połączenia, nakładka, mikrofon w tle, Keystore/StrongBox) wymagają odpowiednich uprawnień i mechanizmów systemu Android; wybór biblioteki słowa aktywującego rozstrzyga pomiar na telefonie.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
