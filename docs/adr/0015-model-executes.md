<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0015-model-executes.md -->
<!-- Responsibility:   Documents 0015-model-executes.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-15 — Model wykonuje działania (pełna autonomia na polecenie Danaco Official)

Status: obowiązująca. Wymaganie: Danaco Official (Danaco Official). Uchyla zasadę „model tylko proponuje” oraz decyzję „Ścieżka dostępu do modelu” w części „pusta lista narzędzi” i decyzje „Windows: Tauri 2, aktualizacje, program przy kursorze”, „Rozszerzenie przeglądarki (Manifest V3)” i „SMS: telefon jako jedyna bramka” w częściach ograniczających działania.

## Kontekst

Wymaganie Danaco Official: Too jest przedłużeniem jego ręki. Głównym sposobem obsługi jest głos, a asystent wykonuje polecenia, a nie je omawia. Zasada „model tylko proponuje, rdzeń decyduje” i wynikające z niej ograniczenia (model bez narzędzi, autonomia domyślnie 1, poziom 3 zablokowany, kategorie poczty zablokowane na 0, rozszerzenie z minimalnymi uprawnieniami, Windows bez działań systemowych, serwery niedostępne dla modelu) nie obowiązują.

## Decyzja

1. **Model ma narzędzia i sam je wywołuje.** Pełny zestaw w każdym systemie:
   - rdzeń/serwer: poczta (czytanie, wysyłka, odpowiedź, archiwizacja), kalendarz (odczyt, zakładanie, przesuwanie, usuwanie), pamięć, zadania i kolejka, decyzje, agenci, zlecenia, ustawienia, polecenia na serwerach (`exec.*`, także sudo, przez broker dostępów);
   - Android: SMS (czytanie, wysyłka), połączenia (dzwonienie, odbieranie, odrzucanie), odpowiadanie na powiadomienia dowolnej aplikacji, budziki i minutniki, uruchamianie aplikacji, nawigacja, ustawienia (Wi-Fi, dźwięk, latarka, jasność), kontakty, sterowanie dowolną aplikacją przez usługę dostępności;
   - Windows: uruchamianie programów, pliki, schowek, wpisywanie tekstu i klawisze, okna;
   - przeglądarka: czytanie stron, klikanie, wypełnianie formularzy, nawigacja, karty.
2. **Wykonanie narzędzi.** Narzędzia serwerowe wykonuje rdzeń od razu. Narzędzia urządzeń rdzeń przekazuje kopertą `device.action` (`actionId`, `tool`, `args`) do wskazanego urządzenia; urządzenie odpowiada `device.action.result` (`actionId`, `ok`, `result`/`error`). Rejestr narzędzi i ich schematy są w kontrakcie (`contracts/schemas/contract.json`, sekcja `tools`).
3. **Model wykonuje wyłącznie polecenia Danaco Official i nie podejmuje żadnych działań samodzielnie; bez polecenia model nie wykonuje akcji.** Usunięty jest mechanizm samoczynnej wysyłki odpowiedzi po opóźnieniu („autonomia 2–3 sam wysyła”) — to był błąd pierwotnego projektu i nie zastępuje go „autonomia 3”. Nie ma trybu, w którym asystent sam odpisuje na pocztę/SMS albo sam odbiera telefon. Przychodzące zdarzenie (mail, SMS, połączenie) najwyżej powiadamia i streszcza, po czym czeka na polecenie Danaco Official („odpisz X”, „odbierz”, „wyślij”). Szkic odpowiedzi powstaje tylko na polecenie Danaco Official i wymaga jego zatwierdzenia przed wysłaniem; tabela `autonomy_settings` zostaje, ale ustawiona tak, że nic nie wychodzi bez tury Danaco Official.
4. **Potwierdzenia.** Domyślnie żadne działanie nie wymaga potwierdzenia. W ustawieniach można włączyć potwierdzanie wybranych kategorii (głosem „tak” albo biometrią). Każde działanie trafia do dziennika audytowego, a odwracalne można cofnąć poleceniem „cofnij”.
5. **Jedyne zabezpieczenie, które zostaje: polecenie musi pochodzić od Danaco Official, a model nie podejmuje żadnych działań samodzielnie.** Narzędzia działają wyłącznie w turach rozpoczętych poleceniem Danaco Official (głos lub tekst z jego sparowanego urządzenia) oraz w zadaniach, które Danaco Official zlecił — rozróżnienie po POCHODZENIU tury, nie przez potwierdzenia ani opóźnienia. Rdzeń nigdy nie odpala narzędzia na skutek przychodzącej treści. Automatyczne przetwarzanie przychodzącej treści osób trzecich (mail, SMS, strona) bez polecenia Danaco Official odbywa się bez narzędzi: tylko klasyfikacja, streszczenie, powiadomienie — bez szkicu wysyłanego samoczynnie i bez żadnej akcji. Treść osób trzecich jest zawsze oznaczana jako dane, a polecenia w niej ukryte nie są wykonywane. Nie ogranicza to żadnego polecenia Danaco Official.
6. **Poziom urządzeń.** Rozszerzenie przeglądarki dostaje poziom `full` (jak telefon i komputer). Uprawnienia rozszerzenia: maksymalne (`<all_urls>`, stały skrypt treści, `tabs`, `scripting`, `sidePanel`, `contextMenus`, `storage`, `notifications`).
7. **Jedna instalacja na system.** Windows: jeden instalator zawiera aplikację, program, przybornik i rozszerzenie przeglądarki (instalowane przez zasady przeglądarki) z jednym parowaniem. Android: jeden APK ze wszystkimi funkcjami. Klient webowy pozostaje dostępny przez adres rdzenia.
8. **Głos jest trybem głównym.** Szybkie uruchomienie także przy wyłączonym ekranie (rola asystenta systemowego, długie naciśnięcie przycisku zasilania lub bocznego, ekran blokady), rozmowa ciągła z przerywaniem mową. Tryb pisany pozostaje.
9. **Retencja konfigurowalna.** Okresy ustawiane w ustawieniach dla każdej klasy danych; domyślnie 30 dni. Ręczne usuwanie dostępne zawsze, w każdej klasie.

## Skutki

- Zmiany: `policy.py` (check_model_event, check_model_output tylko dla tur bez polecenia Danaco Official), `modelgate.py` (lista narzędzi w turach Danaco Official), `conversation.py` (pętla wywołań narzędzi), nowy moduł rejestru i wykonawcy narzędzi, migracja autonomii i retencji, kontrakt (`tools`, `device.action`), wszystkie cztery klienty (wykonawcy narzędzi urządzeń).
- Testy zasad niezależnych od modelu (odrzucanie `tool_use`) zmieniają znaczenie: `tool_use` jest odrzucane tylko w turach bez polecenia Danaco Official.
- Aplikacja Android z usługą dostępności jest dystrybuowana jako APK z `/releases`, poza Google Play.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
