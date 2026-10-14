# przekierowanie-aplikacji

Moduł bez widoku, montowany na stronie głównej. Aplikacja web działa pod `/app/` (trasy w części `#…` adresu); stare
odnośniki `/#rozmowa`, `/#ustawienia/dostepy` itd. przekierowuje do `/app/#…` przez `location.replace`. Kotwice sekcji
witryny zostają na miejscu. Ścieżki inne niż `/` (np. `/index.html?…`) obsługuje Caddy (`too.caddy`).
