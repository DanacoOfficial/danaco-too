<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0003-browser-extension-mv3.md -->
<!-- Responsibility:   Documents 0003-browser-extension-mv3.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-3 — Rozszerzenie przeglądarki (Manifest V3)

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Podsumowania obok wyników wyszukiwania, streszczenie strony, pomoc w poczcie w przeglądarce. Wersja 1: Chrome i Edge; wbudowanie w Nexus One w fazie późniejszej. Opcje interfejsu: panel boczny `chrome.sidePanel`, panel w ramce, karty wstrzykiwane skryptem treści.

## Decyzja

Panel boczny (rozmowa, streszczenia) oraz skrypt treści wstrzykiwany dynamicznie tylko na stronach wyników i poczty, po zgodzie użytkownika na dany host. Uprawnienia minimalne: `storage`, `activeTab`, `scripting`, `sidePanel`, `contextMenus`; hosty opcjonalne. Komunikacja: HTTPS + SSE (nie WebSocket), token urządzenia i podpis kluczem WebCrypto niewyodrębnialnym. Poziom urządzenia `browser`: odczyt i projekty, bez działań krytycznych. Treść stron to dane (`source=web`), wstawiana jako `textContent` w zamkniętym `shadow DOM`. Poczta: rozszerzenie podaje rdzeniowi tylko identyfikator wiadomości, treść pobiera rdzeń przez JMAP.

## Skutki

- Usługa tła MV3 bywa wstrzymywana, więc strumień nie zależy od niej.
- Dystrybucja poza sklepem wymaga decyzji (niepubliczna pozycja w sklepie albo polityka `ExtensionInstallForcelist`).
- Obsługa `sidePanel` w Edge do potwierdzenia.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
