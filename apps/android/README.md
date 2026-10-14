# apps/android

Klient Android Danaco Too (Kotlin + Jetpack Compose; minSdk 34, targetSdk 36, compileSdk 36; ADR-1). Gradle (Kotlin DSL), `includeBuild("../../packages/kotlin")`. Budowa wyłącznie na nexusie.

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
