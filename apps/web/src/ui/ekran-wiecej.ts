// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// „Więcej” (telefon — czwarta pozycja nawigacji dolnej): pozostałe moduły i ustawienia.
import { TEKST } from '../tekst/pl.ts';
import { ikona, esc } from './html.ts';
import type { Aplikacja, NazwaEkranu } from './typy.ts';

const W = TEKST.wiecej;
const N = TEKST.nawigacja;
const POZYCJE: { ekran: NazwaEkranu; nazwa: string; opis: string; ikona: string; podsciezka?: string }[] = [
  { ekran: 'wiadomosci', nazwa: N.wiadomosci, opis: W.wiadomosci, ikona: 'wiadomosc' },
  { ekran: 'pamiec', nazwa: N.pamiec, opis: W.pamiec, ikona: 'pamiec' },
  { ekran: 'dziennik', nazwa: N.dziennik, opis: W.dziennik, ikona: 'dziennik' },
  { ekran: 'historia', nazwa: N.historia, opis: W.historia, ikona: 'rozmowa' },
  { ekran: 'ustawienia', nazwa: TEKST.ustawienia.grupy.dostepy.nazwa, opis: W.dostepy, ikona: 'klodka', podsciezka: 'dostepy' },
  { ekran: 'ustawienia', nazwa: N.ustawienia, opis: W.ustawienia, ikona: 'ustawienia' },
  { ekran: 'aplikacje', nazwa: N.aplikacje, opis: W.aplikacje, ikona: 'start' },
];

export function montujWiecej(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(W.tytul)}</h2></div>
    <div class="app-tresc"><div class="too-karta app-karta-lista"><div class="too-lista">${POZYCJE.map((p, i) => `
      <button type="button" class="too-lista__poz app-wiersz" data-i="${i}"><span class="too-ikona-tlo">${ikona(p.ikona)}</span>
        <span style="flex:1;text-align:left"><span class="too-lista__tytul" style="display:block">${esc(p.nazwa)}</span><span class="too-lista__opis">${esc(p.opis)}</span></span>${ikona('strzalka', true)}</button>`).join('')}</div></div></div>`;
  korzen.addEventListener('click', (z) => {
    const el = (z.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el) return;
    const p = POZYCJE[Number(el.dataset['i'])]!;
    aplikacja.idz(p.ekran, p.podsciezka);
  });
  return () => undefined;
}
