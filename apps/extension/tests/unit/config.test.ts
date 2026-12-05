// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/config.test.ts
// Responsibility:   Checks that the production core address is the same in the sources and in the build scripts.
// Dependencies:     apps/extension/src/lib/config.ts, apps/extension/scripts/config.mjs
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTION_CORE as SOURCE_CORE } from '../../src/lib/config.ts';
import { PRODUCTION_CORE as BUILD_CORE, PACKAGE_LIMIT_B } from '../../scripts/config.mjs';

test('adres rdzenia produkcji jest ten sam w kodzie rozszerzenia i w skryptach kompilacji', () => {
  assert.equal(SOURCE_CORE, BUILD_CORE);
  assert.match(SOURCE_CORE, /^https:\/\//);
});

test('limit paczki rozszerzenia to 500 KB', () => {
  assert.equal(PACKAGE_LIMIT_B, 512000);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
