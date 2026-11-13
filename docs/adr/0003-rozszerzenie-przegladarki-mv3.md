# ADR-3 — Rozszerzenie przeglądarki (Manifest V3)

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Podsumowania obok wyników wyszukiwania, streszczenie strony, pomoc w poczcie w przeglądarce. Wersja 1: Chrome i Edge; wbudowanie w Nexus One w fazie późniejszej. Opcje interfejsu: panel boczny `chrome.sidePanel`, panel w ramce, karty wstrzykiwane skryptem treści.

## Decyzja

Panel boczny (rozmowa, streszczenia) oraz skrypt treści wstrzykiwany dynamicznie tylko na stronach wyników i poczty, po zgodzie użytkownika na dany host. Uprawnienia minimalne: `storage`, `activeTab`, `scripting`, `sidePanel`, `contextMenus`; hosty opcjonalne. Komunikacja: HTTPS + SSE (nie WebSocket), token urządzenia i podpis kluczem WebCrypto niewyodrębnialnym. Poziom urządzenia `browser`: odczyt i projekty, bez działań krytycznych. Treść stron to dane (`source=web`), wstawiana jako `textContent` w zamkniętym `shadow DOM`. Poczta: rozszerzenie podaje rdzeniowi tylko identyfikator wiadomości, treść pobiera rdzeń przez JMAP.

## Skutki

- Usługa tła MV3 bywa wstrzymywana, więc strumień nie zależy od niej.
- Dystrybucja poza sklepem wymaga decyzji (niepubliczna pozycja w sklepie albo polityka `ExtensionInstallForcelist`).
- Obsługa `sidePanel` w Edge do potwierdzenia.
