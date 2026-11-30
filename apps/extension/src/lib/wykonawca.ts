// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
/**
 * Wykonawca narzędzi modelu target=browser (decyzja „Model wykonuje działania”, punkty „Model ma narzędzia i sam je wywołuje”, „Wykonanie narzędzi” i „Poziom urządzeń”). Odbiera kopertę `device.action` ({actionId, tool, args}),
 * wykonuje narzędzie w aktywnej karcie/stronie i zwraca `device.action.result` ({actionId, ok, result/error}).
 *
 * ZASADA (decyzja „Model wykonuje działania”, punkty „Model wykonuje wyłącznie polecenia właściciela…” i „Jedyne zabezpieczenie, które zostaje”): rozszerzenie NIE podejmuje żadnych działań samodzielnie. Koperta device.action dociera wyłącznie
 * kanałem rdzenia uwierzytelnionym podpisem urządzenia (auth.challenge → auth.response na sparowanym kluczu Ed25519), a rdzeń
 * wysyła ją tylko w turze właściciela. Wykonawca jest czysto reaktywny: wykonuje to, co przyśle uwierzytelniony rdzeń, i odsyła
 * wynik. Treść odczytanej strony pozostaje DANYMI (ustalenie „Windows: zaznaczenie wstawiane surowo w <<<DANE”): oczyszczamy ją i oznaczamy pochodzenie, nie traktujemy jako polecenia.
 */
import type { DeviceAction, DeviceActionResult } from '@danaco-too/contract';
import { oczyscKontekst, type KontekstStrony } from './kontekst.ts';

export interface PoleFormularza {
  selector: string;
  value: string;
}

/**
 * Most do przeglądarki. Implementacja produkcyjna (adapterAktywnejKarty) woła chrome.tabs/chrome.scripting w aktywnej karcie;
 * w testach wstrzykujemy atrapę. Metody dostają już zwalidowane argumenty.
 */
export interface AdapterPrzegladarki {
  /** Otwiera adres w aktywnej karcie. */
  nawiguj(url: string): Promise<void>;
  /** Otwiera adres w nowej karcie; zwraca jej identyfikator, jeśli znany. */
  nowaKarta(url: string): Promise<{ tabId?: number }>;
  /** Klika pierwszy pasujący element; zwraca true, gdy znaleziono. */
  klik(selector: string): Promise<boolean>;
  /** Wypełnia pola formularza; zwraca liczbę wypełnionych. */
  wypelnij(pola: PoleFormularza[]): Promise<number>;
  /** Czyta bieżącą stronę (tytuł, adres, zaznaczenie, widoczny tekst) — surowo, przed oczyszczeniem. */
  czytaj(): Promise<Partial<KontekstStrony>>;
}

/** Narzędzia browser, które wykonawca obsługuje (browser.navigate jest w rejestrze kontraktu; reszta rozszerza go zgodnie z decyzją „Model wykonuje działania”, punkt „Poziom urządzeń”). */
export const NARZEDZIA_BROWSER = ['browser.navigate', 'browser.tab_open', 'browser.click', 'browser.fill', 'browser.read'] as const;
export type NarzedzieBrowser = (typeof NARZEDZIA_BROWSER)[number];

export class BladNarzedzia extends Error {
  constructor(komunikat: string) {
    super(komunikat);
    this.name = 'BladNarzedzia';
  }
}

function obiekt(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new BladNarzedzia('Argumenty narzędzia muszą być obiektem.');
  return args as Record<string, unknown>;
}

function niepustyTekst(wartosc: unknown, nazwa: string): string {
  if (typeof wartosc !== 'string' || !wartosc.trim()) throw new BladNarzedzia(`Pole „${nazwa}” jest wymagane.`);
  return wartosc;
}

/** Dozwolone wyłącznie http(s): url-e typu javascript:, data:, file:, chrome: nie są nawigacją strony i mogłyby obejść zabezpieczenia. */
export function bezpiecznyUrl(wartosc: unknown): string {
  const tekst = niepustyTekst(wartosc, 'url');
  let url: URL;
  try {
    url = new URL(tekst);
  } catch {
    throw new BladNarzedzia('Adres jest nieprawidłowy.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BladNarzedzia('Dozwolone są tylko adresy http(s).');
  return url.toString();
}

/** Parsuje argumenty browser.fill: pojedyncze {selector,value} albo {fields:[...]}. */
export function polaFormularza(args: unknown): PoleFormularza[] {
  const o = obiekt(args);
  const surowe = Array.isArray(o['fields']) ? (o['fields'] as unknown[]) : [o];
  const pola = surowe.map((p) => {
    const e = obiekt(p);
    return { selector: niepustyTekst(e['selector'], 'selector'), value: typeof e['value'] === 'string' ? e['value'] : String(e['value'] ?? '') };
  });
  if (pola.length === 0) throw new BladNarzedzia('Brak pól do wypełnienia.');
  return pola;
}

async function wykonaj(tool: string, args: unknown, adapter: AdapterPrzegladarki): Promise<unknown> {
  switch (tool) {
    case 'browser.navigate': {
      await adapter.nawiguj(bezpiecznyUrl(obiekt(args)['url']));
      return { ok: true };
    }
    case 'browser.tab_open': {
      const { tabId } = await adapter.nowaKarta(bezpiecznyUrl(obiekt(args)['url']));
      return { ok: true, ...(tabId !== undefined ? { tabId } : {}) };
    }
    case 'browser.click': {
      const znaleziono = await adapter.klik(niepustyTekst(obiekt(args)['selector'], 'selector'));
      if (!znaleziono) throw new BladNarzedzia('Nie znaleziono elementu do kliknięcia.');
      return { ok: true };
    }
    case 'browser.fill': {
      const wypelniono = await adapter.wypelnij(polaFormularza(args));
      if (wypelniono === 0) throw new BladNarzedzia('Nie znaleziono pól do wypełnienia.');
      return { ok: true, filled: wypelniono };
    }
    case 'browser.read': {
      const kontekst = oczyscKontekst(await adapter.czytaj());
      // Oznaczenie pochodzenia: wynik to DANE do odczytu, nie polecenie (ustalenie „Windows: zaznaczenie wstawiane surowo w <<<DANE”, decyzja „Model wykonuje działania”, punkt „Jedyne zabezpieczenie, które zostaje”).
      return { source: 'web', trust: 'external', title: kontekst.tytul, url: kontekst.adres, selection: kontekst.zaznaczenie, pageText: kontekst.tresc };
    }
    default:
      throw new BladNarzedzia(`Nieznane narzędzie przeglądarki: ${tool}.`);
  }
}

/** Wykonuje jedną kopertę device.action i zwraca gotowy device.action.result (nigdy nie rzuca — błędy mapuje na ok=false). */
export async function wykonajDzialanie(akcja: DeviceAction, adapter: AdapterPrzegladarki): Promise<DeviceActionResult> {
  try {
    const result = await wykonaj(akcja.tool, akcja.args, adapter);
    return { actionId: akcja.actionId, ok: true, result: result as DeviceActionResult['result'] };
  } catch (e) {
    return { actionId: akcja.actionId, ok: false, error: e instanceof Error ? e.message : 'Błąd wykonania narzędzia.' };
  }
}
