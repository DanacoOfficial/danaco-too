// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/theme.ts
// Responsibility:   Implements theme.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Motyw: ciemny (domyślny, „premium”), jasny albo systemowy; zapis w localStorage. Atrybut data-theme na <html> (tokeny --too-*).
const KEY = 'too-theme';
const TEXT_KEY = 'too-text';
const MOTION_KEY = 'too-motion';
export type ThemeChoice = 'dark' | 'light' | 'system';
export type Theme = 'light' | 'dark';

export function loadChoice(): ThemeChoice {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* Magazyn jest niedostępny. */
  }
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'dark';
}

function effectiveTheme(choice: ThemeChoice): Theme {
  if (choice !== 'system') return choice;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function loadTheme(): Theme {
  return effectiveTheme(loadChoice());
}

export function setChoice(choice: ThemeChoice): Theme {
  const theme = effectiveTheme(choice);
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* Magazyn jest niedostępny. */
  }
  return theme;
}

export function setTheme(theme: Theme): void {
  setChoice(theme);
}

export function toggleTheme(): Theme {
  return setChoice(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
}

export function isDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/** Rozmiar tekstu 100–200 % (skala całego interfejsu przez zmienną --app-scale, bo kroje w zestawie są w pikselach). */
export function loadTextSize(): number {
  try {
    const w = Number(localStorage.getItem(TEXT_KEY));
    if (w >= 100 && w <= 200) return w;
  } catch { /* Magazyn jest niedostępny. */ }
  return 100;
}

export function setTextSize(percent: number): void {
  const p = Math.min(200, Math.max(100, Math.round(percent)));
  document.documentElement.style.setProperty('--app-scale', String(p / 100));
  try { localStorage.setItem(TEXT_KEY, String(p)); } catch { /* Magazyn jest niedostępny. */ }
}

export function loadReduceMotion(): boolean {
  try { return localStorage.getItem(MOTION_KEY) === '1'; } catch { return false; }
}

export function setReduceMotion(enabled: boolean): void {
  document.documentElement.toggleAttribute('data-motion-reduced', enabled);
  try { localStorage.setItem(MOTION_KEY, enabled ? '1' : '0'); } catch { /* Magazyn jest niedostępny. */ }
}

/** Przywraca zapisane ustawienia wyglądu przy starcie. */
export function applyAppearance(): void {
  setChoice(loadChoice());
  setTextSize(loadTextSize());
  setReduceMotion(loadReduceMotion());
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
