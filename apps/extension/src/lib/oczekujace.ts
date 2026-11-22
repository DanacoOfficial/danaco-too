// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Zlecenie „zapytaj o tę stronę” przekazywane z tła lub okienka do panelu przez chrome.storage.session (nie opuszcza przeglądarki).
import type { KontekstStrony } from './kontekst.ts';

export const KLUCZ_OCZEKUJACYCH = 'too-oczekujace';
export const MENU_STRONA = 'too-zapytaj-strona';
export const MENU_ZAZNACZENIE = 'too-zapytaj-zaznaczenie';

export type ZrodloZlecenia = 'menu' | 'skrot' | 'okienko' | 'panel';

export interface Oczekujace {
  id: string;
  zrodlo: ZrodloZlecenia;
  kontekst: KontekstStrony | null;
  /** Komunikat, gdy karty nie dało się odczytać (np. strona wewnętrzna przeglądarki). */
  blad?: string;
  /** Okno przeglądarki, w którym padł gest — zlecenie odbiera tylko panel tego okna (inaczej trafiłoby do panelu w innym oknie). */
  windowId?: number;
  utworzono: number;
}

export async function zapiszOczekujace(z: Oczekujace): Promise<void> {
  await chrome.storage.session.set({ [KLUCZ_OCZEKUJACYCH]: z });
}

/**
 * Odbiera i usuwa zlecenie (jednorazowe); starsze niż 5 minut są pomijane. `oknoId` to okno panelu odbierającego — zlecenie
 * z innego okna zostaje nietknięte (zabierze je panel właściwego okna). Zlecenia bez windowId (zgodność wstecz) pasują zawsze.
 */
export async function odbierzOczekujace(oknoId?: number): Promise<Oczekujace | null> {
  const dane = await chrome.storage.session.get(KLUCZ_OCZEKUJACYCH);
  const z = dane[KLUCZ_OCZEKUJACYCH] as Oczekujace | undefined;
  if (!z) return null;
  if (z.windowId !== undefined && oknoId !== undefined && z.windowId !== oknoId) return null;
  await chrome.storage.session.remove(KLUCZ_OCZEKUJACYCH);
  return Date.now() - z.utworzono < 5 * 60_000 ? z : null;
}
