<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Instalator Danaco Too (Windows) — jeden pakiet, jedno parowanie (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”)

Jeden instalator NSIS niesie aplikację (okno główne = klient webowy), pomocnika przy kursorze, przybornik krawędzi
oraz rozszerzenie przeglądarki, a parowanie jest jedno — rozszerzenie korzysta z klucza urządzenia komputera przez
natywny host wiadomości, zamiast parować się osobno.

## Co jest tu skonfigurowane (w repo)

- `tauri.conf.json`:
  - `bundle.resources` dołącza katalog `installer/` (ten plik, `hooks.nsh`, `host-natywny.json`) oraz katalog
    `installer/rozszerzenie/` z wbudowanym rozszerzeniem do zasobów instalatora (`$INSTDIR\resources\installer\…`);
  - `bundle.windows.nsis.installerHooks` wskazuje `installer/hooks.nsh`.
- `hooks.nsh` (NSIS): po instalacji rejestruje natywny host wiadomości (`NativeMessagingHosts`) dla Chrome i Edge oraz
  wymusza instalację rozszerzenia zasadami przeglądarki (`ExtensionInstallForcelist`); przy deinstalacji — sprząta.
- `host-natywny.json`: szablon manifestu natywnego hosta (`type: stdio`).

## Co trzeba uzupełnić przy budowie (poza tym repo / w potoku wydania)

1. **Zbudować i spakować rozszerzenie** (`apps/extension`) z **ustalonym ID** (stały klucz pakujący), skopiować wynik do
   `apps/windows/src-tauri/installer/rozszerzenie/` oraz wystawić `update.xml` pod adresem z `ROZSZERZENIE_UPDATE`.
2. **Podstawić wartości** w `hooks.nsh` (`ROZSZERZENIE_ID`, `ROZSZERZENIE_UPDATE`) i w `host-natywny.json`
   (`path` → zainstalowany `Danaco Too.exe`, `allowed_origins` → `chrome-extension://<ID>/`). W potoku robi to krok
   generujący te pliki z ID rozszerzenia (ID jest też w `allowed_origins`).
3. **Natywny host**: aplikacja uruchamiana z flagą rozmowy stdio (np. `--host-natywny`) ma pośredniczyć między
   rozszerzeniem a rdzeniem, podpisując żądania kluczem urządzenia z Menedżera poświadczeń — to jedno parowanie. Sama
   obsługa trybu hosta po stronie Rust jest kolejnym krokiem (opisana w raporcie, nie zaimplementowana w tym pakiecie).

## Dlaczego zasady przeglądarki, a nie sklep

Decyzja „Rozszerzenie przeglądarki (Manifest V3)” dopuszcza dystrybucję poza sklepem przez `ExtensionInstallForcelist`. Instalacja jest w trybie bieżącego
użytkownika, więc klucze idą pod `HKCU\Software\Policies\…` (działa bez uprawnień administratora).
