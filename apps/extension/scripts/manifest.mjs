// Manifest V3 dla dwóch celów z jednego źródła: Chromium (Chrome, Edge) i Firefox.
// Uprawnienia minimalne: bez stałych skryptów treści, bez „tabs”, bez <all_urls>; odczyt karty wyłącznie na gest użytkownika
// (activeTab: ikona okienka, menu kontekstowe, skróty klawiszowe); stały dostęp wyłącznie do adresu rdzenia.
// Mikrofon nie wymaga uprawnienia w manifeście: zgodę daje przeglądarka (karta zgody.html), odczyt odpowiedzi — media-src blob:.

export const RDZEN_PRODUKCYJNY = 'https://too.danaco-group.pl';
export const ID_GECKO = 'too@danaco-group.pl';

const IKONY = { 16: 'ikony/icon-16.png', 32: 'ikony/icon-32.png', 48: 'ikony/icon-48.png', 128: 'ikony/icon-128.png' };

/**
 * @param {'chromium'|'firefox'} cel
 * @param {{ wersja: string, rdzen?: string, e2e?: boolean }} opcje
 */
export function zbudujManifest(cel, { wersja, rdzen = RDZEN_PRODUKCYJNY, e2e = false }) {
  const ws = rdzen.replace(/^http/, 'ws');
  const polaczenia = e2e ? `'self' ${rdzen} ${ws} http://127.0.0.1:* ws://127.0.0.1:*` : `'self' ${rdzen} ${ws}`;
  const firefox = cel === 'firefox';
  const komendy = {
    _execute_action: { suggested_key: { default: 'Alt+Shift+D' }, description: 'Pokaż dzisiejszy dzień (Danaco Too)' },
    [firefox ? '_execute_sidebar_action' : 'otworz-panel']: { suggested_key: { default: 'Alt+Shift+O' }, description: 'Otwórz panel rozmowy Danaco Too' },
    'zapytaj-o-strone': { suggested_key: { default: 'Alt+Shift+Y' }, description: 'Zapytaj Danaco Too o tę stronę (zaznaczenie albo treść karty)' },
    'rozmowa-glosowa': { suggested_key: { default: 'Alt+Shift+M' }, description: 'Rozmowa głosowa z Danaco Too (mikrofon w panelu)' },
  };
  const manifest = {
    manifest_version: 3,
    name: 'Danaco Too',
    short_name: 'Too',
    version: wersja,
    description: 'Asystent Danaco Too w panelu bocznym: rozmowa, pytania o bieżącą stronę za Twoją zgodą, dzisiejszy dzień.',
    icons: IKONY,
    action: { default_title: 'Danaco Too — dziś', default_popup: 'okienko.html', default_icon: IKONY },
    permissions: ['storage', 'activeTab', 'scripting', 'contextMenus', ...(firefox ? [] : ['sidePanel'])],
    host_permissions: e2e ? ['http://127.0.0.1/*'] : [`${rdzen}/*`],
    commands: komendy,
    content_security_policy: {
      extension_pages:
        `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src blob:; ` +
        `connect-src ${polaczenia}; base-uri 'none'; form-action 'none'; object-src 'none'`,
    },
  };
  if (firefox) {
    manifest.background = { scripts: ['tlo.js'] };
    manifest.sidebar_action = { default_panel: 'panel.html', default_title: 'Danaco Too', default_icon: IKONY, open_at_install: false };
    manifest.browser_specific_settings = {
      gecko: { id: ID_GECKO, strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
      gecko_android: { strict_min_version: '142.0' },
    };
  } else {
    manifest.minimum_chrome_version = '137';
    manifest.background = { service_worker: 'tlo.js' };
    manifest.side_panel = { default_path: 'panel.html' };
  }
  return manifest;
}
