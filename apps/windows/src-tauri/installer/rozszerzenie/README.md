Miejsce na wbudowane rozszerzenie przeglądarki (ADR-15 pkt 7).

Potok wydania kopiuje tu zbudowane rozszerzenie z `apps/extension` (ze stałym ID). Cały ten katalog trafia do zasobów
instalatora (`bundle.resources`), skąd `hooks.nsh` wskazuje go zasadom przeglądarki i natywnemu hostowi. W repo jest
tylko ten plik, żeby ścieżka zasobu istniała przed krokiem pakującym rozszerzenie.
