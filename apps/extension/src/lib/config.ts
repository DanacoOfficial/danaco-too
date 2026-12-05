// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/config.ts
// Responsibility:   Holds the fixed address of the production core and the limits of the extension.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Stałe rozszerzenia. Adres rdzenia produkcji jest stały z założenia: kompilacja produkcyjna zna wyłącznie ten adres (inny dopuszcza
// tylko kompilacja --e2e, scripts/build.mjs). Ta sama wartość leży w scripts/config.mjs; test tests/unit/config.test.ts pilnuje zgodności.

/** Adres rdzenia produkcji. */
export const PRODUCTION_CORE = 'https://too.danaco-group.pl';
/** Ile wydarzeń kalendarza okno rozszerzenia pobiera na dzień. */
export const CALENDAR_LIMIT = 20;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
