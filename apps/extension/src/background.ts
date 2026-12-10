// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/background.ts
// Responsibility:   Implements background.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Tło rozszerzenia (service worker w Chromium, skrypt tła w Firefoksie): menu kontekstowe i skróty klawiszowe.
 * Nie trzyma połączenia z rdzeniem (worker bywa wstrzymywany) — rozmowa żyje w panelu. Zlecenie „zapytaj o tę stronę”
 * odczytuje kartę dzięki activeTab z gestu użytkownika i trafia do panelu przez chrome.storage.session; do rdzenia
 * nic nie wychodzi, dopóki użytkownik nie zgodzi się w panelu.
 */
import { MENU_PAGE, MENU_SELECTION } from './lib/pending.ts';
import { WINDOW_KEY } from './lib/window.ts';
import { VOICE_START_KEY } from './lib/signals.ts';
import { migrateLegacyStorage, openPanel } from './lib/browser.ts';
import { E2E } from './lib/environment.ts';
import { submitQuery } from './lib/task.ts';

function createMenu(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_PAGE, title: 'Zapytaj Danaco Too o tę stronę', contexts: ['page', 'link', 'image'] });
    chrome.contextMenus.create({ id: MENU_SELECTION, title: 'Zapytaj Danaco Too o zaznaczenie', contexts: ['selection'] });
  });
}

export function onMenu(info: Pick<chrome.contextMenus.OnClickData, 'menuItemId' | 'selectionText'>, tab?: chrome.tabs.Tab): Promise<void> {
  if (info.menuItemId !== MENU_PAGE && info.menuItemId !== MENU_SELECTION) return Promise.resolve();
  void openPanel(tab?.windowId); // Wywołanie następuje przed jakimkolwiek await, bo tego wymaga gest użytkownika.
  return submitQuery(tab, 'menu', info.menuItemId === MENU_SELECTION ? info.selectionText : undefined);
}

/** Okno odłączone panelu (znane synchronicznie — decyzja o panelu bocznym zapada w geście, przed await). */
let detachedWindow: number | undefined;
void chrome.storage.session.get(WINDOW_KEY).then((z) => { detachedWindow = typeof z[WINDOW_KEY] === 'number' ? z[WINDOW_KEY] : undefined; }).catch(() => undefined);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && WINDOW_KEY in changes) detachedWindow = typeof changes[WINDOW_KEY]?.newValue === 'number' ? changes[WINDOW_KEY].newValue : undefined;
});

/** Skrót rozmowy głosowej otwiera okno odłączone (gdy jest otwarte) albo panel boczny, a potem wysyła do panelu sygnał startu nagrywania. */
function voiceConversation(windowId?: number): Promise<void> {
  const appWindow = detachedWindow;
  const panel = appWindow === undefined ? openPanel(windowId) : chrome.windows.update(appWindow, { focused: true }).then(() => undefined, () => undefined);
  return panel.then(() => chrome.storage.session.set({ [VOICE_START_KEY]: Date.now() }));
}

export function onCommand(command: string, tab?: chrome.tabs.Tab): Promise<void> {
  if (command === 'open-panel') return openPanel(tab?.windowId);
  if (command === 'conversation-voice') return voiceConversation(tab?.windowId);
  if (command === 'ask-about-page') {
    void openPanel(tab?.windowId);
    return submitQuery(tab, 'shortcut');
  }
  return Promise.resolve();
}

chrome.runtime.onInstalled.addListener(() => {
  createMenu();
  void migrateLegacyStorage().catch(() => undefined);
});
chrome.runtime.onStartup.addListener(createMenu);
chrome.contextMenus.onClicked.addListener((info, tab) => { void onMenu(info, tab); });
chrome.commands.onCommand.addListener((command, tab) => { void onCommand(command, tab); });
chrome.windows.onRemoved.addListener((id) => {
  void chrome.storage.session.get(WINDOW_KEY).then((z) => { if (z[WINDOW_KEY] === id) return chrome.storage.session.remove(WINDOW_KEY); return undefined; });
});

// Warunek na stałej kompilacji (esbuild define), nie na wyeksportowanej stałej: minifikator usuwa blok w paczce produkcyjnej razem z nazwą haczyka.
declare const __E2E__: boolean | undefined;
if (typeof __E2E__ !== 'undefined' && __E2E__) {
  // Haczyk wyłącznie w kompilacji testowej: natywnego menu ani skrótu Playwright nie wywoła.
  (globalThis as Record<string, unknown>)['__tooE2E'] = { onMenu, onCommand };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
