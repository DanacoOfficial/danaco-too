// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/browser-adapter.ts
// Responsibility:   Implements browser-adapter.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Adapter wykonawcy oparty na API przeglądarki: nawigacja i karty przez chrome.tabs, działania w stronie (klik, wypełnienie,
 * odczyt) przez komunikat do stałego skryptu treści (chrome.tabs.sendMessage, następnie src/content.ts). Działa na aktywnej karcie okna,
 * z którego pochodzi tura (oknoId), tak jak odczyt „zapytaj o stronę”.
 */
import { activeTab } from './browser.ts';
import type { PageContext } from './context.ts';
import type { AdapterBrowser, FormField } from './executor.ts';

async function activeTabId(windowId?: number): Promise<number> {
  const tab = await activeTab(windowId);
  if (!tab || tab.id === undefined) throw new Error('Brak aktywnej karty do wykonania działania.');
  return tab.id;
}

async function sendToContent<T>(windowId: number | undefined, message: Record<string, unknown>): Promise<T> {
  const tabId = await activeTabId(windowId);
  const reply = (await chrome.tabs.sendMessage(tabId, { too: 'device', ...message })) as { ok: boolean; result?: T; error?: string } | undefined;
  if (!reply) throw new Error('Strona nie odpowiedziała (brak skryptu treści na tej karcie).');
  if (!reply.ok) throw new Error(reply.error ?? 'Działanie w stronie nie powiodło się.');
  return reply.result as T;
}

export function activeTabAdapter(windowId?: number): AdapterBrowser {
  return {
    navigate: async (url) => { await chrome.tabs.update(await activeTabId(windowId), { url }); },
    newTab: async (url) => { const k = await chrome.tabs.create({ url }); return { tabId: k.id }; },
    click: (selector) => sendToContent<boolean>(windowId, { kind: 'click', selector }),
    fill: (fields: FormField[]) => sendToContent<number>(windowId, { kind: 'fill', fields }),
    read: () => sendToContent<Partial<PageContext>>(windowId, { kind: 'read' }),
  };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
