// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/pending.ts
// Responsibility:   Implements pending.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Zlecenie „zapytaj o tę stronę” przekazywane z tła lub okienka do panelu przez chrome.storage.session (nie opuszcza przeglądarki).
import type { PageContext } from './context.ts';

export const PENDING_KEY = 'too-pending';
export const MENU_PAGE = 'too-ask-page';
export const MENU_SELECTION = 'too-ask-selection';

export type OrderSource = 'menu' | 'shortcut' | 'popup' | 'panel';

export interface Pending {
  id: string;
  source: OrderSource;
  context: PageContext | null;
  /** Komunikat, gdy karty nie dało się odczytać (np. strona wewnętrzna przeglądarki). */
  error?: string;
  /** Okno przeglądarki, w którym padł gest — zlecenie odbiera tylko panel tego okna (inaczej trafiłoby do panelu w innym oknie). */
  windowId?: number;
  createdAt: number;
}

export async function savePending(z: Pending): Promise<void> {
  await chrome.storage.session.set({ [PENDING_KEY]: z });
}

/**
 * Odbiera i usuwa zlecenie (jednorazowe); starsze niż 5 minut są pomijane. `windowId` to okno panelu odbierającego — zlecenie
 * z innego okna zostaje nietknięte (zabierze je panel właściwego okna). Zlecenia bez windowId (zgodność wstecz) pasują zawsze.
 */
export async function takePending(windowId?: number): Promise<Pending | null> {
  const data = await chrome.storage.session.get(PENDING_KEY);
  const z = data[PENDING_KEY] as Pending | undefined;
  if (!z) return null;
  if (z.windowId !== undefined && windowId !== undefined && z.windowId !== windowId) return null;
  await chrome.storage.session.remove(PENDING_KEY);
  return Date.now() - z.createdAt < 5 * 60_000 ? z : null;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
