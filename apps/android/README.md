<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           apps/android/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# apps/android

Klient Android Danaco Too (Kotlin + Jetpack Compose; minSdk 34, targetSdk 36, compileSdk 36; decyzja „Android: natywnie (Kotlin + Jetpack Compose)”). Gradle (Kotlin DSL), `includeBuild("../../packages/kotlin")`. Budowa wyłącznie na nexusie.

## Klient rdzenia

Aplikacja łączy się z działającym rdzeniem `https://too.danaco-group.pl` tym samym protokołem co klient web (`apps/web/src/core`):

| Obszar | Pakiet / plik | Działanie |
|---|---|---|
| Logowanie (parowanie) | `core/DeviceIdentity.kt`, `ui/too/PairingScreen.kt` | klucz Ed25519 (BouncyCastle; ziarno szyfrowane AES-GCM z Android Keystore), kod jednorazowy z `python -m danaco_too.admin pair`, `POST /api/devices/registration` (`deviceType: android`, poziom `full`) |
| Podpisy | `core/Signing.kt`, `core/CoreApi.kt` | nagłówki `X-Too-*` (DANACO-TOO-V1), wyzwanie WS (DANACO-TOO-WS-V1), potwierdzenie krytyczne (DANACO-TOO-CONFIRM-V1, kanoniczny JSON jak w rdzeniu) |
| Kanał zdarzeń | `core/EventChannel.kt` | WebSocket `/ws` (auth.challenge, następnie auth.response, `lastEventId`), a gdy gniazdo nie dojdzie do gotowości — SSE `GET /api/events` na 60 s; ponowienia 1–30 s, brak aktywności 35 s zrywa połączenie |
| Rozmowa | `core/Conversation.kt`, `core/TooSession.kt`, `ui/too/ConversationScreen.kt` | `POST /api/conversations`, `…/messages`, strumień `chat.chunk`/`chat.end`, kolejka wysyłki i „Ponów”, historia z rdzenia, ostatnia rozmowa po restarcie |
| Dzień | `ui/too/DayScreen.kt` | `/api/context`, `/api/cost`, `/api/work-orders`, `/api/status`: zdanie podsumowania, kafle, najbliższe wydarzenia, agenci, pilne wiadomości |
| Pamięć | `ui/too/MemoryScreen.kt` | przegląd, szukanie po znaczeniu, rodzaje, dodanie, poprawka, usunięcie z „Cofnij” (30 s, `/api/audit/{id}/undo`) |
| Dostępy | `ui/too/AccessScreen.kt` | magazyn poświadczeń: lista według rodzaju, formularz według rodzaju, potwierdzenie (BiometricPrompt, następnie `biometric`; bez blokady ekranu — zgoda w oknie, następnie `device_password`), „Sprawdź”, „Odwołaj” |
| Powiadomienia | `notify/CoreNotifier.kt` | kanał „Odpowiedzi Too” (odpowiedź, gdy aplikacja nie jest na ekranie), „Z rdzenia” (`notify.created`) |
| Widżet | `widget/TooWidget.kt`, `res/layout/widget_too.xml` | stan połączenia, decyzje/agenci/zadania, ostatnia odpowiedź, „Napisz do Too” |
| Wygląd | `ui/theme/TooTokens.kt` | **jedyny plik tokenów** (kolory, skala tekstu, promienie) przepisany z `apps/web/src/styles/too.css`. Motyw domyślnie ciemny jak w web |

Funkcje telefonu (tryb samochodowy, SMS, połączenia, dziennik) są pod „Więcej” i działają na atrapie rdzenia — rdzeń nie ma ich zdarzeń.

Caddy Nexusa przekazuje `/ws*` do rdzenia (blok `handle /ws*` w `danaco-config`); gdy gniazdo nie dojdzie do gotowości, aplikacja pracuje na zapasie SSE.

## Asystent systemowy

| Funkcja | Pakiet / plik | Działanie |
|---|---|---|
| Rola asystenta | `assistant/VoiceInteractionServices.kt`, `res/xml/voice_assistant.xml` | `VoiceInteractionService` + `VoiceInteractionSessionService` + `RecognitionService` (rozpoznawanie przez `/api/voice/recognize`); rola `android.app.role.ASSISTANT`, przytrzymanie przycisku bocznego / zasilania, `KEYCODE_ASSIST`, także z ekranu blokady |
| Panel asystenta | `assistant/AssistantActivity.kt` | `ACTION_ASSIST`, `VOICE_COMMAND`; `showWhenLocked`, `turnScreenOn`; mikrofon w usłudze pierwszoplanowej na czas rozmowy; otwarcie aplikacji i działania krytyczne po `requestDismissKeyguard` (`assistant/Unlock.kt`) |
| Rozmowa głosowa | `assistant/VoiceConversation.kt`, `assistant/AndroidVoice.kt` | nasłuch (detektor ciszy), następnie `/api/voice/recognize`, następnie rozmowa bieżąca, następnie `/api/voice/synthesize` (Ogg/Opus); rozmowa ciągła (nasłuch po odpowiedzi, cisza kończy), przerwanie mową (tłumienie echa) |
| Overlay krawędzi | `assistant/EdgeOverlay.kt` | `TYPE_APPLICATION_OVERLAY`, uchwyt przy lewej/prawej krawędzi (położenie, widoczność), przeciągnięcie do środka wysuwa panel: rozmowa głosowa, ostatnie wiadomości, „Otwórz Too”; gospodarz: `CoreConnectionService` |
| Praca w tle | `service/CoreConnectionService.kt`, `assistant/AssistantSystem.kt` | sesja startuje w usłudze (także po restarcie telefonu), ponowne połączenie po powrocie sieci, przycisk „Mów” w stałym powiadomieniu, prośba o wyłączenie optymalizacji baterii |
| Kafelek, odpowiedź z powiadomienia | `assistant/AssistantSystem.kt`, `notify/CoreNotifier.kt` | `TileService` „Too”; `RemoteInput` „Odpowiedz” i „Mów” w powiadomieniu odpowiedzi |
| Ustawienia i kreator | `ui/too/AssistantScreen.kt` | Więcej > Asystent telefonu; kreator raz po sparowaniu (rola, mikrofon, powiadomienia, overlay, bateria) |
| Teksty | `text/Texts.kt` | blok `texts.android` z `contracts/schemas/text-pl.json` (źródło `apps/web/src/text/pl.ts`), kopiowany do `assets/` zadaniem `copyPolishTexts` |

Skrót przyciskiem głośności nie jest oferowany: Android nie przekazuje aplikacjom przycisków głośności w tle bez usługi ułatwień dostępu.
Słowo wybudzające nie jest zaimplementowane.

Testy: `gradle testDebugUnitTest` (między innymi `assistant/VoiceConversationTest.kt`, `assistant/AssistantRulesTest.kt`), na urządzeniu
`gradle assembleDebugAndroidTest` i `am instrument -w -e class pl.danaco.too.assistant.AssistantDeviceTest pl.danaco.too.test/androidx.test.runner.AndroidJUnitRunner`.
Tylko debug: `am broadcast -n pl.danaco.too/.debug.DebugActionsReceiver -a pl.danaco.too.debug.OVERLAY --ez enable true`,
`am start -n pl.danaco.too/.debug.AssistantPreviewActivity --es screen wizard|settings`.

## Szkielet aplikacji

| Obszar | Pakiet / plik | Stan |
|---|---|---|
| Szkielet, nawigacja | `MainActivity`, `ui/TooApp.kt` | dolny pasek: Rozmowa, Pamięć, Decyzje, Ustawienia |
| Motyw | `ui/theme/TooTheme.kt` (tokeny z `packages/kotlin/design-tokens`) | jasny/ciemny, bez kolorów dynamicznych |
| Rozmowa | `ui/chat/` | historia, strumień odpowiedzi, stany ładowanie/błąd/pusto, kolejka offline, ponowienie wysyłki |
| Decyzje | `ui/decisions/` | lista z eksportu `filesDir/decisions-export.json`, „Pokaż w sesji” = powiadomienie |
| Pamięć | `ui/memory/` | zakładki Krótko/Długo/Procesy (dane z mocki, rdzeń: po rozszerzeniu kontraktu) |
| Ustawienia | `ui/settings/` | adres rdzenia, autonomia 0–3 (domyślnie 1; poziom 3 wymaga potwierdzenia), mock rdzenia |
| Klient | `packages/kotlin/client-core` | OkHttp WebSocket, ponowienie z wykładniczym opóźnieniem, wznowienie `?lastEventId=`, deduplikacja, kolejka offline |
| Mock rdzenia | `data/FakeCoreRepository.kt` | podglądy, testy, tryb „Mock rdzenia” w ustawieniach (domyślnie włączony w debug) |
| Interfejsy | `device/DeviceKeyStore.kt`, `device/VoiceAndSms.kt` | `DeviceKeyStore` (Keystore ES256 + mock), `VoiceInput`, `SmsGateway` z mockami |

Czcionki Manrope i IBM Plex Mono nie są dołączone (czcionka systemowa).

## Budowa i testy (nexus)

```
cd apps/android
gradle --no-daemon assembleDebug testDebugUnitTest
```

`testDebugUnitTest` uruchamia też testy `packages/kotlin/client-core`. Wynik: `app/build/outputs/apk/debug/app-debug.apk`.
Elementy ekranu rozmowy mają `testTag` (widoczne jako `resource-id`): `field_message`, `button_send`, `button_microphone`, `list_messages`, `bar_connection_state`.

## Moduły Gradle (`packages/kotlin`)

Kompozyt Gradle dołączany przez `includeBuild` z `apps/android`. Wersje: AGP 9.1.0, Kotlin 2.4.0, Gradle 9.8.0.

| Moduł | Zawartość | Uwagi |
|---|---|---|
| `contract` | `Contract.kt` (wytwór generatora, nie edytować ręcznie) | JVM |
| `client-core` | koperta, WebSocket (OkHttp), ponowienie, wznowienie, kolejka offline | JVM, testy JUnit, bez zależności od Androida |
| `design-tokens` | `Theme.kt` (wytwór `tools/generate-tokens.mjs`) | biblioteka Androida; skrypt budowy leży w `modules/design-tokens`, bo kompilator wziąłby `build.gradle.kts` obok `Theme.kt` za źródło |

Testy modułu: `gradle --no-daemon -p packages/kotlin :client-core:test`.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
