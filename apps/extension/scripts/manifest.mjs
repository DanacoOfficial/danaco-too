// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/scripts/manifest.mjs
// Responsibility:   Implements manifest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// Manifest V3 dla dwóch celów z jednego źródła: Chromium (Chrome, Edge) i Firefox.
// Poziom `full` i uprawnienia maksymalne (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Poziom urządzeń”): <all_urls>, stały skrypt treści, tabs, scripting, sidePanel,
// contextMenus, storage, notifications. Rozszerzenie wykonuje narzędzia modelu target=browser (nawigacja, klikanie,
// wypełnianie formularzy, odczyt strony, nowe karty) WYŁĄCZNIE na kopercie device.action przysłanej przez rdzeń w turze
// właściciela (sparowanie i podpis Ed25519) — nigdy samoczynnie (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model wykonuje wyłącznie polecenia właściciela…” i „Jedyne zabezpieczenie, które zostaje”). Treść strony pozostaje DANYMI.
// Mikrofon nie wymaga uprawnienia w manifeście: zgodę daje przeglądarka (karta zgody.html), odczyt odpowiedzi — media-src blob:.

import { PRODUCTION_CORE } from './config.mjs';

export { PRODUCTION_CORE };
export const ID_GECKO = 'too@danaco-group.pl';

const ICONS = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' };

/**
 * @param {'chromium'|'firefox'} cel
 * @param {{ version: string, core?: string, e2e?: boolean }} options
 */
export function buildManifest(target, { version, core = PRODUCTION_CORE, e2e = false }) {
  const ws = core.replace(/^http/, 'ws');
  const connections = e2e ? `'self' ${core} ${ws} http://127.0.0.1:* ws://127.0.0.1:*` : `'self' ${core} ${ws}`;
  const firefox = target === 'firefox';
  // Dopasowania stałego skryptu treści i host_permissions: w produkcji wszystkie strony (<all_urls>), w kompilacji E2E tylko atrapa.
  const matches = e2e ? ['http://127.0.0.1/*'] : ['<all_urls>'];
  const commands = {
    _execute_action: { suggested_key: { default: 'Alt+Shift+D' }, description: 'Pokaż dzisiejszy dzień (Danaco Too)' },
    [firefox ? '_execute_sidebar_action' : 'open-panel']: { suggested_key: { default: 'Alt+Shift+O' }, description: 'Otwórz panel rozmowy Danaco Too' },
    'ask-about-page': { suggested_key: { default: 'Alt+Shift+Y' }, description: 'Zapytaj Danaco Too o tę stronę (zaznaczenie albo treść karty)' },
    'conversation-voice': { suggested_key: { default: 'Alt+Shift+M' }, description: 'Rozmowa głosowa z Danaco Too (mikrofon w panelu)' },
  };
  const manifest = {
    manifest_version: 3,
    name: 'Danaco Too',
    short_name: 'Too',
    version: version,
    description: 'Asystent Danaco Too w panelu bocznym: rozmowa, pytania o bieżącą stronę za Twoją zgodą, dzisiejszy dzień.',
    icons: ICONS,
    action: { default_title: 'Danaco Too — dziś', default_popup: 'popup.html', default_icon: ICONS },
    permissions: ['storage', 'tabs', 'scripting', 'contextMenus', 'notifications', ...(firefox ? [] : ['sidePanel'])],
    host_permissions: matches,
    content_scripts: [{ matches: matches, js: ['content.js'], run_at: 'document_idle', all_frames: false }],
    commands: commands,
    content_security_policy: {
      extension_pages:
        `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src blob:; ` +
        `connect-src ${connections}; base-uri 'none'; form-action 'none'; object-src 'none'`,
    },
  };
  if (firefox) {
    manifest.background = { scripts: ['background.js'] };
    manifest.sidebar_action = { default_panel: 'panel.html', default_title: 'Danaco Too', default_icon: ICONS, open_at_install: false };
    manifest.browser_specific_settings = {
      gecko: { id: ID_GECKO, strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
      gecko_android: { strict_min_version: '142.0' },
    };
  } else {
    manifest.minimum_chrome_version = '137';
    manifest.background = { service_worker: 'background.js' };
    manifest.side_panel = { default_path: 'panel.html' };
  }
  return manifest;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
