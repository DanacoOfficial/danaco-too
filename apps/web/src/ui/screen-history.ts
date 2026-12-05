// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Historia rozmów: lista z rdzenia (GET /api/conversations), otwarcie wybranej rozmowy.
import { t, TEKST } from '../text/pl.ts';
import { czasWzgledny, esc, ikona, stanPusty, stanSzkieletu } from './html.ts';
import { komunikatZBledu } from './text-html.ts';
import type { Aplikacja } from './types.ts';

export function montujHistorie(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  const T = TEKST.historia;
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="${esc(T.odswiezAria)}">${esc(TEKST.ogolne.odswiez)}</button>
      <button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="nowa">${ikona('plus', true)}${esc(T.nowa)}</button></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true"></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;

  async function wczytaj(): Promise<void> {
    zawartosc.setAttribute('aria-busy', 'true');
    zawartosc.innerHTML = stanSzkieletu();
    try {
      const wynik = await aplikacja.klient.rozmowy(100);
      if (!aktywny) return;
      zawartosc.innerHTML = wynik.items.length === 0
        ? stanPusty('rozmowa', T.pusty.tytul, T.pusty.opis)
        : `<div class="too-karta app-karta-lista"><div class="too-lista" role="list">${wynik.items.map((r) => `
          <button type="button" class="too-lista__poz app-wiersz" role="listitem" data-id="${esc(r.conversationId)}"${aplikacja.rozmowa.rozmowaId === r.conversationId ? ' aria-current="true"' : ''}>
            <span class="too-ikona-tlo">${ikona('rozmowa')}</span>
            <span style="flex:1;min-width:0;text-align:left"><span class="too-lista__tytul app-ucinaj" style="display:block">${esc(r.title || TEKST.nawigacja.rozmowaBezTytulu)}</span><span class="too-lista__opis">${esc(t(T.ostatniaZmiana, { czas: czasWzgledny(r.updatedAt) }))}</span></span>
            ${ikona('strzalka', true)}</button>`).join('')}</div></div>`;
    } catch (blad) {
      if (!aktywny) return;
      zawartosc.innerHTML = komunikatZBledu(blad, T.blad, 'odswiez');
    } finally {
      zawartosc.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const wiersz = cel.closest<HTMLElement>('[data-id]');
    if (wiersz) {
      void aplikacja.otworzRozmowe(wiersz.dataset['id']!).then(() => aplikacja.idz('rozmowa'))
        .catch(() => aplikacja.toast(TEKST.rozmowa.otwarcieBlad, 'blad'));
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (akcja === 'nowa') { aplikacja.nowaRozmowa(); aplikacja.idz('rozmowa'); }
    if (akcja === 'odswiez') void wczytaj();
  });
  void wczytaj();
  return () => { aktywny = false; };
}
