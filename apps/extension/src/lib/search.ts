// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/search.ts
// Responsibility:   Recognizes search result pages and reads their results as page data.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Moduł obsługuje podsumowania obok wyników wyszukiwania (ADR-0003). Rozszerzenie rozpoznaje stronę wyników po adresie, a wyniki
 * odczytuje dopiero na gest użytkownika (ten sam odczyt karty co „zapytaj o tę stronę”). Wyniki są DANYMI: trafiają do
 * rdzenia w bloku `EXTERNAL-DATA` po zgodzie w panelu, a podsumowanie wraca do karty obok wyników w zamkniętym shadow DOM.
 */
import { sanitizeText } from './context.ts';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export const RESULT_LIMITS = { count: 8, title: 200, url: 500, snippet: 400, query: 300 } as const;

interface Engine {
  name: string;
  host: RegExp;
  path: RegExp;
  parameter: string;
}

// Wyszukiwarki rozpoznawane po hoście i ścieżce; zapytanie jest w parametrze adresu.
const ENGINES: Engine[] = [
  { name: 'Google', host: /(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/, path: /^\/search$/, parameter: 'q' },
  { name: 'Bing', host: /(^|\.)bing\.com$/, path: /^\/search$/, parameter: 'q' },
  { name: 'DuckDuckGo', host: /(^|\.)duckduckgo\.com$/, path: /^\/$/, parameter: 'q' },
  { name: 'Brave', host: /^search\.brave\.com$/, path: /^\/search$/, parameter: 'q' },
  { name: 'Startpage', host: /(^|\.)startpage\.com$/, path: /^\/(sp|do)\/search$/, parameter: 'query' },
  { name: 'Ecosia', host: /(^|\.)ecosia\.org$/, path: /^\/search$/, parameter: 'q' },
];

// Kompilacja testowa rozpoznaje stronę wyników mock na 127.0.0.1 (jedyny host skryptu treści w trybie E2E).
const TEST_ENGINE: Engine = { name: 'Mock', host: /^127\.0\.0\.1$/, path: /^\/search$/, parameter: 'q' };

/** Funkcja zwraca nazwę wyszukiwarki i zapytanie, gdy adres jest stroną wyników; w pozostałych przypadkach zwraca null. */
export function searchPage(address: string, test = false): { engine: string; query: string } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && !(test && url.protocol === 'http:')) return null;
  for (const engine of test ? [...ENGINES, TEST_ENGINE] : ENGINES) {
    if (!engine.host.test(url.hostname) || !engine.path.test(url.pathname)) continue;
    const query = sanitizeText(url.searchParams.get(engine.parameter) ?? '', RESULT_LIMITS.query);
    return query ? { engine: engine.name, query } : null;
  }
  return null;
}

/** Funkcja oczyszcza wyniki odczytane ze strony: tylko adresy http(s), bez powtórzeń, z limitami długości i liczby. */
export function sanitizeResults(raw: unknown): SearchResult[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const results: SearchResult[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const url = sanitizeText(r['url'], RESULT_LIMITS.url);
    const title = sanitizeText(r['title'], RESULT_LIMITS.title);
    if (!/^https?:\/\//i.test(url) || !title || seen.has(url)) continue;
    seen.add(url);
    results.push({ title, url, snippet: sanitizeText(r['snippet'], RESULT_LIMITS.snippet) });
    if (results.length >= RESULT_LIMITS.count) break;
  }
  return results;
}

/**
 * Funkcja wykonuje się w karcie (chrome.scripting.executeScript), więc nie korzysta z niczego spoza własnego ciała.
 * Wynik organiczny to odnośnik z nagłówkiem h2 albo h3; opis to tekst kontenera wyniku bez tytułu. Reklamy oznaczone
 * atrybutami `data-text-ad` (Google) i klasą `b_ad` (Bing) są pomijane.
 */
export function readSearchResults(): { title: string; url: string; snippet: string }[] {
  const results: { title: string; url: string; snippet: string }[] = [];
  const headings = Array.from(document.querySelectorAll('main h2, main h3, #search h3, #b_results h2, [data-testid="result"] h2, .result h2, h2, h3'));
  for (const heading of headings) {
    const link = heading.closest('a[href]') ?? heading.querySelector('a[href]');
    if (!(link instanceof HTMLAnchorElement)) continue;
    if (link.closest('[data-text-ad], .b_ad, [aria-label="Reklamy"], [aria-label="Ads"]')) continue;
    const container = link.closest('[data-testid="result"], li.b_algo, .g, .result, article, li') ?? link.parentElement;
    const title = (heading.textContent ?? '').trim();
    const whole = (container?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const snippet = whole.replace(title, '').trim().slice(0, 600);
    results.push({ title, url: link.href, snippet });
    if (results.length >= 20) break;
  }
  return results;
}

export const SEARCH_QUESTION = 'Podsumuj wyniki wyszukiwania: odpowiedz na zapytanie i wskaż najlepsze źródła.';

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
