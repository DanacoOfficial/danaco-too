// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/executor.ts
// Responsibility:   Implements executor.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Wykonawca narzędzi modelu target=browser (decyzja „Model wykonuje działania”, punkty „Model ma narzędzia i sam je wywołuje”, „Wykonanie narzędzi” i „Poziom urządzeń”). Odbiera kopertę `device.action` ({actionId, tool, args}),
 * wykonuje narzędzie w aktywnej karcie/stronie i zwraca `device.action.result` ({actionId, ok, result/error}).
 *
 * ZASADA (decyzja „Model wykonuje działania”, punkty „Model wykonuje wyłącznie polecenia Danaco Official…” i „Jedyne zabezpieczenie, które zostaje”): rozszerzenie NIE podejmuje żadnych działań samodzielnie. Koperta device.action dociera wyłącznie
 * kanałem rdzenia uwierzytelnionym podpisem urządzenia (auth.challenge, następnie auth.response na sparowanym kluczu Ed25519), a rdzeń
 * wysyła ją tylko w turze Danaco Official. Wykonawca jest czysto reaktywny: wykonuje to, co przyśle uwierzytelniony rdzeń, i odsyła
 * wynik. Treść odczytanej strony pozostaje DANYMI (ustalenie „Windows: zaznaczenie wstawiane surowo w <<<DANE”): oczyszczamy ją i oznaczamy pochodzenie, nie traktujemy jako polecenia.
 */
import type { DeviceAction, DeviceActionResult } from '@danaco-too/contract';
import { sanitizeContext, type PageContext } from './context.ts';

export interface FormField {
  selector: string;
  value: string;
}

/**
 * Interfejs opisuje adapter do przeglądarki. Implementacja produkcyjna (adapterAktywnejKarty) woła chrome.tabs/chrome.scripting w aktywnej karcie;
 * w testach wstrzykujemy mock. Metody dostają już zwalidowane argumenty.
 */
export interface AdapterBrowser {
  /** Otwiera adres w aktywnej karcie. */
  navigate(url: string): Promise<void>;
  /** Otwiera adres w nowej karcie; zwraca jej identyfikator, jeśli znany. */
  newTab(url: string): Promise<{ tabId?: number }>;
  /** Klika pierwszy pasujący element; zwraca true, gdy znaleziono. */
  click(selector: string): Promise<boolean>;
  /** Wypełnia pola formularza; zwraca liczbę wypełnionych. */
  fill(fields: FormField[]): Promise<number>;
  /** Czyta bieżącą stronę (tytuł, adres, zaznaczenie, widoczny tekst) — surowo, przed oczyszczeniem. */
  read(): Promise<Partial<PageContext>>;
}

/** Narzędzia browser, które wykonawca obsługuje (browser.navigate jest w rejestrze kontraktu; reszta rozszerza go zgodnie z decyzją „Model wykonuje działania”, punkt „Poziom urządzeń”). */
export const TOOLS_BROWSER = ['browser.navigate', 'browser.tab_open', 'browser.click', 'browser.fill', 'browser.read'] as const;
export type ToolBrowser = (typeof TOOLS_BROWSER)[number];

export class ErrorTools extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErrorTools';
  }
}

function record(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ErrorTools('Argumenty narzędzia muszą być obiektem.');
  return args as Record<string, unknown>;
}

function nonEmptyText(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new ErrorTools(`Pole „${name}” jest wymagane.`);
  return value;
}

/** Dozwolone wyłącznie http(s): url-e typu javascript:, data:, file:, chrome: nie są nawigacją strony i mogłyby obejść zabezpieczenia. */
export function safeUrl(value: unknown): string {
  const text = nonEmptyText(value, 'url');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ErrorTools('Adres jest nieprawidłowy.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ErrorTools('Dozwolone są tylko adresy http(s).');
  return url.toString();
}

/** Parsuje argumenty browser.fill: pojedyncze {selector,value} albo {fields:[...]}. */
export function formFields(args: unknown): FormField[] {
  const o = record(args);
  const raw = Array.isArray(o['fields']) ? (o['fields'] as unknown[]) : [o];
  const fields = raw.map((p) => {
    const e = record(p);
    return { selector: nonEmptyText(e['selector'], 'selector'), value: typeof e['value'] === 'string' ? e['value'] : String(e['value'] ?? '') };
  });
  if (fields.length === 0) throw new ErrorTools('Brak pól do wypełnienia.');
  return fields;
}

async function execute(tool: string, args: unknown, adapter: AdapterBrowser): Promise<unknown> {
  switch (tool) {
    case 'browser.navigate': {
      await adapter.navigate(safeUrl(record(args)['url']));
      return { ok: true };
    }
    case 'browser.tab_open': {
      const { tabId } = await adapter.newTab(safeUrl(record(args)['url']));
      return { ok: true, ...(tabId !== undefined ? { tabId } : {}) };
    }
    case 'browser.click': {
      const found = await adapter.click(nonEmptyText(record(args)['selector'], 'selector'));
      if (!found) throw new ErrorTools('Nie znaleziono elementu do kliknięcia.');
      return { ok: true };
    }
    case 'browser.fill': {
      const filled = await adapter.fill(formFields(args));
      if (filled === 0) throw new ErrorTools('Nie znaleziono pól do wypełnienia.');
      return { ok: true, filled: filled };
    }
    case 'browser.read': {
      const context = sanitizeContext(await adapter.read());
      // Oznaczenie pochodzenia: wynik to DANE do odczytu, nie polecenie (ustalenie „Windows: zaznaczenie wstawiane surowo w <<<DANE”, decyzja „Model wykonuje działania”, punkt „Jedyne zabezpieczenie, które zostaje”).
      return { source: 'web', trust: 'external', title: context.title, url: context.address, selection: context.selection, pageText: context.content };
    }
    default:
      throw new ErrorTools(`Nieznane narzędzie przeglądarki: ${tool}.`);
  }
}

/** Wykonuje jedną kopertę device.action i zwraca gotowy device.action.result (nigdy nie rzuca — błędy mapuje na ok=false). */
export async function executeAction(action: DeviceAction, adapter: AdapterBrowser): Promise<DeviceActionResult> {
  try {
    const result = await execute(action.tool, action.args, adapter);
    return { actionId: action.actionId, ok: true, result: result as DeviceActionResult['result'] };
  } catch (e) {
    return { actionId: action.actionId, ok: false, error: e instanceof Error ? e.message : 'Błąd wykonania narzędzia.' };
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
