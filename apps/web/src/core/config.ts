// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/config.ts
// Responsibility:   Holds the fixed page sizes and limits of the web client.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Stałe klienta webowego: rozmiary stron list i limity pobierania historii. Wartości zgodne z limitami kontraktu rdzenia
// (services/core/src/danaco_too/constants.py); adres rdzenia klient bierze z miejsca, z którego został pobrany.

/** Domyślny rozmiar strony list (rozmowy, dziennik, pamięć, poczta, szkice). */
export const PAGE_SIZE = 50;
/** To jest rozmiar strony wyników wyszukiwania w pamięci. */
export const SEARCH_PAGE_SIZE = 30;
/** To jest rozmiar strony kalendarza. */
export const CALENDAR_PAGE_SIZE = 20;
/** To jest rozmiar strony historii rozmowy. */
export const HISTORY_PAGE_SIZE = 200;
/** Ile ostatnich wiadomości rozmowy trzymamy w stanie po pobraniu historii (limit bezpieczeństwa pamięci i czasu). */
export const MAX_HISTORY_MESSAGES = 2000;
/** Bezwzględny limit stron jednego pobrania (zabezpieczenie przed pętlą, gdyby rdzeń stale zgłaszał hasMore). */
export const MAX_HISTORY_PAGES = 100;
/** To jest czas na cofnięcie usunięcia wpisu pamięci, w sekundach. */
export const UNDO_WINDOW_S = 30;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
