; Zaczepy instalatora NSIS Danaco Too (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”: jeden instalator = aplikacja + pomocnik + przybornik + rozszerzenie
; przeglądarki, z jednym parowaniem). Tauri wplata ten plik przez bundle.windows.nsis.installerHooks i wywołuje makra
; NSIS_HOOK_POSTINSTALL / NSIS_HOOK_POSTUNINSTALL w odpowiednich momentach.
;
; Robimy tu dwie rzeczy, których sama aplikacja Tauri nie ustawia:
;   1) wymuszamy instalację rozszerzenia przeglądarki zasadami przeglądarki (ExtensionInstallForcelist) dla Chrome i Edge,
;   2) rejestrujemy natywny host wiadomości (NativeMessagingHosts), przez który rozszerzenie rozmawia z tą aplikacją —
;      dzięki temu rozszerzenie korzysta z JEDNEGO parowania komputera (klucz urządzenia w Menedżerze poświadczeń),
;      zamiast parować się osobno.
;
; UZUPEŁNIĆ przy pakowaniu rozszerzenia (wymaga zbudowanego, podpisanego rozszerzenia o stałym ID):
;   - ROZSZERZENIE_ID        — 32-znakowe ID rozszerzenia (z klucza pakującego; stałe między wydaniami),
;   - ROZSZERZENIE_UPDATE    — adres manifestu aktualizacji (update.xml) hostowanego przy rdzeniu.
; Instalacja jest w trybie bieżącego użytkownika (nsis.installMode = currentUser), więc zasady piszemy pod HKCU.

!define ROZSZERZENIE_ID "TODO_ID_ROZSZERZENIA_32_ZNAKI"
!define ROZSZERZENIE_UPDATE "https://too.danaco-group.pl/releases/rozszerzenie/update.xml"
!define HOST_NATYWNY "pl.danaco.too"

!macro NSIS_HOOK_POSTINSTALL
  ; --- Native messaging host: manifest wskazuje na zainstalowaną aplikację uruchamianą z flagą --host-natywny ---
  ; (Plik host-natywny.json jest dostarczony jako zasób do $INSTDIR\\resources\\installer; podmieniamy w nim ścieżkę i ID.)
  DetailPrint "Danaco Too: rejestracja natywnego hosta wiadomości i zasad rozszerzenia"
  WriteRegStr HKCU "Software\Google\Chrome\NativeMessagingHosts\${HOST_NATYWNY}" "" "$INSTDIR\resources\installer\host-natywny.json"
  WriteRegStr HKCU "Software\Microsoft\Edge\NativeMessagingHosts\${HOST_NATYWNY}" "" "$INSTDIR\resources\installer\host-natywny.json"

  ; --- Wymuszenie instalacji rozszerzenia zasadami przeglądarki (pozycja 1 listy ExtensionInstallForcelist) ---
  WriteRegStr HKCU "Software\Policies\Google\Chrome\ExtensionInstallForcelist" "1" "${ROZSZERZENIE_ID};${ROZSZERZENIE_UPDATE}"
  WriteRegStr HKCU "Software\Policies\Microsoft\Edge\ExtensionInstallForcelist" "1" "${ROZSZERZENIE_ID};${ROZSZERZENIE_UPDATE}"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DetailPrint "Danaco Too: usuwanie natywnego hosta i zasad rozszerzenia"
  DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\${HOST_NATYWNY}"
  DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\${HOST_NATYWNY}"
  DeleteRegValue HKCU "Software\Policies\Google\Chrome\ExtensionInstallForcelist" "1"
  DeleteRegValue HKCU "Software\Policies\Microsoft\Edge\ExtensionInstallForcelist" "1"
!macroend
