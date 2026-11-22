// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
/**
 * Adapter wykonawcy oparty na API przeglądarki: nawigacja i karty przez chrome.tabs, działania w stronie (klik, wypełnienie,
 * odczyt) przez komunikat do stałego skryptu treści (chrome.tabs.sendMessage → src/tresc.ts). Działa na aktywnej karcie okna,
 * z którego pochodzi tura (oknoId), tak jak odczyt „zapytaj o stronę”.
 */
import { aktywnaKarta } from './przegladarka.ts';
import type { KontekstStrony } from './kontekst.ts';
import type { AdapterPrzegladarki, PoleFormularza } from './wykonawca.ts';

async function idKarty(oknoId?: number): Promise<number> {
  const karta = await aktywnaKarta(oknoId);
  if (!karta || karta.id === undefined) throw new Error('Brak aktywnej karty do wykonania działania.');
  return karta.id;
}

async function doTresci<T>(oknoId: number | undefined, wiadomosc: Record<string, unknown>): Promise<T> {
  const tabId = await idKarty(oknoId);
  const odp = (await chrome.tabs.sendMessage(tabId, { too: 'device', ...wiadomosc })) as { ok: boolean; wynik?: T; blad?: string } | undefined;
  if (!odp) throw new Error('Strona nie odpowiedziała (brak skryptu treści na tej karcie).');
  if (!odp.ok) throw new Error(odp.blad ?? 'Działanie w stronie nie powiodło się.');
  return odp.wynik as T;
}

export function adapterAktywnejKarty(oknoId?: number): AdapterPrzegladarki {
  return {
    nawiguj: async (url) => { await chrome.tabs.update(await idKarty(oknoId), { url }); },
    nowaKarta: async (url) => { const k = await chrome.tabs.create({ url }); return { tabId: k.id }; },
    klik: (selector) => doTresci<boolean>(oknoId, { rodzaj: 'klik', selector }),
    wypelnij: (pola: PoleFormularza[]) => doTresci<number>(oknoId, { rodzaj: 'wypelnij', pola }),
    czytaj: () => doTresci<Partial<KontekstStrony>>(oknoId, { rodzaj: 'czytaj' }),
  };
}
