// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
/**
 * Tło rozszerzenia (service worker w Chromium, skrypt tła w Firefoksie): menu kontekstowe i skróty klawiszowe.
 * Nie trzyma połączenia z rdzeniem (worker bywa wstrzymywany) — rozmowa żyje w panelu. Zlecenie „zapytaj o tę stronę”
 * odczytuje kartę dzięki activeTab z gestu użytkownika i trafia do panelu przez chrome.storage.session; do rdzenia
 * nic nie wychodzi, dopóki użytkownik nie zgodzi się w panelu.
 */
import { MENU_STRONA, MENU_ZAZNACZENIE } from './lib/oczekujace.ts';
import { KLUCZ_OKNA } from './lib/okno.ts';
import { KLUCZ_STARTU_GLOSU } from './lib/sygnaly.ts';
import { otworzPanel } from './lib/przegladarka.ts';
import { E2E } from './lib/srodowisko.ts';
import { zlecZapytanie } from './lib/zlecenie.ts';

function utworzMenu(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_STRONA, title: 'Zapytaj Danaco Too o tę stronę', contexts: ['page', 'link', 'image'] });
    chrome.contextMenus.create({ id: MENU_ZAZNACZENIE, title: 'Zapytaj Danaco Too o zaznaczenie', contexts: ['selection'] });
  });
}

export function naMenu(info: Pick<chrome.contextMenus.OnClickData, 'menuItemId' | 'selectionText'>, karta?: chrome.tabs.Tab): Promise<void> {
  if (info.menuItemId !== MENU_STRONA && info.menuItemId !== MENU_ZAZNACZENIE) return Promise.resolve();
  void otworzPanel(karta?.windowId); // przed jakimkolwiek await — wymóg gestu użytkownika
  return zlecZapytanie(karta, 'menu', info.menuItemId === MENU_ZAZNACZENIE ? info.selectionText : undefined);
}

/** Okno odłączone panelu (znane synchronicznie — decyzja o panelu bocznym zapada w geście, przed await). */
let oknoOdlaczone: number | undefined;
void chrome.storage.session.get(KLUCZ_OKNA).then((z) => { oknoOdlaczone = typeof z[KLUCZ_OKNA] === 'number' ? z[KLUCZ_OKNA] : undefined; }).catch(() => undefined);
chrome.storage.onChanged.addListener((zmiany, obszar) => {
  if (obszar === 'session' && KLUCZ_OKNA in zmiany) oknoOdlaczone = typeof zmiany[KLUCZ_OKNA]?.newValue === 'number' ? zmiany[KLUCZ_OKNA].newValue : undefined;
});

/** Skrót rozmowy głosowej: okno odłączone (gdy otwarte) albo panel boczny, potem sygnał startu nagrywania dla panelu. */
function rozmowaGlosowa(oknoId?: number): Promise<void> {
  const okno = oknoOdlaczone;
  const panel = okno === undefined ? otworzPanel(oknoId) : chrome.windows.update(okno, { focused: true }).then(() => undefined, () => undefined);
  return panel.then(() => chrome.storage.session.set({ [KLUCZ_STARTU_GLOSU]: Date.now() }));
}

export function naKomende(komenda: string, karta?: chrome.tabs.Tab): Promise<void> {
  if (komenda === 'otworz-panel') return otworzPanel(karta?.windowId);
  if (komenda === 'rozmowa-glosowa') return rozmowaGlosowa(karta?.windowId);
  if (komenda === 'zapytaj-o-strone') {
    void otworzPanel(karta?.windowId);
    return zlecZapytanie(karta, 'skrot');
  }
  return Promise.resolve();
}

chrome.runtime.onInstalled.addListener(utworzMenu);
chrome.runtime.onStartup.addListener(utworzMenu);
chrome.contextMenus.onClicked.addListener((info, karta) => { void naMenu(info, karta); });
chrome.commands.onCommand.addListener((komenda, karta) => { void naKomende(komenda, karta); });
chrome.windows.onRemoved.addListener((id) => {
  void chrome.storage.session.get(KLUCZ_OKNA).then((z) => { if (z[KLUCZ_OKNA] === id) return chrome.storage.session.remove(KLUCZ_OKNA); return undefined; });
});

if (E2E) {
  // Haczyk wyłącznie w kompilacji testowej: natywnego menu ani skrótu Playwright nie wywoła.
  (globalThis as Record<string, unknown>)['__tooE2E'] = { naMenu, naKomende };
}
