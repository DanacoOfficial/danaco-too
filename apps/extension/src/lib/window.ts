// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/window.ts
// Responsibility:   Implements window.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Panel odłączony do osobnego okna (na przykład na drugim monitorze obok pracy): chrome.windows.create typu „popup” z tą samą
// stroną panelu (panel.html?window=1). Położenie i rozmiar okna są zapamiętywane w chrome.storage.local i przywracane
// przy kolejnym odłączeniu — także na innym monitorze (współrzędne ekranu wirtualnego).

export const POSITION_KEY = 'too-window-location';
/** Identyfikator otwartego okna (storage.session — znika z sesją przeglądarki). */
export const WINDOW_KEY = 'too-window-id';
export const WINDOW_PARAM = 'window';

export interface Location {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const DEFAULT_SIZE = { width: 420, height: 760 } as const;
const MIN = { width: 320, height: 420 };
const MAX = 10_000;

/** Sprawdza zapis położenia (dowolne dane z magazynu) i przycina rozmiar do rozsądnych granic. */
export function validPosition(p: unknown): Location | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const numbers = ['left', 'top', 'width', 'height'].map((k) => o[k]);
  if (!numbers.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const [left, top, width, height] = numbers.map((v) => Math.round(v as number)) as [number, number, number, number];
  if (Math.abs(left) > MAX || Math.abs(top) > MAX) return null;
  return {
    left, top,
    width: Math.min(Math.max(width, MIN.width), MAX),
    height: Math.min(Math.max(height, MIN.height), MAX),
  };
}

/** Parametry chrome.windows.create: zapamiętane położenie albo domyślny rozmiar (przeglądarka wybiera miejsce). */
export function windowParams(address: string, saved: unknown): chrome.windows.CreateData {
  const p = validPosition(saved);
  return { url: address, type: 'popup', focused: true, ...(p ?? DEFAULT_SIZE) };
}

export function isDetachedWindow(address: string = location.href): boolean {
  return new URL(address).searchParams.has(WINDOW_PARAM);
}

/** Otwiera (albo wysuwa na wierzch) okno z panelem; zwraca jego identyfikator. */
export async function detachPanel(): Promise<number | undefined> {
  const existing = (await chrome.storage.session.get(WINDOW_KEY))[WINDOW_KEY];
  if (typeof existing === 'number') {
    try {
      await chrome.windows.update(existing, { focused: true });
      return existing;
    } catch { /* Okno jest zamknięte, więc poniżej powstaje nowe. */ }
  }
  const saved = (await chrome.storage.local.get(POSITION_KEY))[POSITION_KEY];
  const appWindow = await chrome.windows.create(windowParams(chrome.runtime.getURL(`panel.html?${WINDOW_PARAM}=1`), saved));
  if (appWindow?.id !== undefined) await chrome.storage.session.set({ [WINDOW_KEY]: appWindow.id });
  return appWindow?.id;
}

/** W oknie odłączonym: zapisuje położenie po każdej zmianie (przesunięcie nie ma zdarzenia — kontrola co sekundę). */
export function trackLocation(): () => void {
  let latest = '';
  const save = (): void => {
    const p: Location = { left: window.screenX, top: window.screenY, width: window.outerWidth, height: window.outerHeight };
    const key = JSON.stringify(p);
    if (key === latest || !validPosition(p)) return;
    latest = key;
    void chrome.storage.local.set({ [POSITION_KEY]: p }).catch(() => undefined);
  };
  latest = JSON.stringify({ left: window.screenX, top: window.screenY, width: window.outerWidth, height: window.outerHeight });
  const clock = setInterval(save, 1_000);
  window.addEventListener('resize', save);
  window.addEventListener('pagehide', save);
  return () => { clearInterval(clock); window.removeEventListener('resize', save); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
