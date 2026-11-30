<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# przekierowanie-aplikacji

Moduł bez widoku, montowany na stronie głównej. Aplikacja web działa pod `/app/` (trasy w części `#…` adresu); stare
odnośniki `/#rozmowa`, `/#ustawienia/dostepy` itd. przekierowuje do `/app/#…` przez `location.replace`. Kotwice sekcji
witryny zostają na miejscu. Ścieżki inne niż `/` (np. `/index.html?…`) obsługuje Caddy (`too.caddy`).
