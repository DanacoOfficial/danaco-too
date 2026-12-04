<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Instalator Danaco Too (Windows) — jeden pakiet, jedno parowanie (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”)

Jeden instalator NSIS niesie aplikację (okno główne = klient webowy), pomocnika przy kursorze i przybornik krawędzi.
Rozszerzenie przeglądarki instaluje się osobno z paczki na stronie pobierania; docelowo korzysta z klucza urządzenia
komputera przez natywny host wiadomości, zamiast parować się osobno.

## Co jest tu skonfigurowane (w repo)

- `tauri.conf.json`:
  - `bundle.resources` dołącza `installer/hooks.nsh` i `installer/native-host.json` do zasobów instalatora
    (`$INSTDIR\resources\installer\…`);
  - `bundle.windows.nsis.installerHooks` wskazuje `installer/hooks.nsh`.
- `hooks.nsh` (NSIS): po instalacji rejestruje natywny host wiadomości (`NativeMessagingHosts`) dla Chrome i Edge,
  przy deinstalacji go usuwa; w obu przypadkach kasuje wpis `ExtensionInstallForcelist` z niewypełnionym ID
  rozszerzenia, który zapisywały wersje 0.1.x.
- `native-host.json`: szablon manifestu natywnego hosta (`type: stdio`).

## Co trzeba uzupełnić przy budowie (poza tym repo / w potoku wydania)

1. **Ustalić ID rozszerzenia** (stały klucz pakujący `apps/extension`) i podstawić wartości w `native-host.json`
   (`path` → zainstalowany `Danaco Too.exe`, `allowed_origins` → `chrome-extension://<ID>/`).
2. **Natywny host**: aplikacja uruchamiana z flagą rozmowy stdio (np. `--host-natywny`) ma pośredniczyć między
   rozszerzeniem a rdzeniem, podpisując żądania kluczem urządzenia z Menedżera poświadczeń — to jedno parowanie. Sama
   obsługa trybu hosta po stronie Rust jest kolejnym krokiem (opisana w raporcie, nie zaimplementowana w tym pakiecie).

## Dlaczego zasady przeglądarki, a nie sklep

Decyzja „Rozszerzenie przeglądarki (Manifest V3)” dopuszcza dystrybucję poza sklepem przez `ExtensionInstallForcelist`. Instalacja jest w trybie bieżącego
użytkownika, więc klucze idą pod `HKCU\Software\Policies\…` (działa bez uprawnień administratora).
