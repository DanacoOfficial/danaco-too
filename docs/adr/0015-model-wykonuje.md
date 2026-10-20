# ADR-15 — Model wykonuje działania (pełna autonomia na polecenie właściciela)

Status: przyjęta. Data: 2026-10-20. Wymaganie: Danaco Official (właściciel). Zastępuje: zasadę „model tylko proponuje” (PC1 §4.2, `docs/architecture/przeglad.md`), ADR-14 w części „pusta lista narzędzi”, ADR-2, ADR-3 i ADR-11 w częściach ograniczających działania.

## Kontekst

Pierwotne wymaganie właściciela: Too jest przedłużeniem jego ręki. Głównym sposobem obsługi jest głos, a asystent ma wykonywać polecenia, a nie je omawiać. Plan PC1 przeinaczył to wymaganie na „model tylko proponuje, rdzeń decyduje” i zbudował na nim ograniczenia: model bez narzędzi, autonomia domyślnie 1, poziom 3 zablokowany, kategorie poczty zablokowane na 0, rozszerzenie z minimalnymi uprawnieniami, Windows bez działań systemowych, serwery niedostępne dla modelu. Ten ADR odwraca tę zasadę.

## Decyzja

1. **Model ma narzędzia i sam je wywołuje.** Pełny zestaw w każdym systemie:
   - rdzeń/serwer: poczta (czytanie, wysyłka, odpowiedź, archiwizacja), kalendarz (odczyt, zakładanie, przesuwanie, usuwanie), pamięć, zadania i kolejka, decyzje, agenci, zlecenia, ustawienia, polecenia na serwerach (`exec.*`, także sudo, przez broker dostępów);
   - Android: SMS (czytanie, wysyłka), połączenia (dzwonienie, odbieranie, odrzucanie), odpowiadanie na powiadomienia dowolnej aplikacji, budziki i minutniki, uruchamianie aplikacji, nawigacja, ustawienia (Wi-Fi, dźwięk, latarka, jasność), kontakty, sterowanie dowolną aplikacją przez usługę dostępności;
   - Windows: uruchamianie programów, pliki, schowek, wpisywanie tekstu i klawisze, okna;
   - przeglądarka: czytanie stron, klikanie, wypełnianie formularzy, nawigacja, karty.
2. **Wykonanie narzędzi.** Narzędzia serwerowe wykonuje rdzeń od razu. Narzędzia urządzeń rdzeń przekazuje kopertą `device.action` (`actionId`, `tool`, `args`) do wskazanego urządzenia; urządzenie odpowiada `device.action.result` (`actionId`, `ok`, `result`/`error`). Rejestr narzędzi i ich schematy są w kontrakcie (`contracts/contract.json`, sekcja `tools`).
3. **Autonomia domyślnie 3 we wszystkich kategoriach**, `locked_max_level = 3`. Usunięte: blokady kategorii w kodzie (`mail.py`), opóźnienie wysyłki (domyślnie 0 s, konfigurowalne), blokada poziomu 3. Właściciel może obniżyć poziom w ustawieniach.
4. **Potwierdzenia.** Domyślnie żadne działanie nie wymaga potwierdzenia. W ustawieniach można włączyć potwierdzanie wybranych kategorii (głosem „tak” albo biometrią). Każde działanie trafia do dziennika audytowego, a odwracalne można cofnąć poleceniem „cofnij”.
5. **Jedyne zabezpieczenie, które zostaje: polecenie musi pochodzić od właściciela.** Narzędzia działają w turach rozpoczętych przez właściciela (głos lub tekst z jego sparowanego urządzenia) oraz w zadaniach, które właściciel zlecił. Automatyczne przetwarzanie przychodzącej treści osób trzecich (mail, SMS, strona) bez polecenia właściciela odbywa się bez narzędzi: klasyfikacja, streszczenie, powiadomienie. Treść osób trzecich jest zawsze oznaczana jako dane, a polecenia w niej ukryte nie są wykonywane. Nie ogranicza to żadnego polecenia właściciela.
6. **Poziom urządzeń.** Rozszerzenie przeglądarki dostaje poziom `full` (jak telefon i komputer). Uprawnienia rozszerzenia: maksymalne (`<all_urls>`, stały skrypt treści, `tabs`, `scripting`, `sidePanel`, `contextMenus`, `storage`, `notifications`).
7. **Jedna instalacja na system.** Windows: jeden instalator zawiera aplikację, pomocnika, przybornik i rozszerzenie przeglądarki (instalowane przez zasady przeglądarki) z jednym parowaniem. Android: jeden APK ze wszystkimi funkcjami. Klient webowy pozostaje dostępny przez adres rdzenia.
8. **Głos jest trybem głównym.** Szybkie uruchomienie także przy wyłączonym ekranie (rola asystenta systemowego, długie naciśnięcie przycisku zasilania lub bocznego, ekran blokady), rozmowa ciągła z przerywaniem mową. Tryb pisany pozostaje.
9. **Retencja konfigurowalna.** Okresy ustawiane w ustawieniach dla każdej klasy danych; domyślnie 30 dni. Ręczne usuwanie dostępne zawsze, w każdej klasie.

## Skutki

- Zmiany: `policy.py` (sprawdz_zdarzenie_modelu, sprawdz_wyjscie_modelu tylko dla tur bez polecenia właściciela), `modelgate.py` (lista narzędzi w turach właściciela), `conversation.py` (pętla wywołań narzędzi), nowy moduł rejestru i wykonawcy narzędzi, migracja autonomii i retencji, kontrakt (`tools`, `device.action`), wszystkie cztery klienty (wykonawcy narzędzi urządzeń).
- Testy SEC02 (odrzucanie `tool_use`) zmieniają znaczenie: `tool_use` jest odrzucane tylko w turach bez polecenia właściciela.
- Aplikacja Android z usługą dostępności jest dystrybuowana jako APK z `/releases`, poza Google Play.
