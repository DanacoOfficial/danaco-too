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
  utworzono: number;
}

export async function zapiszOczekujace(z: Oczekujace): Promise<void> {
  await chrome.storage.session.set({ [KLUCZ_OCZEKUJACYCH]: z });
}

/** Odbiera i usuwa zlecenie (jednorazowe); starsze niż 5 minut są pomijane. */
export async function odbierzOczekujace(): Promise<Oczekujace | null> {
  const dane = await chrome.storage.session.get(KLUCZ_OCZEKUJACYCH);
  const z = dane[KLUCZ_OCZEKUJACYCH] as Oczekujace | undefined;
  if (!z) return null;
  await chrome.storage.session.remove(KLUCZ_OCZEKUJACYCH);
  return Date.now() - z.utworzono < 5 * 60_000 ? z : null;
}
