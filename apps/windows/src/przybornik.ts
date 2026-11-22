// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przybornik krawędzi: uchwyt przy krawędzi ekranu (tryb „schowany”), wysuwany po najechaniu kursorem albo skrótem
// Ctrl+Alt+P do paska z szybkimi działaniami (Mów, Pomocnik, Okno, Ustawienia) i chowany po odejściu kursora.
// Ustawienia: krawędź, monitor, rezerwacja miejsca (AppBar). Położenie, animację i AppBar prowadzi Rust (przybornik.rs).
import './styles.css';
import { TEKST } from '../../web/src/tekst/pl.ts';
import { wczytajMotyw } from '../../web/src/ui/motyw.ts';

// motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https)
const zastosujMotyw = (): void => document.documentElement.setAttribute('data-theme', wczytajMotyw());
zastosujMotyw();
window.addEventListener('storage', zastosujMotyw);
import { el } from './lib/dom';
import { wywolaj } from './lib/most';
import { etykietaKrawedzi, KRAWEDZIE, opoznienieChowania, type Krawedz, type StanPrzybornika, type TrybPrzybornika } from './lib/przybornik';

const P = TEKST.funkcjeUrzadzen.przybornik;
const korzen = document.getElementById('too-aplikacja')!;
let stan: StanPrzybornika | null = null;
let zegarChowania: number | undefined;

function ikona(nazwa: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-ik');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-ikony.svg#i-${nazwa}`);
  svg.append(use);
  return svg;
}

const tryb = (t: TrybPrzybornika): void => void wywolaj('przybornik_tryb', { tryb: t });
const ustaw = (zmiana: Partial<Pick<StanPrzybornika, 'wlaczony' | 'krawedz' | 'monitor' | 'rezerwuj'>>): void => void wywolaj('przybornik_ustaw', zmiana);

function przycisk(id: string, nazwaIkony: string, etykieta: string, opis: string, dzialanie: () => void): HTMLButtonElement {
  const b = el('button', { class: 'too-przybornik__akcja', type: 'button', title: opis, 'aria-label': opis, 'data-testid': `przybornik-${id}` }, ikona(nazwaIkony), el('span', {}, etykieta));
  b.addEventListener('click', dzialanie);
  return b;
}

function rysujUchwyt(s: StanPrzybornika): void {
  const uchwyt = el('button', { class: 'too-uchwyt', type: 'button', 'aria-label': P.uchwyt, title: `${P.uchwyt} (Ctrl+Alt+P)`, 'data-testid': 'przybornik-uchwyt' });
  uchwyt.addEventListener('click', () => tryb('wysuniety'));
  korzen.replaceChildren(el('div', { class: `too-przybornik too-przybornik--schowany too-przybornik--${s.krawedz}` }, uchwyt));
}

function rysujPasek(s: StanPrzybornika): void {
  const akcje = [
    przycisk('mow', 'mikrofon', P.mow, `${TEKST.funkcjeUrzadzen.glos.przycisk} (Ctrl+Alt+M)`, () => void wywolaj('otworz_pomocnika_glos')),
    przycisk('pomocnik', 'kursor', P.pomocnik, 'Pomocnik przy kursorze z zaznaczonym tekstem (Ctrl+Spacja)', () => void wywolaj('otworz_pomocnika')),
    przycisk('okno', 'monitor', P.okno, 'Otwórz okno główne (Ctrl+Alt+Spacja)', () => void wywolaj('otworz_okno_glowne')),
    przycisk('ustawienia', 'ustawienia', '', P.ustawienia, () => tryb('ustawienia')),
  ];
  if (!s.rezerwuj) akcje.push(przycisk('schowaj', 'w-dol', '', P.schowaj, () => tryb('schowany')));
  korzen.replaceChildren(el('div', {
    class: `too-przybornik too-przybornik--wysuniety too-przybornik--${s.krawedz}`, role: 'toolbar', 'aria-label': P.nazwa, 'data-testid': 'przybornik',
  }, el('img', { class: 'too-przybornik__znak', src: '/logo/too-sygnet.svg', alt: '', width: '24', height: '24' }), ...akcje));
}

function rysujUstawienia(s: StanPrzybornika): void {
  const krawedzie = el('fieldset', { class: 'too-przybornik__grupa' }, el('legend', {}, P.krawedz),
    ...KRAWEDZIE.map((k) => {
      const wybor = el('input', { type: 'radio', name: 'krawedz', value: k, checked: s.krawedz === k, 'data-testid': `krawedz-${k}` });
      wybor.addEventListener('change', () => ustaw({ krawedz: k as Krawedz }));
      return el('label', { class: 'too-przybornik__wybor' }, wybor, etykietaKrawedzi(k));
    }));
  const monitor = el('select', { id: 'przybornik-monitor', 'data-testid': 'przybornik-monitor' },
    ...s.monitory.map((m) => el('option', { value: m.nazwa, selected: m.nazwa === s.monitor || (!s.monitor && m.etykieta.includes('(')) }, m.etykieta)));
  monitor.addEventListener('change', () => ustaw({ monitor: monitor.value }));
  const rezerwuj = el('input', { type: 'checkbox', id: 'przybornik-rezerwuj', checked: s.rezerwuj, disabled: !s.rezerwacjaDostepna, 'data-testid': 'przybornik-rezerwuj' });
  rezerwuj.addEventListener('change', () => ustaw({ rezerwuj: rezerwuj.checked }));
  const gotowe = el('button', { class: 'too-przycisk too-przycisk--maly too-przycisk--glowny', type: 'button' }, P.schowaj);
  gotowe.addEventListener('click', () => tryb(s.rezerwuj ? 'wysuniety' : 'schowany'));
  const wylacz = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button', 'data-testid': 'przybornik-wylacz' }, P.zamknij);
  wylacz.addEventListener('click', () => ustaw({ wlaczony: false }));
  korzen.replaceChildren(el('div', { class: `too-przybornik too-przybornik--ustawienia too-przybornik--${s.krawedz}`, 'data-testid': 'przybornik-ustawienia' },
    el('h1', { class: 'too-przybornik__tytul' }, P.ustawienia),
    krawedzie,
    el('div', { class: 'too-przybornik__grupa' }, el('label', { for: 'przybornik-monitor' }, P.monitor), monitor),
    el('div', { class: 'too-przybornik__grupa' },
      el('label', { class: 'too-przybornik__wybor' }, rezerwuj, P.rezerwuj),
      el('p', { class: 'too-przybornik__opis' }, P.rezerwujOpis)),
    el('div', { class: 'too-przybornik__dol' }, wylacz, gotowe)));
  korzen.querySelector<HTMLInputElement>('input[name=krawedz]:checked')?.focus();
}

function rysuj(s: StanPrzybornika): void {
  stan = s;
  document.documentElement.dataset['krawedz'] = s.krawedz;
  if (s.tryb === 'ustawienia') rysujUstawienia(s);
  else if (s.tryb === 'wysuniety') rysujPasek(s);
  else rysujUchwyt(s);
}

// Najechanie kursorem wysuwa, odejście chowa (z opóźnieniem — kursor może wrócić); przy rezerwacji miejsca pasek zostaje.
document.addEventListener('mouseenter', () => {
  window.clearTimeout(zegarChowania);
  if (stan?.tryb === 'schowany') tryb('wysuniety');
});
document.addEventListener('mouseleave', () => {
  window.clearTimeout(zegarChowania);
  const ms = stan ? opoznienieChowania(stan) : null;
  if (ms !== null) zegarChowania = window.setTimeout(() => tryb('schowany'), ms);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stan && stan.tryb !== 'schowany' && !stan.rezerwuj) tryb('schowany');
});

void import('@tauri-apps/api/event').then((m) => m.listen<StanPrzybornika>('przybornik:tryb', (e) => rysuj(e.payload)));
void wywolaj<StanPrzybornika>('przybornik_stan').then(rysuj);
