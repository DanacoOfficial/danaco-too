; Zaczepy instalatora NSIS Danaco Too (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”: jeden instalator = aplikacja + pomocnik + przybornik,
; z jednym parowaniem). Tauri wplata ten plik przez bundle.windows.nsis.installerHooks i wywołuje makra
; NSIS_HOOK_POSTINSTALL / NSIS_HOOK_POSTUNINSTALL w odpowiednich momentach.
;
; Zaczepy rejestrują natywny host wiadomości (NativeMessagingHosts), przez który rozszerzenie rozmawia z tą aplikacją,
; dzięki czemu rozszerzenie korzysta z jednego parowania komputera (klucz urządzenia w Menedżerze poświadczeń).
; Rozszerzenie instaluje się osobno z paczki na stronie pobierania. Wersje 0.1.x zapisywały wpis
; ExtensionInstallForcelist z niewypełnionym ID rozszerzenia; zaczepy usuwają go przy instalacji i deinstalacji.
; Instalacja jest w trybie bieżącego użytkownika (nsis.installMode = currentUser), więc klucze są pod HKCU.

!define HOST_NATYWNY "pl.danaco.too"

!macro NSIS_HOOK_POSTINSTALL
  ; --- Native messaging host: manifest wskazuje na zainstalowaną aplikację uruchamianą z flagą --host-natywny ---
  ; (Plik native-host.json jest dostarczony jako zasób do $INSTDIR\\resources\\installer; podmieniamy w nim ścieżkę i ID.)
  DetailPrint "Danaco Too: rejestracja natywnego hosta wiadomości"
  WriteRegStr HKCU "Software\Google\Chrome\NativeMessagingHosts\${HOST_NATYWNY}" "" "$INSTDIR\resources\installer\native-host.json"
  WriteRegStr HKCU "Software\Microsoft\Edge\NativeMessagingHosts\${HOST_NATYWNY}" "" "$INSTDIR\resources\installer\native-host.json"

  ; --- Usunięcie wpisu ExtensionInstallForcelist pozostawionego przez wersje 0.1.x ---
  DeleteRegValue HKCU "Software\Policies\Google\Chrome\ExtensionInstallForcelist" "1"
  DeleteRegValue HKCU "Software\Policies\Microsoft\Edge\ExtensionInstallForcelist" "1"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DetailPrint "Danaco Too: usuwanie natywnego hosta i zasad rozszerzenia"
  DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\${HOST_NATYWNY}"
  DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\${HOST_NATYWNY}"
  DeleteRegValue HKCU "Software\Policies\Google\Chrome\ExtensionInstallForcelist" "1"
  DeleteRegValue HKCU "Software\Policies\Microsoft\Edge\ExtensionInstallForcelist" "1"
!macroend
