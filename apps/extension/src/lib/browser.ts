// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Różnice Chromium / Firefox w jednym miejscu: panel boczny (sidePanel / sidebarAction), aktywna karta, motyw.
import { CEL, E2E } from './environment.ts';

declare const __CEL__: 'chromium' | 'firefox';

interface SidebarAction {
  open(): Promise<void>;
  close?(): Promise<void>;
}

function sidebarAction(): SidebarAction | undefined {
  const g = globalThis as unknown as { browser?: { sidebarAction?: SidebarAction }; chrome?: { sidebarAction?: SidebarAction } };
  return g.browser?.sidebarAction ?? g.chrome?.sidebarAction;
}

export const jestFirefox = CEL === 'firefox';

/**
 * Otwiera panel rozmowy. Wywołuj SYNCHRONICZNIE w obsłudze gestu użytkownika (klik, menu, skrót) — przed każdym await,
 * inaczej przeglądarka odmówi (wymóg gestu).
 */
export function otworzPanel(oknoId?: number): Promise<void> {
  try {
    // __CEL__ jest stałą kompilacji: esbuild usuwa gałąź drugiej przeglądarki z paczki
    if (__CEL__ === 'firefox') {
      const sidebar = sidebarAction();
      if (sidebar) return sidebar.open().catch(() => undefined);
    } else if (chrome.sidePanel && oknoId !== undefined) {
      return chrome.sidePanel.open({ windowId: oknoId }).catch(() => undefined);
    }
  } catch {
    /* brak gestu albo API — panel można otworzyć ikoną */
  }
  return Promise.resolve();
}

/**
 * Aktywna karta okna przeglądarki. `oknoId` jest wymagane w oknie odłączonym: tam „ostatnio aktywne okno” to samo okno
 * panelu, więc bez identyfikatora zapytanie trafiłoby w kartę rozszerzenia, a nie w stronę użytkownika.
 * W kompilacji E2E karta wskazana przez test (panel jest wtedy zwykłą kartą) — haczyk wyłącznie dla testów.
 */
export async function aktywnaKarta(oknoId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (E2E) {
    const cel = (await chrome.storage.session.get('e2eKartaDocelowa'))['e2eKartaDocelowa'];
    if (typeof cel === 'number') return chrome.tabs.get(cel);
  }
  const [karta] = await chrome.tabs.query(oknoId === undefined ? { active: true, lastFocusedWindow: true } : { active: true, windowId: oknoId });
  return karta;
}

export type Motyw = 'dark' | 'light' | 'system';
export const KLUCZ_MOTYWU = 'too-motyw';

export async function wczytajMotyw(): Promise<Motyw> {
  const m = (await chrome.storage.local.get(KLUCZ_MOTYWU))[KLUCZ_MOTYWU];
  return m === 'light' || m === 'system' ? m : 'dark';
}

export function zastosujMotyw(m: Motyw): void {
  const ciemny = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', ciemny ? 'dark' : 'light');
}

export async function przelaczMotyw(): Promise<Motyw> {
  const obecny = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const nowy: Motyw = obecny === 'dark' ? 'light' : 'dark';
  await chrome.storage.local.set({ [KLUCZ_MOTYWU]: nowy });
  zastosujMotyw(nowy);
  return nowy;
}
