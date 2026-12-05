// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/browser.ts
// Responsibility:   Implements browser.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Różnice Chromium / Firefox w jednym miejscu: panel boczny (sidePanel / sidebarAction), aktywna karta, motyw.
import { TARGET, E2E } from './environment.ts';

declare const __TARGET__: 'chromium' | 'firefox';

interface SidebarAction {
  open(): Promise<void>;
  close?(): Promise<void>;
}

function sidebarAction(): SidebarAction | undefined {
  const g = globalThis as unknown as { browser?: { sidebarAction?: SidebarAction }; chrome?: { sidebarAction?: SidebarAction } };
  return g.browser?.sidebarAction ?? g.chrome?.sidebarAction;
}

export const jestFirefox = TARGET === 'firefox';

/**
 * Otwiera panel rozmowy. Wywołuj SYNCHRONICZNIE w obsłudze gestu użytkownika (klik, menu, skrót) — przed każdym await,
 * inaczej przeglądarka odmówi (wymóg gestu).
 */
export function openPanel(windowId?: number): Promise<void> {
  try {
    // `__TARGET__` jest stałą kompilacji: esbuild usuwa gałąź drugiej przeglądarki z paczki.
    if (__TARGET__ === 'firefox') {
      const sidebar = sidebarAction();
      if (sidebar) return sidebar.open().catch(() => undefined);
    } else if (chrome.sidePanel && windowId !== undefined) {
      return chrome.sidePanel.open({ windowId: windowId }).catch(() => undefined);
    }
  } catch {
    /* Brak gestu albo API — panel można otworzyć ikoną. */
  }
  return Promise.resolve();
}

/**
 * Funkcja zwraca aktywną kartę okna przeglądarki. `windowId` jest wymagane w oknie odłączonym: tam „ostatnio aktywne okno” to samo okno
 * panelu, więc bez identyfikatora zapytanie trafiłoby w kartę rozszerzenia, a nie w stronę użytkownika.
 * W kompilacji E2E karta wskazana przez test (panel jest wtedy zwykłą kartą) — haczyk wyłącznie dla testów.
 */
export async function activeTab(windowId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (E2E) {
    const target = (await chrome.storage.session.get('e2eTargetTab'))['e2eTargetTab'];
    if (typeof target === 'number') return chrome.tabs.get(target);
  }
  const [tab] = await chrome.tabs.query(windowId === undefined ? { active: true, lastFocusedWindow: true } : { active: true, windowId: windowId });
  return tab;
}

export type Theme = 'dark' | 'light' | 'system';
export const THEME_KEY = 'too-theme';

export async function loadTheme(): Promise<Theme> {
  const m = (await chrome.storage.local.get(THEME_KEY))[THEME_KEY];
  return m === 'light' || m === 'system' ? m : 'dark';
}

export function applyTheme(m: Theme): void {
  const dark = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

export async function toggleTheme(): Promise<Theme> {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next: Theme = current === 'dark' ? 'light' : 'dark';
  await chrome.storage.local.set({ [THEME_KEY]: next });
  applyTheme(next);
  return next;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
