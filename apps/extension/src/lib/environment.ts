// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/environment.ts
// Responsibility:   Implements environment.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Stałe kompilacji (esbuild define) i adresy rdzenia. Kompilacja produkcyjna zna wyłącznie https://too.danaco-group.pl.
import { PRODUCTION_CORE } from './config.ts';

declare const __CORE__: string;
declare const __E2E__: boolean;
declare const __TARGET__: 'chromium' | 'firefox';

export const CORE: string = typeof __CORE__ === 'string' ? __CORE__ : PRODUCTION_CORE;
export const E2E: boolean = typeof __E2E__ === 'boolean' ? __E2E__ : false;
export const TARGET: 'chromium' | 'firefox' = typeof __TARGET__ === 'string' ? __TARGET__ : 'chromium';

/** Funkcja zwraca adres kanału zdarzeń WebSocket rdzenia, tego samego co w kliencie webowym (/ws z wyzwaniem Ed25519). */
export function wsChannelAddress(core: string = CORE): string {
  const url = new URL(core);
  return `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}/ws`;
}

export function coreHost(core: string = CORE): string {
  return new URL(core).host;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
