// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Stałe kompilacji (esbuild define) i adresy rdzenia. Kompilacja produkcyjna zna wyłącznie https://too.danaco-group.pl.
declare const __RDZEN__: string;
declare const __E2E__: boolean;
declare const __CEL__: 'chromium' | 'firefox';

export const RDZEN: string = typeof __RDZEN__ === 'string' ? __RDZEN__ : 'https://too.danaco-group.pl';
export const E2E: boolean = typeof __E2E__ === 'boolean' ? __E2E__ : false;
export const CEL: 'chromium' | 'firefox' = typeof __CEL__ === 'string' ? __CEL__ : 'chromium';

/** Kanał zdarzeń WebSocket rdzenia — ten sam co klienta webowego (/ws z wyzwaniem Ed25519). */
export function adresKanaluWs(rdzen: string = RDZEN): string {
  const url = new URL(rdzen);
  return `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}/ws`;
}

export function hostRdzenia(rdzen: string = RDZEN): string {
  return new URL(rdzen).host;
}
