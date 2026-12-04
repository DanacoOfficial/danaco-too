<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
Miejsce na wbudowane rozszerzenie przeglądarki (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”).

Potok wydania kopiuje tu zbudowane rozszerzenie z `apps/extension` (ze stałym ID). Cały ten katalog trafia do zasobów
instalatora (`bundle.resources`), skąd `hooks.nsh` wskazuje go zasadom przeglądarki i natywnemu hostowi. W repo jest
tylko ten plik, żeby ścieżka zasobu istniała przed krokiem pakującym rozszerzenie.
