// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/scripts/manifest.d.mts
// Responsibility:   Implements manifest.d.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// Typy dla scripts/manifest.mjs (używane w testach jednostkowych TypeScript).
export declare const PRODUCTION_CORE: string;
export declare const ID_GECKO: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export declare function buildManifest(target: 'chromium' | 'firefox', options: { version: string; core?: string; e2e?: boolean }): any;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
