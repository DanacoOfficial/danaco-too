// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/scripts/config.mjs
// Responsibility:   Holds the production core address and the package size limit of the extension build.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Stałe kompilacji rozszerzenia. Adres rdzenia ma tę samą wartość co src/lib/config.ts (test tests/unit/config.test.ts).

/** Adres rdzenia produkcji; inny adres dopuszcza wyłącznie kompilacja --e2e. */
export const PRODUCTION_CORE = 'https://too.danaco-group.pl';
/** Największy rozmiar paczki rozszerzenia w bajtach (500 KB). */
export const PACKAGE_LIMIT_B = 500 * 1024;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
