// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Panel odłączony do osobnego okna (np. na drugim monitorze obok pracy): chrome.windows.create typu „popup” z tą samą
// stroną panelu (panel.html?okno=1). Położenie i rozmiar okna są zapamiętywane w chrome.storage.local i przywracane
// przy kolejnym odłączeniu — także na innym monitorze (współrzędne ekranu wirtualnego).

export const KLUCZ_POLOZENIA = 'too-okno-polozenie';
/** Identyfikator otwartego okna (storage.session — znika z sesją przeglądarki). */
export const KLUCZ_OKNA = 'too-okno-id';
export const PARAMETR_OKNA = 'okno';

export interface Polozenie {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const DOMYSLNY_ROZMIAR = { width: 420, height: 760 } as const;
const MIN = { width: 320, height: 420 };
const MAX = 10_000;

/** Sprawdza zapis położenia (dowolne dane z magazynu) i przycina rozmiar do rozsądnych granic. */
export function poprawnePolozenie(p: unknown): Polozenie | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const liczby = ['left', 'top', 'width', 'height'].map((k) => o[k]);
  if (!liczby.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const [left, top, width, height] = liczby.map((v) => Math.round(v as number)) as [number, number, number, number];
  if (Math.abs(left) > MAX || Math.abs(top) > MAX) return null;
  return {
    left, top,
    width: Math.min(Math.max(width, MIN.width), MAX),
    height: Math.min(Math.max(height, MIN.height), MAX),
  };
}

/** Parametry chrome.windows.create: zapamiętane położenie albo domyślny rozmiar (przeglądarka wybiera miejsce). */
export function parametryOkna(adres: string, zapis: unknown): chrome.windows.CreateData {
  const p = poprawnePolozenie(zapis);
  return { url: adres, type: 'popup', focused: true, ...(p ?? DOMYSLNY_ROZMIAR) };
}

export function jestOknemOdlaczonym(adres: string = location.href): boolean {
  return new URL(adres).searchParams.has(PARAMETR_OKNA);
}

/** Otwiera (albo wysuwa na wierzch) okno z panelem; zwraca jego identyfikator. */
export async function odlaczPanel(): Promise<number | undefined> {
  const istniejace = (await chrome.storage.session.get(KLUCZ_OKNA))[KLUCZ_OKNA];
  if (typeof istniejace === 'number') {
    try {
      await chrome.windows.update(istniejace, { focused: true });
      return istniejace;
    } catch { /* okno zamknięte — nowe poniżej */ }
  }
  const zapis = (await chrome.storage.local.get(KLUCZ_POLOZENIA))[KLUCZ_POLOZENIA];
  const okno = await chrome.windows.create(parametryOkna(chrome.runtime.getURL(`panel.html?${PARAMETR_OKNA}=1`), zapis));
  if (okno?.id !== undefined) await chrome.storage.session.set({ [KLUCZ_OKNA]: okno.id });
  return okno?.id;
}

/** W oknie odłączonym: zapisuje położenie po każdej zmianie (przesunięcie nie ma zdarzenia — kontrola co sekundę). */
export function sledzPolozenie(): () => void {
  let ostatnie = '';
  const zapisz = (): void => {
    const p: Polozenie = { left: window.screenX, top: window.screenY, width: window.outerWidth, height: window.outerHeight };
    const klucz = JSON.stringify(p);
    if (klucz === ostatnie || !poprawnePolozenie(p)) return;
    ostatnie = klucz;
    void chrome.storage.local.set({ [KLUCZ_POLOZENIA]: p }).catch(() => undefined);
  };
  ostatnie = JSON.stringify({ left: window.screenX, top: window.screenY, width: window.outerWidth, height: window.outerHeight });
  const zegar = setInterval(zapisz, 1_000);
  window.addEventListener('resize', zapisz);
  window.addEventListener('pagehide', zapisz);
  return () => { clearInterval(zegar); window.removeEventListener('resize', zapisz); };
}
