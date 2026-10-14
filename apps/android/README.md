# apps/android

Klient Android Danaco Too (Kotlin + Jetpack Compose; minSdk 34, targetSdk 36, compileSdk 36; ADR-1). Gradle (Kotlin DSL), `includeBuild("../../packages/kotlin")`. Budowa wyłącznie na nexusie.

## Klient prawdziwego rdzenia (gałąź android-1)

Aplikacja łączy się z działającym rdzeniem `https://too.danaco-group.pl` tym samym protokołem co klient web (`apps/web/src/core`):

| Obszar | Pakiet / plik | Działanie |
|---|---|---|
| Logowanie (parowanie) | `core/DeviceIdentity.kt`, `ui/too/PairingScreen.kt` | klucz Ed25519 (BouncyCastle; ziarno szyfrowane AES-GCM z Android Keystore), kod jednorazowy z `python -m danaco_too.admin pair`, `POST /api/urzadzenia/rejestracja` (`deviceType: android`, poziom `full`) |
| Podpisy | `core/Signing.kt`, `core/CoreApi.kt` | nagłówki `X-Too-*` (DANACO-TOO-V1), wyzwanie WS (DANACO-TOO-WS-V1), potwierdzenie krytyczne (DANACO-TOO-CONFIRM-V1, kanoniczny JSON jak w rdzeniu) |
| Kanał zdarzeń | `core/EventChannel.kt` | WebSocket `/ws` (auth.challenge → auth.response, `lastEventId`), a gdy gniazdo nie dojdzie do gotowości — SSE `GET /api/zdarzenia` na 60 s; ponowienia 1–30 s, brak aktywności 35 s zrywa połączenie |
| Rozmowa | `core/Conversation.kt`, `core/TooSession.kt`, `ui/too/ConversationScreen.kt` | `POST /api/rozmowy`, `…/wiadomosci`, strumień `chat.chunk`/`chat.end`, kolejka wysyłki i „Ponów”, historia z rdzenia, ostatnia rozmowa po restarcie |
| Dzień | `ui/too/DayScreen.kt` | `/api/kontekst`, `/api/koszt`, `/api/zlecenia`, `/api/stan`: zdanie podsumowania, kafle, najbliższe wydarzenia, agenci, pilne wiadomości |
| Pamięć | `ui/too/MemoryScreen.kt` | przegląd, szukanie po znaczeniu, rodzaje, dodanie, poprawka, usunięcie z „Cofnij” (30 s, `/api/audyt/{id}/cofnij`) |
| Dostępy | `ui/too/AccessScreen.kt` | sejf: lista wg rodzaju, formularz wg rodzaju, potwierdzenie (BiometricPrompt → `biometric`; bez blokady ekranu — zgoda w oknie → `device_password`), „Sprawdź”, „Odwołaj” |
| Powiadomienia | `notify/CoreNotifier.kt` | kanał „Odpowiedzi Too” (odpowiedź, gdy aplikacja nie jest na ekranie), „Z rdzenia” (`notify.created`) |
| Widżet | `widget/TooWidget.kt`, `res/layout/widget_too.xml` | stan połączenia, decyzje/agenci/zadania, ostatnia odpowiedź, „Napisz do Too” |
| Wygląd | `ui/theme/TooTokens.kt` | **jedyny plik tokenów** (kolory, skala tekstu, promienie) przepisany z `apps/web/src/styles/too.css`; po scaleniu `web-client-3` podmienić wartości w tym pliku. Motyw domyślnie ciemny jak w web |

Funkcje telefonu z części C2 (tryb samochodowy, SMS, połączenia, dziennik) są pod „Więcej” i nadal działają na atrapie rdzenia — rdzeń nie ma jeszcze ich zdarzeń (zgłoszenia zmian kontraktu 7–10).

Wdrożenie: produkcyjny Caddy nie przekazuje `/ws` do rdzenia (zwraca stronę SPA), więc aplikacja pracuje na zapasie SSE do czasu dodania bloku `handle /ws*` w `danaco-config`.

## Stan (faza C2, część pierwsza)

| Obszar | Pakiet / plik | Stan |
|---|---|---|
| Szkielet, nawigacja | `MainActivity`, `ui/TooApp.kt` | dolny pasek: Rozmowa, Pamięć, Decyzje, Ustawienia |
| Motyw | `ui/theme/TooTheme.kt` (tokeny z `packages/kotlin/design-tokens`) | jasny/ciemny, bez kolorów dynamicznych |
| Rozmowa | `ui/chat/` | historia, strumień odpowiedzi, stany ładowanie/błąd/pusto, kolejka offline, ponowienie wysyłki |
| Decyzje | `ui/decisions/` | lista z eksportu `filesDir/decisions-export.json`, „Pokaż w sesji” = powiadomienie |
| Pamięć | `ui/memory/` | zakładki Krótko/Długo/Procesy (dane z atrapy, rdzeń: po rozszerzeniu kontraktu) |
| Ustawienia | `ui/settings/` | adres rdzenia, autonomia 0–3 (domyślnie 1; poziom 3 wymaga potwierdzenia), atrapa rdzenia |
| Klient | `packages/kotlin/client-core` | OkHttp WebSocket, ponowienie z wykładniczym opóźnieniem, wznowienie `?lastEventId=`, deduplikacja, kolejka offline |
| Atrapa rdzenia | `data/FakeCoreRepository.kt` | podglądy, testy, tryb „Atrapa rdzenia” w ustawieniach (domyślnie włączony w debug) |
| Interfejsy | `device/DeviceKeyStore.kt`, `device/VoiceAndSms.kt` | `DeviceKeyStore` (Keystore ES256 + atrapa), `VoiceInput`, `SmsGateway` z atrapami |

Poza zakresem tej części („C2 ciąg dalszy”): głos (AudioRecord, VAD, słowo aktywujące), odbiór i wysyłka SMS, połączenia, usługa pierwszoplanowa, rejestracja urządzenia z Keystore, BiometricPrompt, trwała kolejka (Room), czcionki Manrope/IBM Plex Mono.

## Budowa i testy (nexus)

```
cd apps/android
gradle --no-daemon assembleDebug testDebugUnitTest
```

`testDebugUnitTest` uruchamia też testy `packages/kotlin/client-core`. Wynik: `app/build/outputs/apk/debug/app-debug.apk`.
Elementy ekranu rozmowy mają `testTag` (widoczne jako `resource-id`): `pole_wiadomosci`, `przycisk_wysylania`, `przycisk_mikrofonu`, `lista_wiadomosci`, `pasek_stanu_polaczenia`.
