// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ustawienia (makieta too-11): grupy w pasku bocznym — Wygląd, Autonomia, Dostępy, Urządzenia. Dostępy: screen-access-vault.ts. Teksty: TEKST.ustawienia.
import type { AutonomyList, DeviceInfo } from '@danaco-too/contract';
import { odcisk } from '../core/signature.ts';
import { t, TEKST } from '../text/pl.ts';
import { blokSzczegolow, komunikatZBledu, tytulZBledu } from './text-html.ts';
import { montujDostepy } from './screen-access-vault.ts';
import { czasWzgledny, esc, ikona, plakietka, stanSzkieletu } from './html.ts';
import { ustawOgraniczRuch, ustawRozmiarTekstu, ustawWybor, wczytajOgraniczRuch, wczytajRozmiarTekstu, wczytajWybor, type WyborMotywu } from './theme.ts';
import type { Aplikacja } from './types.ts';

const U = TEKST.ustawienia;
const GRUPY = [
  { klucz: 'wyglad', nazwa: U.grupy.wyglad.nazwa, ikona: 'ksiezyc', opis: U.grupy.wyglad.opis },
  { klucz: 'autonomia', nazwa: U.grupy.autonomia.nazwa, ikona: 'decyzja', opis: U.grupy.autonomia.opis },
  { klucz: 'dostepy', nazwa: U.grupy.dostepy.nazwa, ikona: 'klodka', opis: U.grupy.dostepy.opis },
  { klucz: 'urzadzenia', nazwa: U.grupy.urzadzenia.nazwa, ikona: 'telefon', opis: U.grupy.urzadzenia.opis },
] as const;
type Grupa = (typeof GRUPY)[number]['klucz'];

const POZIOMY = U.autonomia.poziomy.map((p, poziom) => ({ poziom, nazwa: p.nazwa, opis: p.opis }));

const MOTYWY: { wybor: WyborMotywu; nazwa: string; tlo: string; linia: string }[] = [
  { wybor: 'light', nazwa: U.wyglad.motywy.light, tlo: '#F9FAFE', linia: '#E0E3EC' },
  { wybor: 'dark', nazwa: U.wyglad.motywy.dark, tlo: '#0D0F17', linia: '#292C37' },
  { wybor: 'system', nazwa: U.wyglad.motywy.system, tlo: 'linear-gradient(90deg,#F9FAFE 50%,#0D0F17 50%)', linia: '#9A9EA9' },
];

export function grupaZPodsciezki(podsciezka: string): Grupa {
  const k = podsciezka.split('/')[0];
  return (GRUPY.find((g) => g.klucz === k)?.klucz ?? 'wyglad') as Grupa;
}

/** Grupa radiowa (WAI-ARIA): indeks opcji po klawiszu z zawijaniem; `null`, gdy klawisz nie porusza fokusu. */
export function indeksPoKlawiszu(klawisz: string, biezacy: number, liczba: number): number | null {
  if (liczba <= 0) return null;
  switch (klawisz) {
    case 'ArrowRight': case 'ArrowDown': return (biezacy + 1) % liczba;
    case 'ArrowLeft': case 'ArrowUp': return (biezacy - 1 + liczba) % liczba;
    case 'Home': return 0;
    case 'End': return liczba - 1;
    default: return null;
  }
}

export function montujUstawienia(aplikacja: Aplikacja, korzen: HTMLElement, podsciezka = ''): () => void {
  const grupa = grupaZPodsciezki(podsciezka);
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(U.tytul)}</h2></div>
    <div class="app-ustawienia">
      <nav class="app-ustawienia__nav" aria-label="${esc(U.grupyAria)}">${GRUPY.map((g) =>
        `<a class="too-boczny__poz" href="#/ustawienia/${g.klucz}"${g.klucz === grupa ? ' aria-current="page"' : ''}>${ikona(g.ikona)}${esc(g.nazwa)}</a>`).join('')}</nav>
      <div class="app-ustawienia__tresc app-tresc" id="grupa" aria-live="polite"></div>
    </div>`;
  const kontener = korzen.querySelector<HTMLElement>('#grupa')!;
  let aktywny = true;
  let odmontujPodrzedny: (() => void) | undefined;

  const pelne = (): boolean => aplikacja.tozsamosc?.poziom === 'full';

  // --- Wygląd ---
  function rysujWyglad(): void {
    const wybor = wczytajWybor();
    kontener.innerHTML = `
      <h3 class="app-ustawienia__tytul">${esc(U.wyglad.tytul)}</h3>
      <div><div class="too-nadtytul" style="margin-bottom:8px">${esc(U.wyglad.motyw)}</div>
        <div class="app-motywy" role="radiogroup" aria-label="${esc(U.wyglad.motyw)}">${MOTYWY.map((m) => `
          <button type="button" class="app-motyw" role="radio" aria-checked="${m.wybor === wybor}" data-motyw="${m.wybor}" tabindex="${m.wybor === wybor ? 0 : -1}">
            <span class="app-motyw__mini" style="background:${m.tlo}"><i style="background:${m.linia};width:60%"></i><i style="background:#754DF7;width:40%;margin-left:auto"></i><i style="background:${m.linia};width:70%"></i></span>${esc(m.nazwa)}</button>`).join('')}</div></div>
      <div class="too-karta app-karta-mala">
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">${esc(U.wyglad.rozmiarTekstu)}</div><div class="too-lista__opis">${esc(U.wyglad.rozmiarOpis)}</div></div>
          <input class="app-suwak" id="rozmiar-tekstu" type="range" min="100" max="200" step="10" value="${wczytajRozmiarTekstu()}" aria-label="${esc(U.wyglad.rozmiarTekstu)}" style="width:200px"></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">${esc(U.wyglad.ograniczRuch)}</div><div class="too-lista__opis">${esc(U.wyglad.ograniczRuchOpis)}</div></div>
          <button class="too-przelacznik" type="button" role="switch" aria-checked="${wczytajOgraniczRuch()}" aria-label="${esc(U.wyglad.ograniczRuch)}" data-akcja="ruch"></button></div>
      </div>`;
  }

  // --- Autonomia ---
  function wierszAutonomii(u: { category: string; level: number; lockedMaxLevel: number; description: string }, domyslna: boolean): string {
    const id = `aut-${u.category === '*' ? 'domyslna' : u.category}`;
    return `<div class="app-kategoria">
      <div class="app-kategoria__glowa"><label for="${esc(id)}">${esc(domyslna ? U.autonomia.poziomDomyslny : u.category)}</label><span>${u.lockedMaxLevel === 0 ? `${ikona('klodka', true)} ${esc(U.autonomia.zablokowana)}` : esc(u.description)}</span></div>
      <div class="too-poziomy" role="group" id="${esc(id)}" aria-label="${esc(t(U.autonomia.aria, { kategoria: domyslna ? U.autonomia.poziomDomyslny : u.category }))}">
        ${POZIOMY.map((p) => `<button type="button" data-kategoria="${esc(u.category)}" data-poziom="${p.poziom}" aria-pressed="${u.level === p.poziom}" title="${esc(p.opis)}"${!pelne() || p.poziom > u.lockedMaxLevel || p.poziom === 3 ? ' disabled' : ''}><b>${p.poziom}</b>${esc(p.nazwa)}</button>`).join('')}
      </div></div>`;
  }

  async function rysujAutonomie(): Promise<void> {
    kontener.innerHTML = `<h3 class="app-ustawienia__tytul">${esc(U.autonomia.tytul)}</h3>
      <p class="app-meta">${esc(U.autonomia.opis)}</p>
      ${pelne() ? '' : `<div class="too-komunikat" role="note">${ikona('info')}<div><div class="too-komunikat__tytul">${esc(U.autonomia.tylkoPodglad.tytul)}</div><div class="too-komunikat__opis">${esc(U.autonomia.tylkoPodglad.opis)}</div></div></div>`}
      <div id="autonomia" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
    const blok = kontener.querySelector<HTMLElement>('#autonomia')!;
    try {
      const a: AutonomyList = await aplikacja.klient.autonomia();
      if (!aktywny || !blok.isConnected) return;
      blok.innerHTML = `<div class="too-karta app-karta-mala">${wierszAutonomii({ category: '*', level: a.defaultLevel, lockedMaxLevel: 3, description: U.autonomia.poziomDomyslnyOpis }, true)}${a.items.map((u) => wierszAutonomii(u, false)).join('')}</div>
        <p class="app-meta" style="margin-top:8px">${esc(U.autonomia.poziom3)}</p>`;
    } catch (blad) {
      if (!aktywny || !blok.isConnected) return;
      blok.innerHTML = komunikatZBledu(blad, U.autonomia.bladWczytania, 'ponow-autonomia');
    }
    blok.setAttribute('aria-busy', 'false');
  }

  // --- Urządzenia ---
  async function rysujUrzadzenia(): Promise<void> {
    const D = U.urzadzenia;
    const poziom = (p: string | undefined): string => (p ? (D.poziomy as Record<string, string>)[p] ?? p : TEKST.ogolne.brakDanych);
    kontener.innerHTML = `<h3 class="app-ustawienia__tytul">${esc(D.tytul)}</h3>
      <div id="lista-urzadzen" aria-busy="true">${stanSzkieletu()}</div>
      <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">${esc(D.toUrzadzenie)}</div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">${esc(D.nazwa)}</div></div><b>${esc(aplikacja.tozsamosc?.nazwa ?? TEKST.ogolne.brakDanych)}</b></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">${esc(D.dostep)}</div></div><b id="poziom-urzadzenia">${esc(poziom(aplikacja.tozsamosc?.poziom))}</b></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">${esc(D.odcisk)}</div><div class="too-lista__opis">${esc(D.odciskOpis)}</div></div><b class="too-mono" id="odcisk">…</b></div>
        <div style="margin-top:8px"><button class="too-btn too-btn--usun too-btn--maly" type="button" data-akcja="zapomnij">${ikona('kosz', true)}${esc(D.odlacz)}</button></div>
        <div class="too-szklo app-dialog" id="potwierdzenie" hidden role="alertdialog" aria-labelledby="zap-t"><h3 id="zap-t">${esc(D.odlaczTytul)}</h3>
          <p>${esc(D.odlaczOpis)}</p>
          <div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-akcja="zapomnij-tak" style="flex:1">${esc(D.odlaczTak)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="zapomnij-nie" style="flex:1">${esc(TEKST.ogolne.anuluj)}</button></div></div></div>`;
    void odcisk(aplikacja.tozsamosc?.kluczPubliczny ?? '').then((o) => { const el = kontener.querySelector('#odcisk'); if (el) el.textContent = o || TEKST.ogolne.brakDanych; }).catch(() => undefined);
    const blok = kontener.querySelector<HTMLElement>('#lista-urzadzen')!;
    try {
      const wynik = await aplikacja.klient.urzadzenia();
      if (!aktywny || !blok.isConnected) return;
      const ikonaTypu = (d: DeviceInfo): string => (d.deviceType === 'android' ? 'telefon' : d.deviceType === 'windows' ? 'monitor' : 'przegladarka');
      blok.innerHTML = `<div class="too-karta app-karta-lista"><div class="too-lista">${wynik.items.map((d) => `
        <div class="too-lista__poz"><span class="too-ikona-tlo${d.deviceId === aplikacja.tozsamosc?.deviceId ? ' too-ikona-tlo--too' : ''}">${ikona(ikonaTypu(d))}</span>
          <div><div class="too-lista__tytul">${esc(d.name)}</div><div class="too-lista__opis">${esc(d.revokedAt ? D.odwolane : t(D.ostatnioAktywne, { czas: czasWzgledny(d.lastSeen ?? d.createdAt) }))} · ${esc((D.poziomyMale as Record<string, string>)[d.level] ?? d.level)}</div></div>
          <div class="too-lista__koniec">${d.deviceId === aplikacja.tozsamosc?.deviceId ? plakietka('too', D.taPrzegladarka) : d.revokedAt ? plakietka('', D.odwolane) : plakietka('ok', D.aktywne)}</div></div>`).join('')}</div></div>
        <p class="app-meta">${esc(D.odwolanieOpis)}</p>${blokSzczegolow(D.odwolanieSzczegoly)}`;
    } catch (blad) {
      if (!aktywny || !blok.isConnected) return;
      blok.innerHTML = komunikatZBledu(blad, D.bladWczytania, 'ponow-urzadzenia');
    }
    blok.setAttribute('aria-busy', 'false');
  }

  function rysuj(): void {
    odmontujPodrzedny?.();
    odmontujPodrzedny = undefined;
    switch (grupa) {
      case 'wyglad': rysujWyglad(); break;
      case 'autonomia': void rysujAutonomie(); break;
      case 'dostepy': odmontujPodrzedny = montujDostepy(aplikacja, kontener); break;
      case 'urzadzenia': void rysujUrzadzenia(); break;
    }
  }

  /** Wybór motywu: aria-checked i roving tabindex (tabIndex=0 tylko wybranej opcji). */
  function wybierzMotyw(motyw: HTMLElement): void {
    ustawWybor(motyw.dataset['motyw'] as WyborMotywu);
    for (const b of korzen.querySelectorAll<HTMLElement>('[data-motyw]')) {
      const wybrany = b === motyw;
      b.setAttribute('aria-checked', String(wybrany));
      b.tabIndex = wybrany ? 0 : -1;
    }
  }

  // Grupa radiowa motywu: strzałki przesuwają fokus i od razu wybierają (z zawijaniem), Home/End — skrajne opcje.
  korzen.addEventListener('keydown', (z) => {
    const grupaMotywow = (z.target as HTMLElement).closest('[role=radiogroup]');
    if (!grupaMotywow) return;
    const opcje = [...grupaMotywow.querySelectorAll<HTMLElement>('[data-motyw]')];
    if (opcje.length === 0) return;
    const biezaca = Math.max(0, opcje.findIndex((o) => o === z.target || o.contains(z.target as Node)));
    const nastepna = indeksPoKlawiszu(z.key, biezaca, opcje.length);
    if (nastepna === null) return;
    z.preventDefault();
    const cel = opcje[nastepna]!;
    wybierzMotyw(cel);
    cel.focus();
  });

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const przycisk = cel.closest<HTMLButtonElement>('[data-kategoria]');
    if (przycisk && !przycisk.disabled) {
      const kategoria = przycisk.dataset['kategoria']!;
      const poziom = Number(przycisk.dataset['poziom']);
      void aplikacja.klient.ustawAutonomie(kategoria, poziom).then(() => { aplikacja.toast(U.autonomia.zapisano); return rysujAutonomie(); })
        .catch((e) => { aplikacja.toast(tytulZBledu(e, U.autonomia.bladZapisu), 'blad'); void rysujAutonomie(); });
      return;
    }
    const motyw = cel.closest<HTMLElement>('[data-motyw]');
    if (motyw) { wybierzMotyw(motyw); return; }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    const potw = kontener.querySelector<HTMLElement>('#potwierdzenie');
    if (akcja === 'ruch') {
      const el = cel.closest<HTMLElement>('[data-akcja=ruch]')!;
      const nowy = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(nowy));
      ustawOgraniczRuch(nowy);
    }
    if (akcja === 'zapomnij' && potw) potw.hidden = false;
    if (akcja === 'zapomnij-nie' && potw) potw.hidden = true;
    if (akcja === 'zapomnij-tak') void aplikacja.zapomnijUrzadzenie();
    if (akcja === 'ponow-autonomia') void rysujAutonomie();
    if (akcja === 'ponow-urzadzenia') void rysujUrzadzenia();
  });
  korzen.addEventListener('input', (z) => {
    const el = z.target as HTMLInputElement;
    if (el.id === 'rozmiar-tekstu') ustawRozmiarTekstu(Number(el.value));
  });

  rysuj();
  return () => { aktywny = false; odmontujPodrzedny?.(); };
}
