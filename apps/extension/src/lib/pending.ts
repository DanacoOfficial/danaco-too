// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Zlecenie „zapytaj o tę stronę” przekazywane z tła lub okienka do panelu przez chrome.storage.session (nie opuszcza przeglądarki).
import type { PageContext } from './context.ts';

export const PENDING_KEY = 'too-oczekujace';
export const MENU_PAGE = 'too-zapytaj-strona';
export const MENU_SELECTION = 'too-zapytaj-zaznaczenie';

export type OrderSource = 'menu' | 'skrot' | 'okienko' | 'panel';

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
 * Odbiera i usuwa zlecenie (jednorazowe); starsze niż 5 minut są pomijane. `oknoId` to okno panelu odbierającego — zlecenie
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
