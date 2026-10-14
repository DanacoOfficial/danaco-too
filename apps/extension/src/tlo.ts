/**
 * Tło rozszerzenia (service worker w Chromium, skrypt tła w Firefoksie): menu kontekstowe i skróty klawiszowe.
 * Nie trzyma połączenia z rdzeniem (worker bywa wstrzymywany) — rozmowa żyje w panelu. Zlecenie „zapytaj o tę stronę”
 * odczytuje kartę dzięki activeTab z gestu użytkownika i trafia do panelu przez chrome.storage.session; do rdzenia
 * nic nie wychodzi, dopóki użytkownik nie zgodzi się w panelu.
 */
import { MENU_STRONA, MENU_ZAZNACZENIE } from './lib/oczekujace.ts';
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

export function naKomende(komenda: string, karta?: chrome.tabs.Tab): Promise<void> {
  if (komenda === 'otworz-panel') return otworzPanel(karta?.windowId);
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

if (E2E) {
  // Haczyk wyłącznie w kompilacji testowej: natywnego menu ani skrótu Playwright nie wywoła.
  (globalThis as Record<string, unknown>)['__tooE2E'] = { naMenu, naKomende };
}
