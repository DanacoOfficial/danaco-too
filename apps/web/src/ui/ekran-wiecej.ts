// „Więcej” (telefon — czwarta pozycja nawigacji dolnej): pozostałe moduły i ustawienia.
import { ikona, esc } from './html.ts';
import type { Aplikacja, NazwaEkranu } from './typy.ts';

const POZYCJE: { ekran: NazwaEkranu; nazwa: string; opis: string; ikona: string; podsciezka?: string }[] = [
  { ekran: 'wiadomosci', nazwa: 'Wiadomości', opis: 'Poczta z poziomem autonomii i szkicami odpowiedzi', ikona: 'wiadomosc' },
  { ekran: 'pamiec', nazwa: 'Pamięć', opis: 'Wpisy pod Twoją kontrolą: szukaj, popraw, usuń', ikona: 'pamiec' },
  { ekran: 'dziennik', nazwa: 'Dziennik', opis: 'Każda czynność asystenta, z cofnięciem', ikona: 'dziennik' },
  { ekran: 'historia', nazwa: 'Historia rozmów', opis: 'Wcześniejsze rozmowy', ikona: 'rozmowa' },
  { ekran: 'ustawienia', nazwa: 'Dostępy', opis: 'Sejf poświadczeń asystenta', ikona: 'klodka', podsciezka: 'dostepy' },
  { ekran: 'ustawienia', nazwa: 'Ustawienia', opis: 'Wygląd, autonomia, urządzenia', ikona: 'ustawienia' },
  { ekran: 'aplikacje', nazwa: 'Aplikacje', opis: 'Wersje testowe do pobrania', ikona: 'start' },
];

export function montujWiecej(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Więcej</h2></div>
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
