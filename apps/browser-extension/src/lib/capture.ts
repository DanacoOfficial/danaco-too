/** Odczyt kontekstu karty NA ŻĄDANIE użytkownika (kliknięcie ikony, menu kontekstowe, przycisk w panelu). */
import { sanitizeContext, type PageContext } from './context.ts';

declare const __E2E__: boolean;

/** Wstrzykiwana do karty; nic nie wysyła — zwraca tylko tekst, który rozszerzenie oznaczy jako dane. */
function readPage(withText: boolean): Partial<PageContext> {
  return {
    title: document.title,
    url: location.href,
    selection: String(getSelection() ?? ''),
    pageText: withText ? (document.body?.innerText ?? '') : '',
  };
}

/** Łączy dane z karty z zapasowymi (menu kontekstowe); puste wartości z karty nie nadpisują zapasowych. */
export function mergeContext(fallback: Partial<PageContext>, fromPage: Partial<PageContext> | undefined): Partial<PageContext> {
  const merged: Partial<PageContext> = { ...fallback };
  for (const key of ['title', 'url', 'selection', 'pageText'] as const) {
    const value = fromPage?.[key];
    if (typeof value === 'string' && value !== '') merged[key] = value;
  }
  return merged;
}

export async function capturePage(tabId: number, withText: boolean, fallback: Partial<PageContext> = {}): Promise<PageContext> {
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: readPage, args: [withText] });
    return sanitizeContext(mergeContext(fallback, result?.result ?? undefined));
  } catch {
    // brak zgody activeTab na tej karcie — zostają dane z menu kontekstowego (tytuł, adres, zaznaczenie)
    return sanitizeContext(fallback);
  }
}

export async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  if (typeof __E2E__ !== 'undefined' && __E2E__) {
    // tylko kompilacja testowa: panel otwarty jako zwykła karta wskazuje kartę docelową
    const target = (await chrome.storage.session.get('e2eTargetTab'))['e2eTargetTab'];
    if (typeof target === 'number') return chrome.tabs.get(target);
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}
