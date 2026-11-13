# Windows: Tauri 2, aktualizacje, pomocnik przy kursorze

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Menu Start, zasobnik, skrót globalny, pomocnik przy kursorze (okno nad aplikacjami przy zaznaczeniu), przybornik na krawędzi monitora, autostart, klucz w TPM. Opcje powłoki: Tauri 2 (Rust + TypeScript), Electron 44, natywnie WinUI/.NET.

## Decyzja

Tauri 2. Komendy IPC tylko dla funkcji systemowych (skrót, zaznaczenie, zasobnik, AppBar, Hello, schowek); cała logika dziedzinowa przez kanał do rdzenia. Aktualizacje: plugin `updater` z podpisem minisign i nowym kluczem Too (klucz tylko na nexusie). Instalator: NSIS, instalacja per użytkownik. Odczyt zaznaczenia: UI Automation, a gdy aplikacja nie udostępnia wzorca — schowek. Przybornik: AppBar. Klucz urządzenia: `KeyCredentialManager` (Windows Hello, TPM). Wydanie budowane na maszynie `windows`; budowa krzyżowa tylko jako próba dymna.

## Skutki

- Dwa języki: Rust dla warstwy systemowej, TypeScript dla interfejsu.
- Testy interfejsu wymagają maszyny z WebView2.
- Kompilacje odbiorowe niepodpisane do fazy C7 (aktualizator chroni minisign); własny certyfikat zaufany w fazie „wydania”.
- Wzorzec maszyny `windows` wygasa ok. 30.12.2026 — ryzyko dla harmonogramu.
