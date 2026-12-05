// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/task.ts
// Responsibility:   Implements task.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Zlecenie „zapytaj o tę stronę”: odczyt karty (activeTab z gestu) i przekazanie do panelu przez chrome.storage.session.
// Do rdzenia nic nie wychodzi, dopóki użytkownik nie zgodzi się w panelu.
import { LIMITS, sanitizeText } from './context.ts';
import { savePending, type OrderSource } from './pending.ts';
import { ReadError, readTab } from './capture.ts';

export async function submitQuery(tab: chrome.tabs.Tab | undefined, source: OrderSource, selectionFromMenu?: string): Promise<void> {
  const margin = selectionFromMenu ? { selection: sanitizeText(selectionFromMenu, LIMITS.selection), address: tab?.url ?? '', title: tab?.title ?? '' } : undefined;
  const windowId = tab?.windowId;
  try {
    const context = await readTab(tab, margin);
    await savePending({ id: crypto.randomUUID(), source, context, windowId, createdAt: Date.now() });
  } catch (e) {
    await savePending({ id: crypto.randomUUID(), source, context: null, error: e instanceof ReadError ? e.message : 'Nie udało się odczytać strony.', windowId, createdAt: Date.now() });
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
