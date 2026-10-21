-- Danaco Too — migracja 0014 (ADR-15): koniec samoczynnych działań modelu. Idempotentna.
--
-- Usunięto mechanizm automatycznej wysyłki odpowiedzi po opóźnieniu („autonomia 2–3 sam wysyła”) w kodzie (mail.py).
-- Model wykonuje wyłącznie polecenia właściciela i nie podejmuje żadnych działań samodzielnie; bez polecenia model
-- nie wykonuje akcji. Tabela autonomy_settings zostaje (zgodność, panel ustawień), ale jest ustawiona tak, że nic
-- nie wychodzi bez tury właściciela: poziom i górna granica = 0 dla wszystkich kategorii. Wysyłka poczty wymaga
-- odtąd zatwierdzenia właściciela (queue.approve) albo polecenia w turze właściciela (narzędzie mail.send).

UPDATE autonomy_settings SET level = 0, locked_max_level = 0, updated_at = now(), updated_by = 'migracja-0014';
