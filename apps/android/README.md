# apps/android

Klient Android Danaco Too (Kotlin + Jetpack Compose; minSdk 34, targetSdk 36, compileSdk 36; decyzja „Android: natywnie (Kotlin + Jetpack Compose)”). Gradle (Kotlin DSL), `includeBuild("../../packages/kotlin")`. Budowa wyłącznie na nexusie.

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

Funkcje telefonu z fazy „klient Android” (tryb samochodowy, SMS, połączenia, dziennik) są pod „Więcej” i nadal działają na atrapie rdzenia — rdzeń nie ma jeszcze ich zdarzeń (zgłoszenia zmian kontraktu 7–10).

Wdrożenie: produkcyjny Caddy nie przekazuje `/ws` do rdzenia (zwraca stronę SPA), więc aplikacja pracuje na zapasie SSE do czasu dodania bloku `handle /ws*` w `danaco-config`.

## Asystent systemowy (0.1.4, gałąź android-asystent)

| Funkcja | Pakiet / plik | Działanie |
|---|---|---|
| Rola asystenta | `asystent/AsystentSystemowy.kt`, `res/xml/asystent_glosowy.xml` | `VoiceInteractionService` + `VoiceInteractionSessionService` + `RecognitionService` (rozpoznawanie przez `/api/glos/rozpoznaj`); rola `android.app.role.ASSISTANT`, przytrzymanie przycisku bocznego / zasilania, `KEYCODE_ASSIST`, także z ekranu blokady |
| Panel asystenta | `asystent/AsystentActivity.kt` | `ACTION_ASSIST`, `VOICE_COMMAND`; `showWhenLocked`, `turnScreenOn`; mikrofon w usłudze pierwszoplanowej na czas rozmowy; otwarcie aplikacji i działania krytyczne po `requestDismissKeyguard` (`asystent/Odblokowanie.kt`) |
| Rozmowa głosowa | `asystent/RozmowaGlosowa.kt`, `asystent/GlosAndroid.kt` | nasłuch (detektor ciszy) → `/api/glos/rozpoznaj` → rozmowa bieżąca → `/api/glos/mow` (Ogg/Opus); rozmowa ciągła (nasłuch po odpowiedzi, cisza kończy), przerwanie mową (tłumienie echa) |
| Nakładka krawędzi | `asystent/NakladkaKrawedzi.kt` | `TYPE_APPLICATION_OVERLAY`, uchwyt przy lewej/prawej krawędzi (położenie, widoczność), przeciągnięcie do środka wysuwa panel: rozmowa głosowa, ostatnie wiadomości, „Otwórz Too”; gospodarz: `CoreConnectionService` |
| Praca w tle | `service/CoreConnectionService.kt`, `asystent/SystemAsystenta.kt` | sesja startuje w usłudze (także po restarcie telefonu), ponowne połączenie po powrocie sieci, przycisk „Mów” w stałym powiadomieniu, prośba o wyłączenie optymalizacji baterii |
| Kafelek, odpowiedź z powiadomienia | `asystent/SystemAsystenta.kt`, `notify/CoreNotifier.kt` | `TileService` „Too”; `RemoteInput` „Odpowiedz” i „Mów” w powiadomieniu odpowiedzi |
| Ustawienia i kreator | `ui/too/AsystentScreen.kt` | Więcej → Asystent telefonu; kreator raz po sparowaniu (rola, mikrofon, powiadomienia, nakładka, bateria) |
| Teksty | `tekst/Teksty.kt` | blok `teksty.android` z `contracts/tekst-pl.json` (źródło `apps/web/src/tekst/pl.ts`), kopiowany do `assets/` zadaniem `kopiujTekstyPl` |

Skrót przyciskiem głośności nie jest oferowany: Android nie przekazuje aplikacjom przycisków głośności w tle bez usługi ułatwień dostępu.
Słowo wybudzające (A11) nie jest w zakresie 0.1.4.

Testy: `gradle testDebugUnitTest` (m.in. `asystent/RozmowaGlosowaTest`, `AsystentZasadyTest`), na urządzeniu
`gradle assembleDebugAndroidTest` i `am instrument -w -e class pl.danaco.too.asystent.AsystentUrzadzenieTest pl.danaco.too.test/androidx.test.runner.AndroidJUnitRunner`.
Tylko debug: `am broadcast -n pl.danaco.too/.debug.DebugActionsReceiver -a pl.danaco.too.debug.NAKLADKA --ez wlacz true`,
`am start -n pl.danaco.too/.debug.PodgladAsystentaActivity --es ekran kreator|ustawienia`.

## Stan (faza „klient Android”, część pierwsza)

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

Poza zakresem tej części (ciąg dalszy fazy „klient Android”): głos (AudioRecord, VAD, słowo aktywujące), odbiór i wysyłka SMS, połączenia, usługa pierwszoplanowa, rejestracja urządzenia z Keystore, BiometricPrompt, trwała kolejka (Room), czcionki Manrope/IBM Plex Mono.

## Budowa i testy (nexus)

```
cd apps/android
gradle --no-daemon assembleDebug testDebugUnitTest
```

`testDebugUnitTest` uruchamia też testy `packages/kotlin/client-core`. Wynik: `app/build/outputs/apk/debug/app-debug.apk`.
Elementy ekranu rozmowy mają `testTag` (widoczne jako `resource-id`): `pole_wiadomosci`, `przycisk_wysylania`, `przycisk_mikrofonu`, `lista_wiadomosci`, `pasek_stanu_polaczenia`.
