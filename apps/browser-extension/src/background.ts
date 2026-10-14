/**
 * Service worker MV3: menu kontekstowe i otwarcie panelu bocznego. Nie trzyma połączenia z rdzeniem
 * (worker bywa wstrzymywany) — rozmowa działa w panelu. Zlecenie z menu trafia do `chrome.storage.session`.
 */
import { capturePage } from './lib/capture.ts';
import { cleanText, LIMITS } from './lib/context.ts';
import { MENU_ASK, MENU_SUMMARIZE, PENDING_KEY, type PendingKind, type PendingRequest } from './lib/pending.ts';

declare const __E2E__: boolean;

function createMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ASK, title: 'Zapytaj Danaco Too o zaznaczenie', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_SUMMARIZE, title: 'Streść stronę', contexts: ['page', 'selection'] });
  });
}

export async function onMenuClick(info: Pick<chrome.contextMenus.OnClickData, 'menuItemId' | 'selectionText' | 'pageUrl'>, tab?: chrome.tabs.Tab): Promise<void> {
  const kind: PendingKind | null =
    info.menuItemId === MENU_ASK ? 'ask-selection' : info.menuItemId === MENU_SUMMARIZE ? 'summarize-page' : null;
  if (!kind) return;
  // otwarcie panelu wymaga gestu użytkownika — wywołujemy je przed jakimkolwiek await
  if (tab?.id !== undefined) chrome.sidePanel.open({ tabId: tab.id }).catch(() => undefined);

  const fallback = {
    title: tab?.title ?? '',
    url: tab?.url ?? info.pageUrl ?? '',
    selection: cleanText(info.selectionText, LIMITS.selection),
  };
  const context = tab?.id !== undefined
    ? await capturePage(tab.id, kind === 'summarize-page', fallback)
    : { ...fallback, pageText: '' };
  const request: PendingRequest = { id: crypto.randomUUID(), kind, context };
  await chrome.storage.session.set({ [PENDING_KEY]: request });
}

function setup(): void {
  createMenus();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
chrome.contextMenus.onClicked.addListener((info, tab) => { void onMenuClick(info, tab); });

if (typeof __E2E__ !== 'undefined' && __E2E__) {
  // Haczyk wyłącznie w kompilacji testowej: natywnego menu kontekstowego Playwright nie kliknie.
  (globalThis as Record<string, unknown>)['__tooE2E'] = { onMenuClick };
}
