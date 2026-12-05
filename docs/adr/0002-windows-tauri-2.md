<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0002-windows-tauri-2.md -->
<!-- Responsibility:   Documents 0002-windows-tauri-2.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-2 — Windows: Tauri 2, aktualizacje, pomocnik przy kursorze

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Menu Start, zasobnik, skrót globalny, pomocnik przy kursorze (okno nad aplikacjami przy zaznaczeniu), przybornik na krawędzi monitora, autostart, klucz w TPM. Opcje powłoki: Tauri 2 (Rust + TypeScript), Electron 44, natywnie WinUI/.NET.

## Decyzja

Tauri 2. Komendy IPC tylko dla funkcji systemowych (skrót, zaznaczenie, zasobnik, AppBar, Hello, schowek); cała logika dziedzinowa przez kanał do rdzenia. Aktualizacje: plugin `updater` z podpisem minisign i nowym kluczem Too (klucz tylko na nexusie). Instalator: NSIS, instalacja per użytkownik. Odczyt zaznaczenia: UI Automation, a gdy aplikacja nie udostępnia wzorca — schowek. Przybornik: AppBar. Klucz urządzenia: `KeyCredentialManager` (Windows Hello, TPM). Wydanie budowane na maszynie `windows`; budowa krzyżowa tylko jako próba dymna.

## Skutki

- Dwa języki: Rust dla warstwy systemowej, TypeScript dla interfejsu.
- Testy interfejsu wymagają maszyny z WebView2.
- Kompilacje są niepodpisane (Authenticode nie jest wykonywany); aktualizator chroni minisign.
- Wzorzec maszyny `windows` wygasa ok. 30.12.2026 — ryzyko dla harmonogramu.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
