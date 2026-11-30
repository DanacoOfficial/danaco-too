// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Pamięć (makieta too-04): wyszukiwanie po znaczeniu, trzy rodzaje, poprawianie i usuwanie z potwierdzeniem oraz „Cofnij” przez 30 s.
// API rdzenia: GET /api/pamiec/szukaj, GET /api/pamiec/przeglad, POST /api/pamiec, PUT/DELETE /api/pamiec/{id}, POST /api/audyt/{id}/cofnij.
import type { MemoryItem, MemoryKind } from '@danaco-too/contract';
import { forma, t, TEKST } from '../tekst/pl.ts';
import { czasWzgledny, esc, ikona, plakietka, stanPusty, stanSzkieletu, type RodzajPlakietki } from './html.ts';
import { komunikatZBledu, tytulZBledu } from './tekst-html.ts';
import { dlugosc, sprawdz, ustawBlad, wymagane } from './walidacja.ts';
import { licznikGeneracji } from './ekran-wiadomosci.ts';
import type { Aplikacja } from './typy.ts';

type FiltrRodzaju = 'wszystko' | MemoryKind;

const T = TEKST.pamiec;
export const RODZAJE: { kind: MemoryKind; nazwa: string; plakietka: RodzajPlakietki; opis: string }[] = [
  { kind: 'short_term', nazwa: T.rodzaje.short_term.nazwa, plakietka: 'akcent', opis: T.rodzaje.short_term.opis },
  { kind: 'long_term', nazwa: T.rodzaje.long_term.nazwa, plakietka: 'too', opis: T.rodzaje.long_term.opis },
  { kind: 'process', nazwa: T.rodzaje.process.nazwa, plakietka: 'decyzja', opis: T.rodzaje.process.opis },
];

/** Źródło wpisu w języku użytkownika; nieznane źródło bez zmian. */
export function nazwaZrodla(zrodlo: string): string {
  return (T.zrodla as Record<string, string>)[zrodlo] ?? zrodlo;
}
const LIMIT_COFNIECIA_S = 30;

export function nazwaRodzaju(kind: string): string {
  return RODZAJE.find((r) => r.kind === kind)?.nazwa ?? kind;
}

export function filtrujWpisy(wpisy: MemoryItem[], filtr: FiltrRodzaju): MemoryItem[] {
  return filtr === 'wszystko' ? wpisy : wpisy.filter((w) => w.kind === filtr);
}

export function tytulWpisu(tekst: string): string {
  const pierwsza = tekst.split('\n')[0]!.trim();
  return pierwsza.length > 80 ? `${pierwsza.slice(0, 77)}…` : pierwsza;
}

function kartaWpisu(w: MemoryItem, wybrany: boolean, trafienie: boolean): string {
  const r = RODZAJE.find((x) => x.kind === w.kind);
  return `<button type="button" class="app-wpis${trafienie ? ' app-wpis--trafienie' : ''}" data-wpis="${esc(w.id)}"${wybrany ? ' aria-current="true"' : ''}>
    <span class="app-wpis__glowa"><span class="app-wpis__tytul">${esc(tytulWpisu(w.text))}</span>${plakietka(r?.plakietka ?? '', r?.nazwa ?? w.kind, true)}</span>
    <span class="app-wpis__opis">${esc(nazwaZrodla(w.source))} · ${esc(czasWzgledny(w.createdAt))}${typeof w.distance === 'number' ? ` · ${esc(t(T.dopasowanie, { n: (Math.max(0, 1 - w.distance) * 100).toFixed(0) }))}` : ''}</span></button>`;
}

export function montujPamiec(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="dodaj">${ikona('plus', true)}${esc(T.dodaj)}</button></div></div>
    <div class="app-tresc app-tresc--dwie" id="uklad" data-widok="lista">
      <div class="app-kolumna-listy">
        <div class="app-szukaj">${ikona('szukaj', true)}<input id="szukaj" type="search" aria-label="${esc(T.szukajAria)}" placeholder="${esc(T.szukajPodpowiedz)}" autocomplete="off"><span class="too-kbd" aria-hidden="true">${esc(T.skrot)}</span></div>
        <div class="too-zakladki" role="group" aria-label="${esc(T.rodzajAria)}">
          <button type="button" data-rodzaj="wszystko" aria-pressed="true">${esc(T.wszystkie)}</button>
          ${RODZAJE.map((r) => `<button type="button" data-rodzaj="${r.kind}" aria-pressed="false">${esc(r.nazwa)}</button>`).join('')}</div>
        <div id="lista" class="app-stos" aria-live="polite" aria-busy="true"></div>
      </div>
      <section class="app-szczegol" id="szczegol" aria-label="${esc(T.tresc)}"></section>
    </div>
    <div id="cofnij-miejsce"></div>`;
  const uklad = korzen.querySelector<HTMLElement>('#uklad')!;
  const poleSzukaj = korzen.querySelector<HTMLInputElement>('#szukaj')!;
  const lista = korzen.querySelector<HTMLElement>('#lista')!;
  const szczegol = korzen.querySelector<HTMLElement>('#szczegol')!;
  const miejsceCofnij = korzen.querySelector<HTMLElement>('#cofnij-miejsce')!;

  let aktywny = true;
  let wpisy: MemoryItem[] = [];
  let tryb: 'przeglad' | 'szukaj' = 'przeglad';
  let zapytanie = '';
  let filtr: FiltrRodzaju = 'wszystko';
  let wybranyId: string | null = null;
  let nowy = false;
  let opoznienie: number | undefined;
  let licznikCofniecia: number | undefined;
  // Wspólny licznik generacji dla przeglądu i wyszukiwania: starsza odpowiedź (np. przegląd po skasowaniu zapytania,
  // który wrócił po nowszym wyszukiwaniu) nie nadpisuje nowszego wyniku.
  const generacja = licznikGeneracji();

  function wybrany(): MemoryItem | undefined {
    return wpisy.find((w) => w.id === wybranyId);
  }

  function rysujListe(): void {
    const widoczne = filtrujWpisy(wpisy, filtr);
    if (widoczne.length === 0) {
      lista.innerHTML = tryb === 'szukaj'
        ? stanPusty('szukaj', T.brakTrafien.tytul, T.brakTrafien.opis)
        : stanPusty('pamiec', T.start.tytul, T.start.opis);
    } else {
      lista.innerHTML = `<div class="app-meta">${esc(tryb === 'szukaj' ? `${widoczne.length} ${forma(widoczne.length, T.trafienia)}` : T.doPrzegladu)}</div>${widoczne.map((w) => kartaWpisu(w, w.id === wybranyId, tryb === 'szukaj')).join('')}`;
    }
    lista.setAttribute('aria-busy', 'false');
  }

  function rysujSzczegol(): void {
    uklad.dataset['widok'] = wybranyId || nowy ? 'szczegol' : 'lista';
    if (nowy) {
      szczegol.innerHTML = `
        <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${ikona('strzalka', true)}${esc(TEKST.ogolne.wstecz)}</button>
        <h3 class="app-szczegol__tytul">${esc(T.nowyWpis)}</h3>
        <div class="too-pole"><label for="tresc-nowy">${esc(T.tresc)}</label><textarea id="tresc-nowy" rows="5" maxlength="2000" placeholder="${esc(T.trescPodpowiedz)}"></textarea></div>
        <div><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.rodzaj)}</div>${segmentRodzaju('short_term')}</div>
        <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-akcja="zapisz-nowy">${esc(T.zapiszWpis)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="wstecz">${esc(TEKST.ogolne.anuluj)}</button></div>`;
      return;
    }
    const w = wybrany();
    if (!w) {
      szczegol.innerHTML = stanPusty('pamiec', T.wybierz.tytul, T.wybierz.opis);
      return;
    }
    const r = RODZAJE.find((x) => x.kind === w.kind);
    szczegol.innerHTML = `
      <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${ikona('strzalka', true)}${esc(TEKST.ogolne.wstecz)}</button>
      <div class="app-rzad">${plakietka(r?.plakietka ?? '', r?.nazwa ?? w.kind, true)}<span class="app-meta">${esc(r?.opis ?? '')}</span></div>
      <div class="too-pole"><label for="tresc">${esc(T.tresc)}</label><textarea id="tresc" rows="5" maxlength="2000">${esc(w.text)}</textarea></div>
      <div class="app-pola"><div class="app-pole"><span>${esc(T.poleZrodlo)}</span><b>${esc(nazwaZrodla(w.source))}</b></div><div class="app-pole"><span>${esc(T.poleZapisano)}</span><b>${esc(czasWzgledny(w.createdAt))}</b></div>
        <div class="app-pole"><span>${esc(T.polePewnosc)}</span><b class="too-num">${Math.round(w.confidence * 100)} %</b></div><div class="app-pole"><span>${esc(T.poleIdentyfikator)}</span><b class="too-mono app-ucinaj">${esc(w.id.slice(0, 8))}</b></div></div>
      <div><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.rodzaj)}</div>${segmentRodzaju(w.kind)}</div>
      <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-akcja="zapisz" style="flex:1">${esc(T.zapiszZmiany)}</button>
        <button class="too-btn too-btn--usun" type="button" data-akcja="usun">${ikona('kosz', true)}${esc(TEKST.ogolne.usun)}</button></div>
      <div id="dialog-miejsce"></div>`;
  }

  function segmentRodzaju(biezacy: MemoryKind): string {
    return `<div class="too-segment" role="group" aria-label="${esc(T.rodzajAria)}" id="segment-rodzaju" style="display:flex">${RODZAJE.map((r) =>
      `<button type="button" data-rodzaj-wpisu="${r.kind}" aria-pressed="${r.kind === biezacy}" style="flex:1">${esc(r.nazwa)}</button>`).join('')}</div>`;
  }

  function pokazBlad(blad: unknown, domyslny: string): void {
    aplikacja.toast(tytulZBledu(blad, domyslny), 'blad');
  }

  async function wczytajPrzeglad(): Promise<void> {
    const g = generacja.nastepna();
    lista.setAttribute('aria-busy', 'true');
    lista.innerHTML = stanSzkieletu();
    try {
      const wynik = await aplikacja.klient.pamiecPrzeglad();
      if (!aktywny || !generacja.aktualna(g)) return;
      tryb = 'przeglad';
      const lokalne = wpisy.filter((w) => !wynik.items.some((x) => x.id === w.id));
      wpisy = [...lokalne, ...wynik.items];
      rysujListe();
    } catch (blad) {
      if (!aktywny || !generacja.aktualna(g)) return;
      lista.innerHTML = komunikatZBledu(blad, T.bladWczytania, 'ponow');
      lista.setAttribute('aria-busy', 'false');
    }
  }

  async function szukaj(): Promise<void> {
    const q = zapytanie.trim();
    if (!q) { wpisy = []; tryb = 'przeglad'; await wczytajPrzeglad(); return; }
    const g = generacja.nastepna();
    lista.setAttribute('aria-busy', 'true');
    lista.innerHTML = stanSzkieletu();
    try {
      const wynik = await aplikacja.klient.pamiecSzukaj(q);
      if (!aktywny || !generacja.aktualna(g)) return;
      tryb = 'szukaj';
      wpisy = wynik.items;
      if (wybranyId && !wpisy.some((w) => w.id === wybranyId)) wybranyId = null;
      rysujListe();
      rysujSzczegol();
    } catch (blad) {
      if (!aktywny || !generacja.aktualna(g)) return;
      lista.innerHTML = komunikatZBledu(blad, T.bladSzukania, 'ponow');
      lista.setAttribute('aria-busy', 'false');
    }
  }

  function pokazCofniecie(id: string, undoAuditId: number): void {
    let pozostalo = LIMIT_COFNIECIA_S;
    window.clearInterval(licznikCofniecia);
    const rysujToast = (): void => {
      miejsceCofnij.innerHTML = `<div class="app-toast-cofnij too-toast too-szklo" role="status">${ikona('kosz')}<span style="flex:1;font-size:13.5px">${esc(T.usunieto)}</span><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-cofnij-usuniecie="${undoAuditId}" data-id-wpisu="${esc(id)}">${esc(t(T.cofnijLicznik, { n: pozostalo }))}</button></div>`;
    };
    rysujToast();
    licznikCofniecia = window.setInterval(() => {
      pozostalo -= 1;
      if (pozostalo <= 0) { window.clearInterval(licznikCofniecia); miejsceCofnij.innerHTML = ''; return; }
      rysujToast();
    }, 1000);
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const rodzaj = cel.closest<HTMLElement>('[data-rodzaj]');
    if (rodzaj) {
      filtr = rodzaj.dataset['rodzaj'] as FiltrRodzaju;
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-rodzaj]')) b.setAttribute('aria-pressed', String(b === rodzaj));
      rysujListe();
      return;
    }
    const wpis = cel.closest<HTMLElement>('[data-wpis]');
    if (wpis) { wybranyId = wpis.dataset['wpis']!; nowy = false; rysujListe(); rysujSzczegol(); return; }
    const rodzajWpisu = cel.closest<HTMLElement>('[data-rodzaj-wpisu]');
    if (rodzajWpisu) {
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-rodzaj-wpisu]')) b.setAttribute('aria-pressed', String(b === rodzajWpisu));
      return;
    }
    const cofnijUsuniecie = cel.closest<HTMLElement>('[data-cofnij-usuniecie]');
    if (cofnijUsuniecie) {
      const idAudytu = Number(cofnijUsuniecie.dataset['cofnijUsuniecie']);
      window.clearInterval(licznikCofniecia);
      miejsceCofnij.innerHTML = '';
      void aplikacja.klient.cofnij(idAudytu).then(() => { aplikacja.toast(T.przywrocono); return szukajLubPrzeglad(); })
        .catch((e) => pokazBlad(e, T.bladCofniecia));
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (!akcja) return;
    const tresc = (): string => korzen.querySelector<HTMLTextAreaElement>('#tresc, #tresc-nowy')?.value.trim() ?? '';
    /** Walidacja treści wpisu w polu (komunikat pod polem, ognisko na polu); `true`, gdy treść jest poprawna. */
    const trescPoprawna = (): boolean => {
      const pole = korzen.querySelector<HTMLTextAreaElement>('#tresc, #tresc-nowy');
      if (!pole) return false;
      const komunikat = sprawdz(pole.value, [wymagane, dlugosc(2, 2000)]);
      ustawBlad(pole, komunikat, { sygnal: true });
      if (komunikat) pole.focus();
      return komunikat === null;
    };
    const kindZFormularza = (): MemoryKind => (korzen.querySelector<HTMLElement>('[data-rodzaj-wpisu][aria-pressed=true]')?.dataset['rodzajWpisu'] ?? 'short_term') as MemoryKind;
    switch (akcja) {
      case 'dodaj': nowy = true; wybranyId = null; rysujListe(); rysujSzczegol(); korzen.querySelector<HTMLElement>('#tresc-nowy')?.focus(); break;
      case 'wstecz': nowy = false; wybranyId = null; rysujListe(); rysujSzczegol(); break;
      case 'ponow': void szukajLubPrzeglad(); break;
      case 'zapisz-nowy': {
        const tekst = tresc();
        if (!trescPoprawna()) break;
        void aplikacja.klient.pamiecZapisz({ kind: kindZFormularza(), text: tekst, source: 'user' }).then((w) => {
          wpisy = [w, ...wpisy]; wybranyId = w.id; nowy = false; aplikacja.toast(T.zapisano); rysujListe(); rysujSzczegol();
        }).catch((e) => pokazBlad(e, T.bladZapisu));
        break;
      }
      case 'zapisz': {
        const w = wybrany();
        const tekst = tresc();
        if (!w || !trescPoprawna()) break;
        void aplikacja.klient.pamiecZmien(w.id, { text: tekst, kind: kindZFormularza() }).then((n) => {
          wpisy = wpisy.map((x) => (x.id === n.id ? { ...x, ...n } : x)); aplikacja.toast(T.zmianyZapisane); rysujListe(); rysujSzczegol();
        }).catch((e) => pokazBlad(e, T.bladZmian));
        break;
      }
      case 'usun': {
        const miejsce = korzen.querySelector<HTMLElement>('#dialog-miejsce');
        if (miejsce) miejsce.innerHTML = `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="dialog-tytul"><h3 id="dialog-tytul">${esc(T.usunTytul)}</h3><p>${esc(t(T.usunOpis, { n: LIMIT_COFNIECIA_S }))}</p><div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-akcja="usun-tak" style="flex:1">${esc(TEKST.ogolne.usun)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="usun-nie" style="flex:1">${esc(TEKST.ogolne.anuluj)}</button></div></div>`;
        break;
      }
      case 'usun-nie': { const m = korzen.querySelector<HTMLElement>('#dialog-miejsce'); if (m) m.innerHTML = ''; break; }
      case 'usun-tak': {
        const w = wybrany();
        if (!w) break;
        void aplikacja.klient.pamiecUsun(w.id).then((wynik) => {
          wpisy = wpisy.filter((x) => x.id !== w.id); wybranyId = null; rysujListe(); rysujSzczegol();
          if (typeof wynik.undoAuditId === 'number') pokazCofniecie(w.id, wynik.undoAuditId);
        }).catch((e) => pokazBlad(e, T.bladUsuniecia));
        break;
      }
      default: break;
    }
  });

  async function szukajLubPrzeglad(): Promise<void> {
    if (zapytanie.trim()) await szukaj(); else await wczytajPrzeglad();
  }

  poleSzukaj.addEventListener('input', () => {
    zapytanie = poleSzukaj.value;
    window.clearTimeout(opoznienie);
    opoznienie = window.setTimeout(() => void szukaj(), 350);
  });
  poleSzukaj.addEventListener('keydown', (z) => { if (z.key === 'Enter') { window.clearTimeout(opoznienie); void szukaj(); } });
  const skrot = (z: KeyboardEvent): void => { if ((z.ctrlKey || z.metaKey) && z.key.toLowerCase() === 'k') { z.preventDefault(); poleSzukaj.focus(); } };
  document.addEventListener('keydown', skrot);

  rysujSzczegol();
  void wczytajPrzeglad();
  return () => { aktywny = false; window.clearTimeout(opoznienie); window.clearInterval(licznikCofniecia); document.removeEventListener('keydown', skrot); };
}
