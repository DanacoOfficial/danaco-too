// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/capture.ts
// Responsibility:   Implements capture.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Odczyt karty WYŁĄCZNIE na gest użytkownika przez activeTab (ikona okienka, menu kontekstowe, skrót klawiszowy,
 * otwarcie panelu skrótem). Rozszerzenie nie ma stałego dostępu do stron ani skryptów treści; wstrzykiwana funkcja
 * tylko czyta tekst, nic nie wysyła. Wysyłka do rdzenia następuje dopiero po zgodzie w panelu.
 */
import { LIMITS, sanitizeContext, sanitizeText, type PageContext } from './context.ts';
import { E2E } from './environment.ts';
import { readSearchResults, sanitizeResults, searchPage } from './search.ts';

/** Funkcja wykonuje się w karcie i zwraca: tytuł, adres, zaznaczenie i widoczny tekst. */
function readPage(): Partial<PageContext> {
  const selection = String(getSelection() ?? '');
  const content = document.body ? document.body.innerText : '';
  return { title: document.title, address: location.href, selection, content };
}

/** Funkcja dokłada wyniki wyszukiwania, gdy adres karty jest stroną wyników; błąd odczytu wyników zostawia samą treść strony. */
async function addSearchResults(tabId: number, context: PageContext): Promise<void> {
  const page = searchPage(context.address, E2E);
  if (!page) return;
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: readSearchResults });
    const results = sanitizeResults(result?.result);
    if (results.length) context.search = { engine: page.engine, query: page.query, results };
  } catch {
    // Strona wyników bez dostępu do wyników zostaje zwykłą stroną: treść i zaznaczenie są już odczytane.
  }
}

export class ReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReadError';
  }
}

const INTERNAL = /^(chrome|edge|about|moz-extension|chrome-extension|view-source|devtools|resource|file):/i;

export const GESTURE_HINT = 'Przejdź na stronę i naciśnij Alt+Shift+Y albo wybierz „Zapytaj Danaco Too o tę stronę” z menu kontekstowego — przeglądarka udostępni wtedy rozszerzeniu tylko tę jedną kartę.';

/** Odczytuje kartę; `reserve` — dane z menu kontekstowego (zaznaczenie, adres) na wypadek strony bez dostępu. */
export async function readTab(tab: chrome.tabs.Tab | undefined, margin?: Partial<PageContext>): Promise<PageContext> {
  if (!tab || tab.id === undefined) throw new ReadError('Brak aktywnej karty do odczytu.');
  if (tab.url && INTERNAL.test(tab.url)) throw new ReadError('Stron wewnętrznych przeglądarki nie można odczytać. Przejdź na zwykłą stronę.');
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPage });
    const context = sanitizeContext((result?.result ?? null) as Partial<PageContext> | null);
    // Zaznaczenie w iframe albo w polu formularza (input/textarea) nie trafia do getSelection() dokumentu głównego, więc
    // odczyt wraca bez zaznaczenia. Menu kontekstowe zna jednak zaznaczony tekst (zapas.zaznaczenie) — użyj go wtedy.
    if (!context.selection && margin?.selection) context.selection = sanitizeText(margin.selection, LIMITS.selection);
    if (!context.address && !context.content && !context.selection) throw new ReadError('Strona nie zwróciła treści.');
    await addSearchResults(tab.id, context);
    return context;
  } catch (error) {
    if (margin && (margin.selection || margin.address)) return sanitizeContext(margin);
    if (error instanceof ReadError) throw error;
    throw new ReadError(`Rozszerzenie nie ma teraz dostępu do tej karty. ${GESTURE_HINT}`);
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
